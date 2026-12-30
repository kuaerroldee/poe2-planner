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
}

const FLASK_OR_CHARM_RE = /^(?:Flask|Charm)\b/i;
const RUNE_LINE_RE = /(?:\{rune\}|\(rune\)|\brune:|\bsoul core\b)/i;
const ALLOCATES_RE = /^(?:\{[^}]+\}|\([^)]+\)\s*)*\s*Allocates\b(.*)$/i;
const METADATA_IGNORE_RE = /^(?:Item Class:|Rarity:|Sockets:|Implicits:|Unique ID:|Item Level:|LevelReq:|Armour:|Evasion:|Energy Shield:|Quality:|Crit:|Attacks per Second:|Range:|Requires)/i;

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
  return lines;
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

function runIsolatedDetector(
  moduleName: string,
  fn: (warnings: string[]) => CandidateUpgrade[],
  warnings: string[]
): CandidateUpgrade[] {
  try {
    return fn(warnings);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    warnings.push(`[${moduleName}] skipped due to unexpected parse error: ${msg}`);
    return [];
  }
}

function detectEquipmentUpgrades(
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  hardDeficits: HardDeficit[]
): CandidateUpgrade[] {
  const currentBySlot = new Map<string, Pob2Item>();
  for (const item of snapshot.items) {
    if (!isFlaskOrCharm(item.slot)) {
      currentBySlot.set(item.slot, item);
    }
  }

  const results: CandidateUpgrade[] = [];
  for (const targetItem of targetBuild.items) {
    if (isFlaskOrCharm(targetItem.slot)) continue;
    const currentItem = currentBySlot.get(targetItem.slot);

    const targetLines = extractGearComparableLines(targetItem.rawText);
    const currentLines = currentItem ? extractGearComparableLines(currentItem.rawText) : [];
    const targetSig = `${targetItem.rarity}|${targetItem.name}|${targetItem.baseType}|${targetLines.join("|")}`;
    const currentSig = currentItem
      ? `${currentItem.rarity}|${currentItem.name}|${currentItem.baseType}|${currentLines.join("|")}`
      : "";

    if (targetSig === currentSig) continue;

    const addressed = matchAddressedDeficits(
      targetItem.rawText,
      currentItem?.rawText ?? "",
      hardDeficits
    );
    const currentLabel = formatItemLabel(currentItem);
    const targetLabel = formatItemLabel(targetItem);
    const targetMods = extractModSummaryLines(targetItem.rawText, 4);

    results.push({
      key: `gear:${targetItem.slot}`,
      category: "gear",
      subKind: "equipment",
      slot: targetItem.slot,
      title: `${targetItem.slot} — ${targetItem.name || targetItem.baseType || "Target item"}`,
      summary: addressed.length > 0
        ? `Addresses ${addressed.join(", ")} · ${currentLabel} → ${targetLabel}`
        : `Replace ${currentLabel} with ${targetLabel}`,
      currentText: currentLabel,
      targetText: targetLabel,
      baseScore: addressed.length > 0 ? 100 + addressed.length * 15 : 55,
      addressesDeficits: addressed,
      details: targetMods.length > 0 ? targetMods : [`Equip target ${targetLabel} in ${targetItem.slot}.`]
    });
  }

  return results;
}

function getGroupIdentity(group: Pob2SkillGroup): { keyName: string; invalidReason?: string } {
  const enabledGems = group.gems.filter((gem) => gem.enabled);
  const primary = enabledGems[0] ?? group.gems[0];
  if (primary) {
    const name = primary.nameSpec.trim() || primary.skillId.trim() || primary.gemId.trim();
    if (!name) {
      return {
        keyName: "",
        invalidReason: `Unnamed gem in skill group (${group.label || group.slot || "Unassigned"}).`
      };
    }
    return { keyName: name };
  }
  const fallback = group.label.trim() || group.slot.trim();
  return { keyName: fallback };
}

function jewellerOrbLabel(targetSockets: number): string {
  if (targetSockets >= 6) return "Perfect Jeweller's Orb (6-link)";
  if (targetSockets === 5) return "Greater Jeweller's Orb (5-link)";
  if (targetSockets === 4) return "Lesser Jeweller's Orb (4-link)";
  return `${targetSockets} sockets`;
}

function gemKey(gem: Pob2Gem): string {
  return (gem.nameSpec.trim() || gem.skillId.trim() || gem.gemId.trim()).toLowerCase();
}

