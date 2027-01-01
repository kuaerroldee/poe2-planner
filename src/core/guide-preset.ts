import {
  MAX_BUNDLE_MEMBERS,
  MAX_FILTER_PRICE_EX,
  MAX_FILTER_WEIGHT,
  MAX_PREREQ_VALUE,
  MAX_TEXT_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_URL_LENGTH,
  PREREQ_KEYS,
  TRADE_STAT_KEYS,
  isSafeHttpUrl
} from "../shared/constants";
import { MAX_GUIDE_PRESET_BYTES, type GuidePresetV1 } from "../shared/guide-preset-api";
import { decodePob2Input } from "./pob/codec";

function object(value: unknown, label: string, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  if (Object.keys(value).some((key) => !keys.includes(key))) {
    throw new Error(`${label} contains an unexpected field.`);
  }
  return value as Record<string, unknown>;
}

function rejectCredentialText(value: string, label: string): void {
  const session = /\bPOESESSID\b["']?\s*(?:=\s*["']?[a-z0-9_-]+|:\s*(?:["'][a-z0-9_-]+["']|(?!never\b)(?:[a-z0-9_-]{32,}|(?=[a-z0-9_-]*[a-z])(?=[a-z0-9_-]*[0-9_-])[a-z0-9_-]+|[a-z0-9_-]+(?![a-z0-9_-]|[ \t]+[a-z0-9]))))/i;
  let normalized = value;
  for (let i = 0; i < 3; i++) {
    normalized = normalized.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  }
  const webhook = [value, normalized].some((text) => (text.match(/https?:\/\/[^\s<>"']+/gi) ?? []).some((candidate) => {
    try {
      const url = new URL(candidate);
      return /^(?:[a-z0-9-]+\.)?discord(?:app)?\.com$/i.test(url.hostname)
        && /^\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+/i.test(url.pathname);
    } catch {
      return false;
    }
  }));
  if (session.test(value) || session.test(normalized) || webhook) {
    throw new Error(`${label} appears to contain account credentials. Remove the credential before sharing.`);
  }
}

function text(value: unknown, label: string, max: number, required = false): string {
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) {
    throw new Error(`${label} must be ${required ? "non-empty " : ""}text of at most ${max} characters.`);
  }
  rejectCredentialText(value, label);
  return value;
}

function number(value: unknown, label: string, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max) {
    throw new Error(`${label} must be between 0 and ${max}.`);
  }
  return value;
}

function numericFields<Key extends string>(value: unknown, label: string, keys: readonly Key[], max: number) {
  const source = object(value, label, keys);
  const result: Partial<Record<Key, number>> = {};
  for (const key of keys) {
    if (Object.hasOwn(source, key)) result[key] = number(source[key], `${label}.${key}`, max);
  }
  return result;
}

function list(value: unknown, label: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) {
    throw new Error(`${label} must be a list of at most ${max} entries.`);
  }
  return value;
}

export function isPresetSlotKey(key: string): boolean {
  return /^(?:gear|jewel):\S.*$/.test(key) && key === key.trim();
}

