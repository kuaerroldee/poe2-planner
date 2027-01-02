import type { Pob2Gem, Pob2Item, Pob2Jewel, Pob2SkillGroup } from "../types";
import type {
  BuildStateData,
  HardDeficit,
  UpgradeCategory,
  UpgradeSubKind
} from "../plan-types";
import { matchAddressedDeficits } from "./stats";

export interface CandidateUpgrade {
  key: string;
  category: UpgradeCategory;
  subKind: UpgradeSubKind;
  slot: string;
  title: string;
  summary: string;
  currentText: string;
  targetText: string;
  baseScore: number;
  addressesDeficits: string[];
  details: string[];
  rawTargetText?: string;
  rawCurrentText?: string;
  baseType?: string;
  targetRarity?: string;
  targetName?: string;
  targetModLines?: string[];
  materialNames?: string[];
}

export interface DetectionResult {
  candidates: CandidateUpgrade[];
  targetKeys: Set<string>;
  failedModules: Set<string>;
}

export const BASE_SCORES = {
  equipmentCapBase: 100,
  equipmentCapPerDeficit: 15,
  equipmentGeneral: 55,
  runeCapBase: 98,
  runeCapPerDeficit: 10,
  runeGeneral: 62,
  jewelCapBase: 95,
  jewelCapPerDeficit: 10,
  jewelGeneral: 58,
  socketLinksBase: 70,
  newSkillGroup: 68,
  anoint: 66,
  gemDeltaBase: 60,
  gemDeltaPerGem: 2,
  passiveTree: 50,
  flaskCharm: 48
} as const;

const FLASK_OR_CHARM_RE = /^(?:Flask|Charm)\b/i;
const RUNE_LINE_RE = /^(?:\{rune\}|\(rune\)|[A-Za-z0-9' -]*\brune\s*:|soul core\b)/i;
const ALLOCATES_RE = /^(?:\{[^}]+\}|\([^)]+\)\s*)*\s*Allocates\b(.*)$/i;
const METADATA_IGNORE_RE =
  /^(?:Item Class:|Rarity:|Sockets:|Implicits:|Unique ID:|Item Level:|LevelReq:|Armour:|Evasion:|Energy Shield:|Crit:|Attacks per Second:|Range:|Requires|Note:|Variant:|Radius:|Limited to:)/i;

function isFlaskOrCharm(slot: string): boolean {
  return FLASK_OR_CHARM_RE.test(slot.trim());
}

function normalizeTextLine(line: string): string {
  return line.replace(/\{[^}]+\}/g, "").replace(/\s+/g, " ").trim();
}

function extractGearComparableLines(rawText: string): string[] {
  const lines: string[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("--------")) continue;
    if (METADATA_IGNORE_RE.test(trimmed)) continue;
    if (RUNE_LINE_RE.test(trimmed)) continue;
    if (ALLOCATES_RE.test(trimmed)) continue;
    const normalized = normalizeTextLine(trimmed);
    if (normalized) lines.push(normalized);
  }
  return lines.sort((a, b) => a.localeCompare(b));
}

function stripNonGearLines(rawText: string): string {
  return rawText
    .split(/\r?\n/)
    .filter((rawLine) => {
      const trimmed = rawLine.trim();
      return !RUNE_LINE_RE.test(trimmed) && !ALLOCATES_RE.test(trimmed);
    })
    .join("\n");
}

function formatItemLabel(item: Pob2Item | Pob2Jewel | undefined): string {
  if (!item) return "Empty";
  const name = item.name.trim();
  const baseType = item.baseType.trim();
  if (name && baseType && name !== baseType) return `${name} (${baseType})`;
  return name || baseType || "Unnamed item";
}

function extractModSummaryLines(rawText: string, limit = 5): string[] {
  const out: string[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("--------")) continue;
    if (METADATA_IGNORE_RE.test(trimmed)) continue;
    const clean = normalizeTextLine(trimmed);
    if (clean) out.push(clean);
  }
  return out.slice(-limit);
}