function detectGemAndSocketUpgrades(
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  warnings: string[]
): CandidateUpgrade[] {
  const currentGroups = new Map<string, Pob2SkillGroup>();
  for (const group of snapshot.skills) {
    if (!group.enabled) continue;
    const id = getGroupIdentity(group);
    if (id.keyName) {
      currentGroups.set(id.keyName.toLowerCase(), group);
    }
  }

  const results: CandidateUpgrade[] = [];
  for (const targetGroup of targetBuild.skills) {
    if (!targetGroup.enabled) continue;

    // Fail open on unnamed gems while still diffing valid siblings.
    const validTargetGems: Pob2Gem[] = [];
    for (const gem of targetGroup.gems) {
      if (!gem.enabled) continue;
      if (!gemKey(gem)) {
        warnings.push(
          `[gems] Skipped unnamed gem in "${targetGroup.label || targetGroup.slot || "Skill group"}".`
        );
        continue;
      }
      validTargetGems.push(gem);
    }
    if (validTargetGems.length === 0) continue;

    const primaryName = validTargetGems[0]!.nameSpec.trim() || validTargetGems[0]!.skillId.trim();
    const currentGroup = currentGroups.get(primaryName.toLowerCase());
    const targetSocketCount = validTargetGems.length;
    const currentSocketCount = currentGroup
      ? currentGroup.gems.filter((gem) => gem.enabled).length
      : 0;

    if (currentGroup && targetSocketCount > currentSocketCount) {
      const orbLabel = jewellerOrbLabel(targetSocketCount);
      results.push({
        key: `links:${primaryName}`,
        category: "gems",
        subKind: "socket-links",
        slot: targetGroup.slot || "Skills",
        title: `${primaryName} — Upgrade to ${targetSocketCount}-link`,
        summary: `Expand ${currentSocketCount}-link to ${targetSocketCount}-link via ${orbLabel}`,
        currentText: `${currentSocketCount} linked gems`,
        targetText: `${targetSocketCount} linked gems`,
        baseScore: 70 + targetSocketCount,
        addressesDeficits: [],
        details: [
          `Add sockets on ${primaryName} using ${orbLabel}.`,
          `Target links: ${validTargetGems.map((g) => g.nameSpec || g.skillId).join(", ")}`
        ]
      });
    }

    if (!currentGroup) {
      results.push({
        key: `gem:${primaryName}`,
        category: "gems",
        subKind: "gem",
        slot: targetGroup.slot || "Skills",
        title: `Add skill group — ${primaryName}`,
        summary: `Missing ${primaryName} (${targetSocketCount} gem${targetSocketCount === 1 ? "" : "s"})`,
        currentText: "Not socketed",
        targetText: `${primaryName} (${targetSocketCount} gems)`,
        baseScore: 68,
        addressesDeficits: [],
        details: validTargetGems.map(
          (g) => `${g.nameSpec || g.skillId} (Lv ${g.level}, ${g.quality}% qual)`
        )
      });
      continue;
    }

    const currentGemMap = new Map<string, Pob2Gem>();
    for (const gem of currentGroup.gems) {
      const key = gemKey(gem);
      if (key && gem.enabled) {
        currentGemMap.set(key, gem);
      }
    }

    const gemDiffs: string[] = [];
    for (const targetGem of validTargetGems) {
      const label = targetGem.nameSpec || targetGem.skillId;
      const curGem = currentGemMap.get(gemKey(targetGem));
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
      results.push({
        key: `gem:${primaryName}`,
        category: "gems",
        subKind: "gem",
        slot: targetGroup.slot || "Skills",
        title: `${primaryName} — Gem upgrades`,
        summary: gemDiffs[0] + (gemDiffs.length > 1 ? ` (+${gemDiffs.length - 1} more)` : ""),
        currentText: `${currentGroup.gems.filter((g) => g.enabled).length} active gems`,
        targetText: `${gemDiffs.length} gem delta${gemDiffs.length === 1 ? "" : "s"}`,
        baseScore: 60 + gemDiffs.length * 2,
        addressesDeficits: [],
        details: gemDiffs
      });
    }
  }

  return results;
}

function detectPassiveTreeUpgrades(
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  warnings: string[]
): CandidateUpgrade[] {
  const targetNodes = targetBuild.passiveTree.nodes;
  if (targetNodes.length === 0) return [];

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
      key: "passives:tree",
      category: "passives",
      subKind: "passive-tree",
      slot: "Passive Tree",
      title: `Passive Tree — Allocate ${toAllocate.length}, refund ${toRefund.length}`,
      summary: `Align active spec with ${targetBuild.passiveTree.title || "Target Build"}`,
      currentText: `${snapshot.passiveTree.nodes.length} nodes`,
      targetText: `${targetNodes.length} nodes`,
      baseScore: 50,
      addressesDeficits: [],
      details
    }
  ];
}

