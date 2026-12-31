import type { TradeListingOffer, TradeStatKey } from "../trade/types";
import { extractOverlayItemStats } from "./diff/stats";
import type {
  BuildStateData,
  MilestoneBundleDefinition,
  UpgradePlanOverlayPiece
} from "./plan-types";

export type LocalOverlayChangeKind =
  | "equip-standalone"
  | "collect-bundle-piece"
  | "apply-bundle"
  | "complete-step";

export interface OverlayItemPayload {
  name: string;
  baseType: string;
  rarity: string;
  rawText: string;
  costEx: number | null;
  source: "trade-listing" | "pasted-item";
  listingId?: string;
  dpsDelta?: number | null;
  ehpDelta?: number | null;
}

export interface LocalOverlayChange {
  id: string;
  seq: number;
  kind: LocalOverlayChangeKind;
  upgradeKey: string | null;
  bundleId: string | null;
  label: string;
  payload: OverlayItemPayload | null;
  createdAt: string;
}

export type CollectedBundlePiece = UpgradePlanOverlayPiece;

export interface LocalOverlaySummary {
  hasChanges: boolean;
  changeCount: number;
  changes: LocalOverlayChange[];
  collectedByKey: Record<string, CollectedBundlePiece>;
  equippedKeys: string[];
  appliedBundleIds: string[];
  unverified: boolean;
}

export interface LocalOverlayResult {
  projectedSnapshot: BuildStateData;
  collectedByKey: Record<string, CollectedBundlePiece>;
  completedKeys: Set<string>;
  appliedBundleIds: Set<string>;
  summary: LocalOverlaySummary;
}

const CANONICAL_MOD_LINE: Partial<Record<TradeStatKey, (value: number) => string>> = {
  fire: (v) => `+${v}% to Fire Resistance`,
  cold: (v) => `+${v}% to Cold Resistance`,
  lightning: (v) => `+${v}% to Lightning Resistance`,
  chaos: (v) => `+${v}% to Chaos Resistance`,
  str: (v) => `+${v} to Strength`,
  dex: (v) => `+${v} to Dexterity`,
  int: (v) => `+${v} to Intelligence`,
  spirit: (v) => `+${v} to Spirit`,
  life: (v) => `+${v} to maximum Life`,
  es: (v) => `+${v} to maximum Energy Shield`,
  recoup: (v) => `${v}% of Damage taken Recouped as Life`,
  speed: (v) => `${v}% increased Attack Speed`,
  crit: (v) => `${v}% increased Critical Hit Chance`,
  multiplier: (v) => `+${v}% to Critical Damage Bonus`
};

export function buildOfferRawText(offer: TradeListingOffer): string {
  const lines: string[] = ["Rarity: RARE"];
  if (offer.name && offer.name !== offer.baseType) {
    lines.push(offer.name);
  }
  lines.push(offer.baseType || offer.name || "Item");
  if (offer.itemLevel > 0) {
    lines.push(`Item Level: ${offer.itemLevel}`);
  }
  lines.push("Implicits: 0");
  if (offer.modLines.length > 0) {
    lines.push(...offer.modLines);
  } else {
    for (const [key, value] of Object.entries(offer.mods)) {
      if (typeof value !== "number" || !Number.isFinite(value) || value === 0) continue;
      const format = CANONICAL_MOD_LINE[key as TradeStatKey];
      if (format) lines.push(format(value));
    }
  }
  if (offer.corrupted) {
    lines.push("Corrupted");
  }
  return lines.join("\n");
}

export function estimatePassiveRespecGold(removedNodes: number, level: number): number | null {
  if (!Number.isFinite(removedNodes) || removedNodes <= 0) return null;
  const safeLevel = Number.isFinite(level) && level > 0 ? level : 1;
  const costPerNode = Math.max(100, Math.round(safeLevel * 53));
  return Math.round(removedNodes) * costPerNode;
}

export function countRemovedPassiveNodes(
  currentNodes: readonly number[],
  targetNodes: readonly number[]
): number {
  const targetSet = new Set(targetNodes);
  let removed = 0;
  for (const node of currentNodes) {
    if (!targetSet.has(node)) removed += 1;
  }
  return removed;
}

function applyResistanceDelta(
  currentCapped: number,
  currentOverCap: number | undefined,
  delta: number
): { capped: number; overCap: number } {
  const cap = Math.max(75, currentCapped);
  const uncapped = currentCapped + Math.max(0, currentOverCap ?? 0);
  const nextUncapped = uncapped + delta;
  return {
    capped: Math.min(cap, nextUncapped),
    overCap: Math.max(0, nextUncapped - cap)
  };
}