function extractAllTargetModLines(
  rawText: string,
  name = "",
  baseType = ""
): string[] {
  const skip = new Set(
    [name.trim().toLowerCase(), baseType.trim().toLowerCase()].filter(Boolean)
  );
  const out: string[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("--------")) continue;
    if (METADATA_IGNORE_RE.test(trimmed)) continue;
    const clean = normalizeTextLine(trimmed);
    if (!clean || skip.has(clean.toLowerCase())) continue;
    out.push(clean);
  }
  return out;
}

function isEmptyEntry(item: { name: string; baseType: string; rawText: string }): boolean {
  return !item.name.trim() && !item.baseType.trim() && !item.rawText.trim();
}

function itemsMatch(
  target: { rarity?: string; name: string; baseType: string; rawText: string },
  current: { rarity?: string; name: string; baseType: string; rawText: string } | undefined
): boolean {
  if (!current) return false;
  const targetLines = extractGearComparableLines(target.rawText);
  const currentLines = extractGearComparableLines(current.rawText);
  const targetSig = `${target.rarity ?? ""}|${target.name.trim()}|${target.baseType.trim()}|${targetLines.join("|")}`;
  const currentSig = `${current.rarity ?? ""}|${current.name.trim()}|${current.baseType.trim()}|${currentLines.join("|")}`;
  return targetSig === currentSig;
}

interface DetectorContext {
  snapshot: BuildStateData;
  targetBuild: BuildStateData;
  hardDeficits: HardDeficit[];
  warnings: string[];
  targetKeys: Set<string>;
}

function runIsolatedDetector(
  moduleName: string,
  fn: () => CandidateUpgrade[],
  warnings: string[],
  failedModules: Set<string>
): CandidateUpgrade[] {
  try {
    return fn();
  } catch (err: unknown) {
    failedModules.add(moduleName);
    const msg = err instanceof Error ? err.message : String(err);
    warnings.push(`[${moduleName}] skipped due to unexpected parse error: ${msg}`);
    return [];
  }
}

export function getModuleForKey(key: string): string | null {
  if (key.startsWith("gear:")) return "equipment";
  if (key.startsWith("gem:") || key.startsWith("links:")) return "gems";
  if (key.startsWith("passives:")) return "passive-tree";
  if (key.startsWith("jewel:")) return "jewels";
  if (key.startsWith("anoint:")) return "anoint";
  if (key.startsWith("rune:")) return "runes";
  if (key.startsWith("flask-charm:")) return "flask-charm";
  return null;
}