function detectJewelUpgrades(
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  hardDeficits: HardDeficit[],
  warnings: string[]
): CandidateUpgrade[] {
  const currentByNode = new Map<number, Pob2Jewel>();
  for (const jewel of snapshot.jewels) {
    currentByNode.set(jewel.nodeId, jewel);
  }

  const results: CandidateUpgrade[] = [];
  for (const targetJewel of targetBuild.jewels) {
    if (!targetJewel.name.trim() && !targetJewel.baseType.trim() && !targetJewel.rawText.trim()) {
      warnings.push(`[jewels] Skipped unreadable jewel at node ${targetJewel.nodeId}.`);
      continue;
    }

    const currentJewel = currentByNode.get(targetJewel.nodeId);
    const targetLines = extractGearComparableLines(targetJewel.rawText);
    const currentLines = currentJewel ? extractGearComparableLines(currentJewel.rawText) : [];
    const targetSig = `${targetJewel.name}|${targetJewel.baseType}|${targetLines.join("|")}`;
    const currentSig = currentJewel
      ? `${currentJewel.name}|${currentJewel.baseType}|${currentLines.join("|")}`
      : "";

    if (targetSig === currentSig) continue;

    const addressed = matchAddressedDeficits(
      targetJewel.rawText,
      currentJewel?.rawText ?? "",
      hardDeficits
    );
    const currentLabel = formatItemLabel(currentJewel);
    const targetLabel = formatItemLabel(targetJewel);

    results.push({
      key: `jewel:${targetJewel.nodeId}`,
      category: "anoint",
      subKind: "jewel",
      slot: `Jewel ${targetJewel.nodeId}`,
      title: `Jewel (Node ${targetJewel.nodeId}) — ${targetJewel.name || targetJewel.baseType}`,
      summary: addressed.length > 0
        ? `Addresses ${addressed.join(", ")} · ${currentLabel} → ${targetLabel}`
        : `Replace ${currentLabel} with ${targetLabel}`,
      currentText: currentLabel,
      targetText: targetLabel,
      baseScore: addressed.length > 0 ? 95 + addressed.length * 10 : 58,
      addressesDeficits: addressed,
      details: extractModSummaryLines(targetJewel.rawText, 4)
    });
  }

  return results;
}

function parseAmuletAnoint(rawText: string): { notable: string | null; invalid: boolean } {
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const match = ALLOCATES_RE.exec(trimmed);
    if (!match) continue;
    const notable = match[1]?.trim() ?? "";
    if (!notable) {
      return { notable: null, invalid: true };
    }
    return { notable, invalid: false };
  }
  return { notable: null, invalid: false };
}

function detectAmuletAnointUpgrade(
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  warnings: string[]
): CandidateUpgrade[] {
  const targetAmulet = targetBuild.items.find((item) => item.slot === "Amulet");
  if (!targetAmulet) return [];

  const targetAnoint = parseAmuletAnoint(targetAmulet.rawText);
  if (targetAnoint.invalid) {
    warnings.push("[anoint] Could not parse target Amulet anoint ('Allocates' entry is empty).");
    return [];
  }
  if (!targetAnoint.notable) return [];

  const currentAmulet = snapshot.items.find((item) => item.slot === "Amulet");
  const currentAnoint = currentAmulet
    ? parseAmuletAnoint(currentAmulet.rawText)
    : { notable: null, invalid: false };

  if (
    currentAnoint.notable &&
    currentAnoint.notable.toLowerCase() === targetAnoint.notable.toLowerCase()
  ) {
    return [];
  }

  const currentText = currentAnoint.notable ?? "None";
  return [
    {
      key: "anoint:Amulet",
      category: "anoint",
      subKind: "anoint",
      slot: "Amulet Anoint",
      title: `Amulet Anoint — ${targetAnoint.notable}`,
      summary: `Anoint via Distilled Emotions (${currentText} → ${targetAnoint.notable})`,
      currentText,
      targetText: targetAnoint.notable,
      baseScore: 66,
      addressesDeficits: [],
      details: [`Target notable: Allocates ${targetAnoint.notable}`]
    }
  ];
}

function extractRuneLines(
  rawText: string,
  slot: string,
  warnings: string[]
): string[] {
  const runes: string[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!RUNE_LINE_RE.test(trimmed)) continue;
    const clean = normalizeTextLine(trimmed);
    // Detect empty/corrupt markers like "{rune}Rune:" with nothing after the colon.
    if (/^(?:rune|soul core)\s*:?$/i.test(clean)) {
      warnings.push(`[runes] Skipped unreadable rune marker on ${slot}.`);
      continue;
    }
    runes.push(clean);
  }
  return runes;
}