function cloneBuildState(source: BuildStateData): BuildStateData {
  return {
    build: { ...source.build },
    vitals: {
      dps: source.vitals.dps,
      ehp: source.vitals.ehp,
      life: source.vitals.life,
      energyShield: source.vitals.energyShield,
      resistances: { ...source.vitals.resistances },
      attributes: { ...source.vitals.attributes },
      spirit: { ...source.vitals.spirit }
    },
    items: source.items.map((item) => ({ ...item })),
    skills: source.skills.map((group) => ({
      ...group,
      gems: group.gems.map((gem) => ({ ...gem }))
    })),
    jewels: source.jewels.map((jewel) => ({ ...jewel })),
    passiveTree: {
      ...source.passiveTree,
      nodes: [...source.passiveTree.nodes]
    },
    notes: source.notes
  };
}

export function applyOverlayItemToSnapshot(
  snapshot: BuildStateData,
  upgradeKey: string,
  payload: Pick<OverlayItemPayload, "name" | "baseType" | "rarity" | "rawText" | "dpsDelta" | "ehpDelta">
): void {
  let oldRawText = "";
  const isGear = upgradeKey.startsWith("gear:") || upgradeKey.startsWith("flask-charm:");
  const isJewel = upgradeKey.startsWith("jewel:");

  if (isGear) {
    const slot = upgradeKey.slice(upgradeKey.indexOf(":") + 1);
    if (!slot.trim()) {
      return;
    }
    const idx = snapshot.items.findIndex((item) => item.slot === slot);
    if (idx >= 0) {
      oldRawText = snapshot.items[idx]!.rawText;
      snapshot.items[idx] = {
        ...snapshot.items[idx]!,
        rarity: payload.rarity.toUpperCase() || snapshot.items[idx]!.rarity,
        name: payload.name,
        baseType: payload.baseType,
        rawText: payload.rawText
      };
    } else {
      snapshot.items.push({
        id: 9000 + snapshot.items.length,
        slot,
        rarity: payload.rarity.toUpperCase() || "RARE",
        name: payload.name,
        baseType: payload.baseType,
        rawText: payload.rawText
      });
    }
  } else if (isJewel) {
    const jewelRaw = upgradeKey.slice("jewel:".length);
    const nodeId = Number(jewelRaw);
    if (!/^\d+$/.test(jewelRaw) || !Number.isSafeInteger(nodeId)) {
      return;
    }
    const idx = snapshot.jewels.findIndex((jewel) => jewel.nodeId === nodeId);
    if (idx >= 0) {
      oldRawText = snapshot.jewels[idx]!.rawText;
      snapshot.jewels[idx] = {
        ...snapshot.jewels[idx]!,
        rarity: payload.rarity.toUpperCase() || snapshot.jewels[idx]!.rarity,
        name: payload.name,
        baseType: payload.baseType,
        rawText: payload.rawText
      };
    } else {
      snapshot.jewels.push({
        nodeId,
        itemId: 9000 + snapshot.jewels.length,
        rarity: payload.rarity.toUpperCase() || "RARE",
        name: payload.name,
        baseType: payload.baseType,
        rawText: payload.rawText
      });
    }
  } else {
    return;
  }

  const oldStats = extractOverlayItemStats(oldRawText);
  const newStats = extractOverlayItemStats(payload.rawText);

  const res = snapshot.vitals.resistances;
  const fire = applyResistanceDelta(res.fire, res.fireOverCap, newStats.fireResist - oldStats.fireResist);
  res.fire = fire.capped;
  res.fireOverCap = fire.overCap;

  const cold = applyResistanceDelta(res.cold, res.coldOverCap, newStats.coldResist - oldStats.coldResist);
  res.cold = cold.capped;
  res.coldOverCap = cold.overCap;

  const lightning = applyResistanceDelta(
    res.lightning,
    res.lightningOverCap,
    newStats.lightningResist - oldStats.lightningResist
  );
  res.lightning = lightning.capped;
  res.lightningOverCap = lightning.overCap;

  const chaos = applyResistanceDelta(res.chaos, res.chaosOverCap, newStats.chaosResist - oldStats.chaosResist);
  res.chaos = chaos.capped;
  res.chaosOverCap = chaos.overCap;

  const attr = snapshot.vitals.attributes;
  attr.str += newStats.str - oldStats.str;
  attr.dex += newStats.dex - oldStats.dex;
  attr.int += newStats.int - oldStats.int;

  const spiritDelta = newStats.spirit - oldStats.spirit;
  snapshot.vitals.spirit.total += spiritDelta;
  snapshot.vitals.spirit.unreserved += spiritDelta;

  snapshot.vitals.life = Math.max(0, snapshot.vitals.life + (newStats.life - oldStats.life));
  snapshot.vitals.energyShield = Math.max(
    0,
    snapshot.vitals.energyShield + (newStats.energyShield - oldStats.energyShield)
  );

  if (typeof payload.dpsDelta === "number" && Number.isFinite(payload.dpsDelta)) {
    snapshot.vitals.dps = Math.max(0, snapshot.vitals.dps + payload.dpsDelta);
  }
  if (typeof payload.ehpDelta === "number" && Number.isFinite(payload.ehpDelta)) {
    snapshot.vitals.ehp = Math.max(0, snapshot.vitals.ehp + payload.ehpDelta);
  }
}