function detectEquipmentUpgrades(ctx: DetectorContext): CandidateUpgrade[] {
  const { snapshot, targetBuild, hardDeficits, warnings, targetKeys } = ctx;
  const currentBySlot = new Map<string, Pob2Item>();
  for (const item of snapshot.items) {
    if (!isFlaskOrCharm(item.slot)) {
      currentBySlot.set(item.slot, item);
    }
  }

  const results: CandidateUpgrade[] = [];
  for (const targetItem of targetBuild.items) {
    if (isFlaskOrCharm(targetItem.slot)) continue;
    if (isEmptyEntry(targetItem)) {
      warnings.push(`[equipment] Skipped unreadable ${targetItem.slot} entry.`);
      continue;
    }

    const key = `gear:${targetItem.slot}`;
    targetKeys.add(key);

    const currentItem = currentBySlot.get(targetItem.slot);
    if (itemsMatch(targetItem, currentItem)) continue;

    // Exclude rune/anoint lines so separate rune/anoint entries aren't double-credited on gear rows.
    const rawTargetText = stripNonGearLines(targetItem.rawText);
    const rawCurrentText = currentItem ? stripNonGearLines(currentItem.rawText) : "";
    const addressed = matchAddressedDeficits(rawTargetText, rawCurrentText, hardDeficits);
    const currentLabel = formatItemLabel(currentItem);
    const targetLabel = formatItemLabel(targetItem);
    const targetMods = extractModSummaryLines(targetItem.rawText, 4);
    const allTargetMods = extractAllTargetModLines(
      rawTargetText,
      targetItem.name,
      targetItem.baseType
    );

    results.push({
      key,
      category: "gear",
      subKind: "equipment",
      slot: targetItem.slot,
      title: `${targetItem.slot} — ${targetItem.name.trim() || targetItem.baseType.trim() || "Target item"}`,
      summary: `Replace ${currentLabel} with ${targetLabel}`,
      currentText: currentLabel,
      targetText: targetLabel,
      baseScore:
        addressed.length > 0
          ? BASE_SCORES.equipmentCapBase + addressed.length * BASE_SCORES.equipmentCapPerDeficit
          : BASE_SCORES.equipmentGeneral,
      addressesDeficits: addressed,
      details: targetMods.length > 0 ? targetMods : [`Equip target ${targetLabel} in ${targetItem.slot}.`],
      rawTargetText,
      rawCurrentText,
      baseType: targetItem.baseType.trim() || undefined,
      targetRarity: targetItem.rarity.trim() || undefined,
      targetName: targetItem.name.trim() || undefined,
      ...(allTargetMods.length > 0 ? { targetModLines: allTargetMods } : {})
    });
  }

  return results;
}

function getGemIdentifier(gem: Pob2Gem): string {
  return gem.nameSpec.trim() || gem.skillId.trim() || gem.gemId.trim();
}

function getGroupBaseName(group: Pob2SkillGroup): string {
  const enabledGems = group.gems.filter((gem) => gem.enabled);
  const primary = enabledGems[0] ?? group.gems[0];
  if (primary) {
    return getGemIdentifier(primary);
  }
  return group.label.trim() || group.slot.trim();
}

function jewellerOrbsForUpgrade(currentSockets: number, targetSockets: number): string[] {
  const orbs: string[] = [];
  if (currentSockets < 4 && targetSockets >= 4) orbs.push("Lesser Jeweller's Orb");
  if (currentSockets < 5 && targetSockets >= 5) orbs.push("Greater Jeweller's Orb");
  if (currentSockets < 6 && targetSockets >= 6) orbs.push("Perfect Jeweller's Orb");
  return orbs;
}

function jewellerOrbLabel(currentSockets: number, targetSockets: number): string {
  const orbs = jewellerOrbsForUpgrade(currentSockets, targetSockets);
  if (orbs.length > 0) return `${orbs.join(" + ")} (${targetSockets}-link)`;
  return `${targetSockets} sockets`;
}

const KNOWN_ANOINT_RECIPES: Record<string, string[]> = {
  "subterfuge mask": [
    "Diluted Liquid Ire",
    "Concentrated Liquid Suffering",
    "Liquid Paranoia"
  ]
};

const KNOWN_RUNE_NAMES = [
  "Desert Rune",
  "Glacial Rune",
  "Storm Rune",
  "Iron Rune",
  "Body Rune",
  "Soul Core of Azcapa"
] as const;

function matchKnownRuneName(line: string): string | null {
  const lower = line.toLowerCase();
  for (const name of KNOWN_RUNE_NAMES) {
    if (lower.includes(name.toLowerCase())) {
      return name;
    }
  }
  return null;
}

function diffMissingRuneNames(currentRunes: string[], targetRunes: string[]): string[] | undefined {
  const remaining = new Map<string, number>();
  for (const line of currentRunes) {
    const name = matchKnownRuneName(line);
    if (name) {
      remaining.set(name, (remaining.get(name) ?? 0) + 1);
    }
  }
  const missing: string[] = [];
  for (const line of targetRunes) {
    const name = matchKnownRuneName(line);
    if (!name) {
      return undefined;
    }
    const have = remaining.get(name) ?? 0;
    if (have > 0) {
      remaining.set(name, have - 1);
    } else {
      missing.push(name);
    }
  }
  return missing.length > 0 ? missing : undefined;
}