function detectRuneUpgrades(
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  hardDeficits: HardDeficit[],
  warnings: string[]
): CandidateUpgrade[] {
  const currentBySlot = new Map<string, Pob2Item>();
  for (const item of snapshot.items) {
    currentBySlot.set(item.slot, item);
  }

  const results: CandidateUpgrade[] = [];
  for (const targetItem of targetBuild.items) {
    if (isFlaskOrCharm(targetItem.slot)) continue;
    const targetRunes = extractRuneLines(targetItem.rawText, targetItem.slot, warnings);
    if (targetRunes.length === 0) continue;

    const currentItem = currentBySlot.get(targetItem.slot);
    const currentRunes = currentItem
      ? extractRuneLines(currentItem.rawText, targetItem.slot, warnings)
      : [];

    const targetSig = [...targetRunes].sort().join("|").toLowerCase();
    const currentSig = [...currentRunes].sort().join("|").toLowerCase();
    if (targetSig === currentSig) continue;

    const addressed = matchAddressedDeficits(
      targetRunes.join("\n"),
      currentRunes.join("\n"),
      hardDeficits
    );

    results.push({
      key: `rune:${targetItem.slot}`,
      category: "gear",
      subKind: "rune",
      slot: `${targetItem.slot} Runes`,
      title: `${targetItem.slot} Runes — ${targetRunes.length} socketed`,
      summary: addressed.length > 0
        ? `Addresses ${addressed.join(", ")} · Update runes/soul cores`
        : `${currentRunes.length} → ${targetRunes.length} target rune(s)`,
      currentText: currentRunes.length > 0 ? currentRunes.join(", ") : "None",
      targetText: targetRunes.join(", "),
      baseScore: addressed.length > 0 ? 98 + addressed.length * 10 : 62,
      addressesDeficits: addressed,
      details: targetRunes
    });
  }

  return results;
}

function detectFlaskAndCharmUpgrades(
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  warnings: string[]
): CandidateUpgrade[] {
  const currentBySlot = new Map<string, Pob2Item>();
  for (const item of snapshot.items) {
    if (isFlaskOrCharm(item.slot)) {
      currentBySlot.set(item.slot, item);
    }
  }

  const results: CandidateUpgrade[] = [];
  for (const targetItem of targetBuild.items) {
    if (!isFlaskOrCharm(targetItem.slot)) continue;
    if (!targetItem.name.trim() && !targetItem.baseType.trim() && !targetItem.rawText.trim()) {
      warnings.push(`[flask-charm] Skipped unreadable ${targetItem.slot} entry.`);
      continue;
    }

    const currentItem = currentBySlot.get(targetItem.slot);
    const targetLines = extractGearComparableLines(targetItem.rawText);
    const currentLines = currentItem ? extractGearComparableLines(currentItem.rawText) : [];
    const targetSig = `${targetItem.rarity}|${targetItem.name}|${targetItem.baseType}|${targetLines.join("|")}`;
    const currentSig = currentItem
      ? `${currentItem.rarity}|${currentItem.name}|${currentItem.baseType}|${currentLines.join("|")}`
      : "";

    if (targetSig === currentSig) continue;

    const currentLabel = formatItemLabel(currentItem);
    const targetLabel = formatItemLabel(targetItem);

    results.push({
      key: `flask-charm:${targetItem.slot}`,
      category: "gear",
      subKind: "flask-charm",
      slot: targetItem.slot,
      title: `${targetItem.slot} — ${targetItem.name || targetItem.baseType}`,
      summary: `Replace ${currentLabel} with ${targetLabel}`,
      currentText: currentLabel,
      targetText: targetLabel,
      baseScore: 48,
      addressesDeficits: [],
      details: extractModSummaryLines(targetItem.rawText, 4)
    });
  }

  return results;
}

export function detectAllUpgrades(
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  hardDeficits: HardDeficit[],
  warnings: string[]
): CandidateUpgrade[] {
  return [
    ...runIsolatedDetector(
      "equipment",
      () => detectEquipmentUpgrades(snapshot, targetBuild, hardDeficits),
      warnings
    ),
    ...runIsolatedDetector(
      "gems",
      (w) => detectGemAndSocketUpgrades(snapshot, targetBuild, w),
      warnings
    ),
    ...runIsolatedDetector(
      "passive-tree",
      (w) => detectPassiveTreeUpgrades(snapshot, targetBuild, w),
      warnings
    ),
    ...runIsolatedDetector(
      "jewels",
      (w) => detectJewelUpgrades(snapshot, targetBuild, hardDeficits, w),
      warnings
    ),
    ...runIsolatedDetector(
      "anoint",
      (w) => detectAmuletAnointUpgrade(snapshot, targetBuild, w),
      warnings
    ),
    ...runIsolatedDetector(
      "runes",
      (w) => detectRuneUpgrades(snapshot, targetBuild, hardDeficits, w),
      warnings
    ),
    ...runIsolatedDetector(
      "flask-charm",
      (w) => detectFlaskAndCharmUpgrades(snapshot, targetBuild, w),
      warnings
    )
  ];
}