export function projectSnapshotWithBundlePieces(
  snapshot: BuildStateData,
  bundlePieces: readonly CollectedBundlePiece[]
): BuildStateData {
  const projected = cloneBuildState(snapshot);
  for (const piece of bundlePieces) {
    applyOverlayItemToSnapshot(projected, piece.upgradeKey, piece);
  }
  return projected;
}

export function applyLocalOverlay(
  verifiedSnapshot: BuildStateData,
  changes: readonly LocalOverlayChange[],
  targetBuild: BuildStateData | null,
  milestoneBundles: readonly MilestoneBundleDefinition[]
): LocalOverlayResult {
  const projectedSnapshot = cloneBuildState(verifiedSnapshot);
  const collectedByKey: Record<string, CollectedBundlePiece> = {};
  const completedKeys = new Set<string>();
  const equippedKeys = new Set<string>();
  const appliedBundleIds = new Set<string>();
  const bundlesById = new Map(milestoneBundles.map((b) => [b.id, b]));
  const sorted = [...changes].sort((a, b) => a.seq - b.seq);

  for (const change of sorted) {
    if (change.kind === "equip-standalone") {
      if (change.upgradeKey && change.payload) {
        applyOverlayItemToSnapshot(projectedSnapshot, change.upgradeKey, change.payload);
        delete collectedByKey[change.upgradeKey];
        completedKeys.add(change.upgradeKey);
        equippedKeys.add(change.upgradeKey);
      }
      continue;
    }

    if (change.kind === "collect-bundle-piece") {
      if (change.upgradeKey && change.bundleId && change.payload) {
        // Deliberately do NOT mutate projectedSnapshot while collecting bundle pieces.
        collectedByKey[change.upgradeKey] = {
          upgradeKey: change.upgradeKey,
          bundleId: change.bundleId,
          name: change.payload.name,
          baseType: change.payload.baseType,
          rarity: change.payload.rarity,
          rawText: change.payload.rawText,
          costEx: change.payload.costEx,
          source: change.payload.source,
          collectedAt: change.createdAt
        };
      }
      continue;
    }

    if (change.kind === "apply-bundle") {
      if (!change.bundleId) continue;
      const bundle = bundlesById.get(change.bundleId);
      const memberKeys = bundle
        ? bundle.memberKeys.map((k) => k.trim()).filter(Boolean)
        : [];
      const memberKeySet = bundle ? new Set(memberKeys) : null;

      for (const [key, piece] of Object.entries(collectedByKey)) {
        if (piece.bundleId !== change.bundleId) continue;
        delete collectedByKey[key];
        if (memberKeySet && !memberKeySet.has(key)) continue;
        applyOverlayItemToSnapshot(projectedSnapshot, key, piece);
        completedKeys.add(key);
        equippedKeys.add(key);
      }

      for (const trimmed of memberKeys) {
        completedKeys.add(trimmed);
        if (trimmed === "passives:tree" && targetBuild) {
          projectedSnapshot.passiveTree = {
            ...targetBuild.passiveTree,
            nodes: [...targetBuild.passiveTree.nodes]
          };
        }
      }
      appliedBundleIds.add(change.bundleId);
      continue;
    }

    if (change.kind === "complete-step" && change.upgradeKey) {
      delete collectedByKey[change.upgradeKey];
      completedKeys.add(change.upgradeKey);
      equippedKeys.add(change.upgradeKey);
      if (change.upgradeKey === "passives:tree" && targetBuild) {
        projectedSnapshot.passiveTree = {
          ...targetBuild.passiveTree,
          nodes: [...targetBuild.passiveTree.nodes]
        };
      }
    }
  }

  const hasChanges = sorted.length > 0;
  return {
    projectedSnapshot,
    collectedByKey,
    completedKeys,
    appliedBundleIds,
    summary: {
      hasChanges,
      changeCount: sorted.length,
      changes: sorted,
      collectedByKey,
      equippedKeys: [...equippedKeys],
      appliedBundleIds: [...appliedBundleIds],
      unverified: hasChanges
    }
  };
}