function detectGemAndSocketUpgrades(ctx: DetectorContext): CandidateUpgrade[] {
  const { snapshot, targetBuild, warnings, targetKeys } = ctx;

  // Group snapshot skills by primary gem name so duplicate names don't overwrite each other.
  const currentGroupsByName = new Map<string, Pob2SkillGroup[]>();
  for (const group of snapshot.skills) {
    if (!group.enabled) continue;
    const baseName = getGroupBaseName(group).toLowerCase();
    if (!baseName) continue;
    const bucket = currentGroupsByName.get(baseName) ?? [];
    bucket.push(group);
    currentGroupsByName.set(baseName, bucket);
  }

  const usedSnapshotGroups = new Set<Pob2SkillGroup>();
  const seenPrimaryCounts = new Map<string, number>();

  const results: CandidateUpgrade[] = [];
  for (const targetGroup of targetBuild.skills) {
    if (!targetGroup.enabled) continue;

    // Fail open on unnamed gems while still diffing valid siblings.
    const validTargetGems: Pob2Gem[] = [];
    for (const gem of targetGroup.gems) {
      if (!gem.enabled) continue;
      if (!getGemIdentifier(gem)) {
        warnings.push(
          `[gems] Skipped unnamed gem in "${targetGroup.label || targetGroup.slot || "Skill group"}".`
        );
        continue;
      }
      validTargetGems.push(gem);
    }
    if (validTargetGems.length === 0) continue;

    const primaryName = getGemIdentifier(validTargetGems[0]!);
    const primaryLower = primaryName.toLowerCase();
    const occurrence = (seenPrimaryCounts.get(primaryLower) ?? 0) + 1;
    seenPrimaryCounts.set(primaryLower, occurrence);

    const uniqueName = occurrence > 1 ? `${primaryName} #${occurrence}` : primaryName;
    const linkKey = `links:${uniqueName}`;
    const gemGroupKey = `gem:${uniqueName}`;
    targetKeys.add(linkKey);
    targetKeys.add(gemGroupKey);

    // Prefer an unused snapshot group in the same slot; otherwise take the first unused matching group.
    const candidates = (currentGroupsByName.get(primaryLower) ?? []).filter(
      (g) => !usedSnapshotGroups.has(g)
    );
    const currentGroup =
      candidates.find((g) => targetGroup.slot && g.slot === targetGroup.slot) ?? candidates[0];
    if (currentGroup) {
      usedSnapshotGroups.add(currentGroup);
    }

    const targetSocketCount = Math.max(targetGroup.socketCount, validTargetGems.length);
    const currentSocketCount = currentGroup
      ? Math.max(currentGroup.socketCount, currentGroup.gems.length)
      : 0;

    if (targetSocketCount > currentSocketCount && (!currentGroup ? targetSocketCount >= 4 : true)) {
      const orbLabel = jewellerOrbLabel(currentSocketCount, targetSocketCount);
      const orbNames = jewellerOrbsForUpgrade(currentSocketCount, targetSocketCount);
      results.push({
        key: linkKey,
        category: "gems",
        subKind: "socket-links",
        slot: targetGroup.slot || "Skills",
        title: `${uniqueName} — Upgrade to ${targetSocketCount}-link`,
        summary: `Expand ${currentSocketCount}-link to ${targetSocketCount}-link via ${orbLabel}`,
        currentText: currentGroup ? `${currentSocketCount} sockets` : "Not socketed",
        targetText: `${targetSocketCount} sockets`,
        baseScore: BASE_SCORES.socketLinksBase + targetSocketCount,
        addressesDeficits: [],
        details: [
          `Add sockets on ${uniqueName} using ${orbLabel}.`,
          `Target links: ${validTargetGems.map(getGemIdentifier).join(", ")}`
        ],
        materialNames: orbNames.length > 0 ? orbNames : undefined
      });
    }

    if (!currentGroup) {
      results.push({
        key: gemGroupKey,
        category: "gems",
        subKind: "gem",
        slot: targetGroup.slot || "Skills",
        title: `Add skill group — ${uniqueName}`,
        summary: `Missing ${uniqueName} (${validTargetGems.length} gem${validTargetGems.length === 1 ? "" : "s"})`,
        currentText: "Not socketed",
        targetText: `${uniqueName} (${validTargetGems.length} gems)`,
        baseScore: BASE_SCORES.newSkillGroup,
        addressesDeficits: [],
        details: validTargetGems.map(
          (g) => `${getGemIdentifier(g)} (Lv ${g.level}, ${g.quality}% qual)`
        )
      });
      continue;
    }

    const currentGemMap = new Map<string, Pob2Gem>();
    for (const gem of currentGroup.gems) {
      const key = getGemIdentifier(gem).toLowerCase();
      if (key && gem.enabled) {
        currentGemMap.set(key, gem);
      }
    }

    const gemDiffs: string[] = [];
    for (const targetGem of validTargetGems) {
      const label = getGemIdentifier(targetGem);
      const curGem = currentGemMap.get(label.toLowerCase());
      if (!curGem) {
        gemDiffs.push(`Add ${label} (Lv ${targetGem.level}, ${targetGem.quality}% quality)`);
        continue;
      }
      const parts: string[] = [];
      if (targetGem.level > curGem.level) {
        parts.push(`Lv ${curGem.level} → ${targetGem.level}`);
      }
      if (targetGem.quality > curGem.quality) {
        parts.push(`Q${curGem.quality}% → Q${targetGem.quality}%`);
      }
      if (parts.length > 0) {
        gemDiffs.push(`${label}: ${parts.join(", ")}`);
      }
    }

    if (gemDiffs.length > 0) {
      const qualityDelta = validTargetGems.reduce((sum, targetGem) => {
        const curGem = currentGemMap.get(getGemIdentifier(targetGem).toLowerCase());
        if (!curGem || targetGem.quality <= curGem.quality) return sum;
        return sum + (targetGem.quality - curGem.quality);
      }, 0);
      results.push({
        key: gemGroupKey,
        category: "gems",
        subKind: "gem",
        slot: targetGroup.slot || "Skills",
        title: `${uniqueName} — Gem upgrades`,
        summary: gemDiffs[0] + (gemDiffs.length > 1 ? ` (+${gemDiffs.length - 1} more)` : ""),
        currentText: `${currentGroup.gems.filter((g) => g.enabled).length} active gems`,
        targetText: `${gemDiffs.length} gem delta${gemDiffs.length === 1 ? "" : "s"}`,
        baseScore: BASE_SCORES.gemDeltaBase + gemDiffs.length * BASE_SCORES.gemDeltaPerGem,
        addressesDeficits: [],
        details: gemDiffs,
        materialNames:
          qualityDelta > 0
            ? Array.from({ length: qualityDelta }, () => "Gemcutter's Prism")
            : undefined
      });
    }
  }

  return results;
}