export function parseGuidePreset(raw: string) {
  if (typeof raw !== "string" || Buffer.byteLength(raw, "utf8") > MAX_GUIDE_PRESET_BYTES) {
    throw new Error("Guide Preset exceeds the supported size (16 MB).");
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Guide Preset must be valid JSON.");
  }
  const root = object(value, "Guide Preset", ["schemaVersion", "targetBuild", "milestoneBundles", "slotDefaults"]);
  if (root.schemaVersion !== 1) throw new Error("Unsupported Guide Preset version. Expected version 1.");

  const target = object(root.targetBuild, "Target Build", ["title", "pob2Export", "guideUrl", "guideNotes"]);
  const pob2Export = text(target.pob2Export, "Target Build PoB2 export", MAX_GUIDE_PRESET_BYTES, true);
  const decoded = decodePob2Input(pob2Export);
  if (!decoded.ok) throw new Error(`Target Build: ${decoded.error.message}`);
  rejectCredentialText(decoded.data.rawXml, "Target Build PoB2 export");
  const xmlText = decoded.data.rawXml.replace(/&(?:quot|apos|amp|lt|gt|#\d+|#x[0-9a-f]+);/gi, (entity) => {
    const named: Record<string, string> = { "&quot;": '"', "&apos;": "'", "&amp;": "&", "&lt;": "<", "&gt;": ">" };
    const namedValue = named[entity.toLowerCase()];
    if (namedValue) return namedValue;
    const code = entity.charAt(2).toLowerCase() === "x" ? parseInt(entity.slice(3, -1), 16) : parseInt(entity.slice(2, -1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
  rejectCredentialText(xmlText, "Target Build PoB2 export");
  rejectCredentialText(decoded.data.notes, "Target Build PoB2 notes");
  const guideUrl = text(target.guideUrl, "Guide URL", MAX_URL_LENGTH).trim();
  if (guideUrl) {
    if (!isSafeHttpUrl(guideUrl)) throw new Error("Guide URL must be HTTP or HTTPS.");
    rejectCredentialText(new URL(guideUrl).href, "Guide URL");
  }

  const milestoneBundles = list(root.milestoneBundles, "Milestone Bundles", 100).map((value) => {
    const bundle = object(value, "Milestone Bundle", ["name", "notes", "prerequisites", "memberKeys"]);
    const memberKeys = list(bundle.memberKeys, "Milestone Bundle pieces", MAX_BUNDLE_MEMBERS)
      .map((value) => text(value, "Upgrade key", MAX_TITLE_LENGTH, true).trim());
    if (!memberKeys.length || new Set(memberKeys).size !== memberKeys.length) {
      throw new Error("Each Milestone Bundle needs at least one piece and distinct upgrade keys.");
    }
    return {
      name: text(bundle.name, "Milestone Bundle name", MAX_TITLE_LENGTH, true).trim(),
      notes: text(bundle.notes, "Milestone Bundle notes", MAX_TEXT_LENGTH),
      prerequisites: numericFields(bundle.prerequisites, "Prerequisites", PREREQ_KEYS, MAX_PREREQ_VALUE),
      memberKeys
    };
  });

  const usedSlots = new Set<string>();
  const slotDefaults = list(root.slotDefaults, "Slot defaults", 100).map((value) => {
    const slot = object(value, "Slot default", ["upgradeKey", "maxPriceEx", "weights"]);
    const upgradeKey = text(slot.upgradeKey, "Slot upgrade key", MAX_TITLE_LENGTH, true);
    if (!isPresetSlotKey(upgradeKey) || usedSlots.has(upgradeKey)) {
      throw new Error("Each slot default needs a distinct gear or jewel upgrade key.");
    }
    usedSlots.add(upgradeKey);
    return {
      upgradeKey,
      maxPriceEx: slot.maxPriceEx === null ? null : number(slot.maxPriceEx, "Max price", MAX_FILTER_PRICE_EX),
      weights: numericFields(slot.weights, "Stat weights", TRADE_STAT_KEYS, MAX_FILTER_WEIGHT)
    };
  });

  const preset: GuidePresetV1 = {
    schemaVersion: 1,
    targetBuild: {
      title: text(target.title, "Target Build title", MAX_TITLE_LENGTH, true).trim(),
      pob2Export,
      guideUrl,
      guideNotes: text(target.guideNotes, "Guide notes", MAX_TEXT_LENGTH)
    },
    milestoneBundles,
    slotDefaults
  };
  return { preset, decodedTarget: decoded.data };
}


export function serializeGuidePreset(preset: GuidePresetV1): string {
  const preview = JSON.stringify(preset, null, 2);
  return Buffer.byteLength(preview) <= MAX_GUIDE_PRESET_BYTES ? preview : JSON.stringify(preset);
}