function detectPassiveTreeUpgrades(ctx: DetectorContext): CandidateUpgrade[] {
  const { snapshot, targetBuild, warnings, targetKeys } = ctx;
  const targetNodes = targetBuild.passiveTree.nodes;
  if (targetNodes.length === 0) return [];

  const key = "passives:tree";
  targetKeys.add(key);

  const snapVersion = snapshot.passiveTree.treeVersion.trim();
  const targetVersion = targetBuild.passiveTree.treeVersion.trim();
  if (snapVersion && targetVersion && snapVersion !== targetVersion) {
    warnings.push(
      `[passive-tree] Tree version mismatch (${snapVersion} vs ${targetVersion}); verify node IDs after patch updates.`
    );
  }

  const currentSet = new Set(snapshot.passiveTree.nodes);
  const targetSet = new Set(targetNodes);
  const toAllocate = [...targetSet].filter((id) => !currentSet.has(id)).sort((a, b) => a - b);
  const toRefund = [...currentSet].filter((id) => !targetSet.has(id)).sort((a, b) => a - b);

  if (toAllocate.length === 0 && toRefund.length === 0) return [];

  const details: string[] = [];
  if (toAllocate.length > 0) {
    details.push(`Allocate (${toAllocate.length}): ${toAllocate.join(", ")}`);
  }
  if (toRefund.length > 0) {
    details.push(`Refund (${toRefund.length}): ${toRefund.join(", ")}`);
  }

  return [
    {
      key,
      category: "passives",
      subKind: "passive-tree",
      slot: "Passive Tree",
      title: `Passive Tree — Allocate ${toAllocate.length}, refund ${toRefund.length}`,
      summary: `Align active spec with ${targetBuild.passiveTree.title || "Target Build"}`,
      currentText: `${snapshot.passiveTree.nodes.length} nodes`,
      targetText: `${targetNodes.length} nodes`,
      baseScore: BASE_SCORES.passiveTree,
      addressesDeficits: [],
      details
    }
  ];
}

function detectJewelUpgrades(ctx: DetectorContext): CandidateUpgrade[] {
  const { snapshot, targetBuild, hardDeficits, warnings, targetKeys } = ctx;
  const currentByNode = new Map<number, Pob2Jewel>();
  for (const jewel of snapshot.jewels) {
    currentByNode.set(jewel.nodeId, jewel);
  }

  const results: CandidateUpgrade[] = [];
  for (const targetJewel of targetBuild.jewels) {
    if (isEmptyEntry(targetJewel)) {
      warnings.push(`[jewels] Skipped unreadable jewel at node ${targetJewel.nodeId}.`);
      continue;
    }

    const key = `jewel:${targetJewel.nodeId}`;
    targetKeys.add(key);

    const currentJewel = currentByNode.get(targetJewel.nodeId);
    if (itemsMatch(targetJewel, currentJewel)) continue;

    const rawTargetText = targetJewel.rawText;
    const rawCurrentText = currentJewel?.rawText ?? "";
    const addressed = matchAddressedDeficits(rawTargetText, rawCurrentText, hardDeficits);
    const currentLabel = formatItemLabel(currentJewel);
    const targetLabel = formatItemLabel(targetJewel);

    const allTargetMods = extractAllTargetModLines(
      rawTargetText,
      targetJewel.name,
      targetJewel.baseType
    );

    results.push({
      key,
      category: "anoint",
      subKind: "jewel",
      slot: `Jewel ${targetJewel.nodeId}`,
      title: `Jewel (Node ${targetJewel.nodeId}) — ${targetJewel.name.trim() || targetJewel.baseType.trim() || "Target jewel"}`,
      summary: `Replace ${currentLabel} with ${targetLabel}`,
      currentText: currentLabel,
      targetText: targetLabel,
      baseScore:
        addressed.length > 0
          ? BASE_SCORES.jewelCapBase + addressed.length * BASE_SCORES.jewelCapPerDeficit
          : BASE_SCORES.jewelGeneral,
      addressesDeficits: addressed,
      details: extractModSummaryLines(targetJewel.rawText, 4),
      rawTargetText,
      rawCurrentText,
      baseType: targetJewel.baseType.trim() || undefined,
      targetRarity: targetJewel.rarity.trim() || undefined,
      targetName: targetJewel.name.trim() || undefined,
      ...(allTargetMods.length > 0 ? { targetModLines: allTargetMods } : {})
    });
  }

  return results;
}

function parseAmuletAnoint(rawText: string): { notable: string | null; invalid: boolean } {
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const match = ALLOCATES_RE.exec(trimmed);
    if (!match) continue;
    const notable = normalizeTextLine(match[1] ?? "");
    if (!notable) {
      return { notable: null, invalid: true };
    }
    return { notable, invalid: false };
  }
  return { notable: null, invalid: false };
}

function detectAmuletAnointUpgrade(ctx: DetectorContext): CandidateUpgrade[] {
  const { snapshot, targetBuild, warnings, targetKeys } = ctx;
  const targetAmulet = targetBuild.items.find((item) => item.slot === "Amulet");
  if (!targetAmulet) return [];

  const targetAnoint = parseAmuletAnoint(targetAmulet.rawText);
  if (targetAnoint.invalid) {
    warnings.push("[anoint] Could not parse target Amulet anoint ('Allocates' entry is empty).");
    return [];
  }
  if (!targetAnoint.notable) return [];

  const key = "anoint:Amulet";
  targetKeys.add(key);

  const currentAmulet = snapshot.items.find((item) => item.slot === "Amulet");
  const currentAnoint = currentAmulet
    ? parseAmuletAnoint(currentAmulet.rawText)
    : { notable: null, invalid: false };

  if (currentAnoint.invalid) {
    warnings.push("[anoint] Could not parse current Amulet anoint ('Allocates' entry is empty).");
  }

  if (
    currentAnoint.notable &&
    currentAnoint.notable.toLowerCase() === targetAnoint.notable.toLowerCase()
  ) {
    return [];
  }

  const currentText = currentAnoint.notable ?? "None";
  const recipe = KNOWN_ANOINT_RECIPES[targetAnoint.notable.toLowerCase()];
  return [
    {
      key,
      category: "anoint",
      subKind: "anoint",
      slot: "Amulet Anoint",
      title: `Amulet Anoint — ${targetAnoint.notable}`,
      summary: `Anoint via Distilled Emotions (${currentText} → ${targetAnoint.notable})`,
      currentText,
      targetText: targetAnoint.notable,
      baseScore: BASE_SCORES.anoint,
      addressesDeficits: [],
      details: [`Target notable: Allocates ${targetAnoint.notable}`],
      baseType: targetAnoint.notable,
      materialNames: recipe
    }
  ];
}

function extractRuneLines(rawText: string, slot: string, warnings: string[]): string[] {
  const runes: string[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!RUNE_LINE_RE.test(trimmed)) continue;
    const clean = normalizeTextLine(trimmed);
    // Detect bare "{rune}"/"(rune)" or empty markers like "{rune}Rune:".
    if (!clean || /^(?:rune|soul core)\s*:?$/i.test(clean)) {
      warnings.push(`[runes] Skipped unreadable rune marker on ${slot}.`);
      continue;
    }
    runes.push(clean);
  }
  return runes;
}

function detectRuneUpgrades(ctx: DetectorContext): CandidateUpgrade[] {
  const { snapshot, targetBuild, hardDeficits, warnings, targetKeys } = ctx;
  const currentBySlot = new Map<string, Pob2Item>();
  for (const item of snapshot.items) {
    currentBySlot.set(item.slot, item);
  }

  const results: CandidateUpgrade[] = [];
  for (const targetItem of targetBuild.items) {
    if (isFlaskOrCharm(targetItem.slot)) continue;
    const targetRunes = extractRuneLines(targetItem.rawText, targetItem.slot, warnings);
    if (targetRunes.length === 0) continue;

    const key = `rune:${targetItem.slot}`;
    targetKeys.add(key);

    const currentItem = currentBySlot.get(targetItem.slot);
    const currentRunes = currentItem
      ? extractRuneLines(currentItem.rawText, targetItem.slot, warnings)
      : [];

    const targetSig = [...targetRunes].sort((a, b) => a.localeCompare(b)).join("|").toLowerCase();
    const currentSig = [...currentRunes].sort((a, b) => a.localeCompare(b)).join("|").toLowerCase();
    if (targetSig === currentSig) continue;

    const rawTargetText = targetRunes.join("\n");
    const rawCurrentText = currentRunes.join("\n");
    const addressed = matchAddressedDeficits(rawTargetText, rawCurrentText, hardDeficits);

    const missingRunes = diffMissingRuneNames(currentRunes, targetRunes);
    results.push({
      key,
      category: "gear",
      subKind: "rune",
      slot: `${targetItem.slot} Runes`,
      title: `${targetItem.slot} Runes — ${targetRunes.length} socketed`,
      summary: `${currentRunes.length} → ${targetRunes.length} target rune(s)`,
      currentText: currentRunes.length > 0 ? currentRunes.join(", ") : "None",
      targetText: targetRunes.join(", "),
      baseScore:
        addressed.length > 0
          ? BASE_SCORES.runeCapBase + addressed.length * BASE_SCORES.runeCapPerDeficit
          : BASE_SCORES.runeGeneral,
      addressesDeficits: addressed,
      details: targetRunes,
      rawTargetText,
      rawCurrentText,
      materialNames: missingRunes
    });
  }

  return results;
}

function detectFlaskAndCharmUpgrades(ctx: DetectorContext): CandidateUpgrade[] {
  const { snapshot, targetBuild, warnings, targetKeys } = ctx;
  const currentBySlot = new Map<string, Pob2Item>();
  for (const item of snapshot.items) {
    if (isFlaskOrCharm(item.slot)) {
      currentBySlot.set(item.slot, item);
    }
  }

  const results: CandidateUpgrade[] = [];
  for (const targetItem of targetBuild.items) {
    if (!isFlaskOrCharm(targetItem.slot)) continue;
    if (isEmptyEntry(targetItem)) {
      warnings.push(`[flask-charm] Skipped unreadable ${targetItem.slot} entry.`);
      continue;
    }

    const key = `flask-charm:${targetItem.slot}`;
    targetKeys.add(key);

    const currentItem = currentBySlot.get(targetItem.slot);
    if (itemsMatch(targetItem, currentItem)) continue;

    const currentLabel = formatItemLabel(currentItem);
    const targetLabel = formatItemLabel(targetItem);

    results.push({
      key,
      category: "gear",
      subKind: "flask-charm",
      slot: targetItem.slot,
      title: `${targetItem.slot} — ${targetItem.name.trim() || targetItem.baseType.trim() || "Target flask/charm"}`,
      summary: `Replace ${currentLabel} with ${targetLabel}`,
      currentText: currentLabel,
      targetText: targetLabel,
      baseScore: BASE_SCORES.flaskCharm,
      addressesDeficits: [],
      details: extractModSummaryLines(targetItem.rawText, 4),
      baseType: targetItem.baseType.trim() || undefined
    });
  }

  return results;
}

export function detectAllUpgrades(
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  hardDeficits: HardDeficit[],
  warnings: string[]
): DetectionResult {
  const targetKeys = new Set<string>();
  const failedModules = new Set<string>();
  const ctx: DetectorContext = { snapshot, targetBuild, hardDeficits, warnings, targetKeys };

  const candidates = [
    ...runIsolatedDetector("equipment", () => detectEquipmentUpgrades(ctx), warnings, failedModules),
    ...runIsolatedDetector("gems", () => detectGemAndSocketUpgrades(ctx), warnings, failedModules),
    ...runIsolatedDetector("passive-tree", () => detectPassiveTreeUpgrades(ctx), warnings, failedModules),
    ...runIsolatedDetector("jewels", () => detectJewelUpgrades(ctx), warnings, failedModules),
    ...runIsolatedDetector("anoint", () => detectAmuletAnointUpgrade(ctx), warnings, failedModules),
    ...runIsolatedDetector("runes", () => detectRuneUpgrades(ctx), warnings, failedModules),
    ...runIsolatedDetector("flask-charm", () => detectFlaskAndCharmUpgrades(ctx), warnings, failedModules)
  ];

  return { candidates, targetKeys, failedModules };
}
