import type {
  BuildStateData,
  BuildUpgradePlanInput,
  MilestoneBundleDefinition,
  MilestoneBundleMemberStatus,
  MilestoneBundlePrerequisites,
  MilestoneBundleStatus,
  UpgradeCategory,
  UpgradeCategoryCounts,
  UpgradeMaterialCost,
  UpgradePlan,
  UpgradePlanOverlayInput,
  UpgradePlanPricingInput,
  UpgradePriceSource,
  UpgradePriorityTier,
  UpgradeQueueItem
} from "../plan-types";
import {
  countRemovedPassiveNodes,
  estimatePassiveRespecGold,
  projectSnapshotWithBundlePieces
} from "../overlay";
import {
  BASE_SCORES,
  detectAllUpgrades,
  getModuleForKey,
  type CandidateUpgrade
} from "./detectors";
import { computeHardDeficits, matchAddressedDeficits } from "./stats";

const TIER_RANK: Record<UpgradePriorityTier, number> = {
  "cap-fix": 0,
  "milestone-ready": 1,
  general: 2,
  "milestone-locked": 3
};

function evaluatePrerequisites(
  prerequisites: MilestoneBundlePrerequisites,
  snapshot: BuildStateData
): string[] {
  const unmet: string[] = [];
  const { resistances, attributes, spirit } = snapshot.vitals;

  const check = (
    required: number | undefined,
    actual: number,
    label: string,
    unit = ""
  ) => {
    if (typeof required === "number" && Number.isFinite(required) && actual < required) {
      unmet.push(`${label} ${actual}${unit}/${required}${unit}`);
    }
  };

  check(prerequisites.minSpirit, spirit.total, "Spirit");
  check(prerequisites.minFireResist, resistances.fire, "Fire Resist", "%");
  check(prerequisites.minColdResist, resistances.cold, "Cold Resist", "%");
  check(prerequisites.minLightningResist, resistances.lightning, "Lightning Resist", "%");
  check(prerequisites.minChaosResist, resistances.chaos, "Chaos Resist", "%");
  check(prerequisites.minStr, attributes.str, "Str");
  check(prerequisites.minDex, attributes.dex, "Dex");
  check(prerequisites.minInt, attributes.int, "Int");

  return unmet;
}

function inferCategoryFromKey(key: string): UpgradeCategory | null {
  if (key.startsWith("gear:") || key.startsWith("rune:") || key.startsWith("flask-charm:")) {
    return "gear";
  }
  if (key.startsWith("gem:") || key.startsWith("links:")) {
    return "gems";
  }
  if (key.startsWith("jewel:") || key.startsWith("anoint:")) {
    return "anoint";
  }
  if (key.startsWith("passives:")) {
    return "passives";
  }
  return null;
}

function fallbackLabelForKey(key: string): string {
  const idx = key.indexOf(":");
  return idx >= 0 ? key.slice(idx + 1) : key;
}

function evaluateBundles(
  bundles: MilestoneBundleDefinition[],
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  candidatesByKey: Map<string, CandidateUpgrade>,
  targetKeys: Set<string>,
  failedModules: Set<string>,
  pricing: UpgradePlanPricingInput | undefined,
  overlay: UpgradePlanOverlayInput | undefined
): {
  statuses: MilestoneBundleStatus[];
  bundleByKey: Map<string, MilestoneBundleStatus>;
} {
  const statuses: MilestoneBundleStatus[] = [];
  const bundleByKey = new Map<string, MilestoneBundleStatus>();
  const completedKeys = overlay?.completedKeys ?? new Set<string>();
  const collectedByKey = overlay?.collectedByKey ?? {};
  const appliedBundleIds = overlay?.appliedBundleIds ?? new Set<string>();

  for (const bundle of bundles) {
    const unmetPrerequisites = evaluatePrerequisites(bundle.prerequisites, snapshot);
    const uniqueKeys = [...new Set(bundle.memberKeys.map((k) => k.trim()).filter(Boolean))];
    const unverifiedLabels: string[] = [];
    const collectedPiecesForBundle = uniqueKeys
      .map((key) => collectedByKey[key])
      .filter((piece): piece is NonNullable<typeof piece> => Boolean(piece && piece.bundleId === bundle.id));

    const members: MilestoneBundleMemberStatus[] = uniqueKeys.map((upgradeKey) => {
      if (completedKeys.has(upgradeKey) || appliedBundleIds.has(bundle.id)) {
        const candidate = candidatesByKey.get(upgradeKey);
        return {
          upgradeKey,
          label: candidate?.title ?? fallbackLabelForKey(upgradeKey),
          category: candidate?.category ?? inferCategoryFromKey(upgradeKey),
          satisfied: true,
          collected: false,
          reason: "Equipped in local plan"
        };
      }

      const collectedPiece = collectedByKey[upgradeKey];
      if (collectedPiece && collectedPiece.bundleId === bundle.id) {
        const candidate = candidatesByKey.get(upgradeKey);
        return {
          upgradeKey,
          label: candidate?.title ?? fallbackLabelForKey(upgradeKey),
          category: candidate?.category ?? inferCategoryFromKey(upgradeKey),
          satisfied: false,
          collected: true,
          collectedLabel: collectedPiece.name,
          reason: `Collected (${collectedPiece.name})`
        };
      }

      const candidate = candidatesByKey.get(upgradeKey);
      if (candidate) {
        return {
          upgradeKey,
          label: candidate.title,
          category: candidate.category,
          satisfied: false,
          collected: false,
          reason:
            unmetPrerequisites.length > 0
              ? `Waiting for ${unmetPrerequisites.join(", ")}`
              : "Ready to equip together"
        };
      }

      const mod = getModuleForKey(upgradeKey);
      if (mod && failedModules.has(mod)) {
        const label = fallbackLabelForKey(upgradeKey);
        unverifiedLabels.push(label);
        return {
          upgradeKey,
          label,
          category: inferCategoryFromKey(upgradeKey),
          satisfied: false,
          collected: false,
          reason: `Unverified (${mod} diff skipped)`
        };
      }

      if (!targetKeys.has(upgradeKey)) {
        const label = fallbackLabelForKey(upgradeKey);
        unverifiedLabels.push(label);
        return {
          upgradeKey,
          label,
          category: inferCategoryFromKey(upgradeKey),
          satisfied: false,
          collected: false,
          reason: "Unverified (not in Target Build)"
        };
      }

      return {
        upgradeKey,
        label: fallbackLabelForKey(upgradeKey),
        category: inferCategoryFromKey(upgradeKey),
        satisfied: true,
        collected: false,
        reason: "Matches Target Build"
      };
    });

    const postSwapSnapshot =
      collectedPiecesForBundle.length > 0
        ? projectSnapshotWithBundlePieces(snapshot, collectedPiecesForBundle)
        : snapshot;
    const unmetPostSwap = evaluatePrerequisites(bundle.prerequisites, postSwapSnapshot);
    const projectedPrerequisitesMet = unmetPostSwap.length === 0;

    const allCollectibleReady = members
      .filter((m) =>
        m.upgradeKey.startsWith("gear:") ||
        m.upgradeKey.startsWith("jewel:") ||
        m.upgradeKey.startsWith("flask-charm:")
      )
      .every((m) => m.satisfied || Boolean(m.collected));

    const missingNonPassive = members.filter(
      (m) =>
        !m.satisfied &&
        !m.collected &&
        (m.upgradeKey.startsWith("gear:") ||
          m.upgradeKey.startsWith("jewel:") ||
          m.upgradeKey.startsWith("flask-charm:"))
    );
    let remainingCostEx: number | null = 0;
    if (missingNonPassive.length > 0) {
      let total = 0;
      for (const member of missingNonPassive) {
        const candidate = candidatesByKey.get(member.upgradeKey);
        const price = candidate ? resolvePricing(candidate, pricing).estimatedCostEx : null;
        if (price === null) {
          remainingCostEx = null;
          break;
        }
        total += price;
      }
      if (remainingCostEx !== null) {
        remainingCostEx = Number(total.toFixed(2));
      }
    }

    const includesPassives = uniqueKeys.includes("passives:tree");
    const passiveRespecNodes = includesPassives
      ? countRemovedPassiveNodes(snapshot.passiveTree.nodes, targetBuild.passiveTree.nodes)
      : 0;
    const passiveRespecGold = includesPassives
      ? estimatePassiveRespecGold(passiveRespecNodes, snapshot.build.level)
      : null;

    const allUnmet =
      allCollectibleReady && !projectedPrerequisitesMet
        ? [...unmetPostSwap]
        : [...unmetPrerequisites];
    if (uniqueKeys.length === 0) {
      allUnmet.push("No upgrade pieces configured");
    } else if (unverifiedLabels.length > 0) {
      allUnmet.push(`Unverified: ${unverifiedLabels.join(", ")}`);
    }

    const readyCount = members.filter((m) => m.satisfied).length;
    const collectedCount = members.filter((m) => m.satisfied || Boolean(m.collected)).length;
    const totalCount = members.length;
    const isComplete =
      appliedBundleIds.has(bundle.id) ||
      (totalCount > 0 && readyCount === totalCount && unverifiedLabels.length === 0);
    const canApplyTogether =
      !isComplete &&
      totalCount > 0 &&
      allCollectibleReady &&
      projectedPrerequisitesMet &&
      unverifiedLabels.length === 0;

    const status: MilestoneBundleStatus["status"] = isComplete
      ? "complete"
      : canApplyTogether
        ? "ready"
        : allUnmet.length > 0
          ? "locked"
          : "ready";

    const bundleStatus: MilestoneBundleStatus = {
      id: bundle.id,
      name: bundle.name,
      notes: bundle.notes,
      prerequisites: bundle.prerequisites,
      status,
      readyCount,
      totalCount,
      unmetPrerequisites: canApplyTogether ? [] : allUnmet,
      members,
      collectedCount,
      remainingCostEx,
      passiveRespecNodes,
      passiveRespecGold,
      projectedPrerequisitesMet,
      canApplyTogether
    };

    statuses.push(bundleStatus);
    for (const member of members) {
      const existing = bundleByKey.get(member.upgradeKey);
      if (!existing || (existing.status !== "locked" && bundleStatus.status === "locked")) {
        bundleByKey.set(member.upgradeKey, bundleStatus);
      }
    }
  }

  return { statuses, bundleByKey };
}

function resolvePricing(
  candidate: CandidateUpgrade,
  pricing: UpgradePlanPricingInput | undefined
): {
  estimatedCostEx: number | null;
  priceSource: UpgradePriceSource;
  materials?: UpgradeMaterialCost[];
} {
  if (!pricing) {
    return { estimatedCostEx: null, priceSource: "unavailable" };
  }

  if (candidate.materialNames && candidate.materialNames.length > 0) {
    const itemPrices = pricing.itemPricesInExalted ?? {};
    const counts = new Map<string, number>();
    for (const name of candidate.materialNames) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const materials: UpgradeMaterialCost[] = [...counts.entries()].map(([name, quantity]) => {
      const price = itemPrices[name];
      const costEx =
        typeof price === "number" && Number.isFinite(price) && price > 0
          ? Number((price * quantity).toFixed(2))
          : null;
      return quantity > 1 ? { name, costEx, quantity } : { name, costEx };
    });
    const allPriced = materials.every((m) => m.costEx !== null);
    if (allPriced) {
      const total = materials.reduce((sum, m) => sum + (m.costEx ?? 0), 0);
      return {
        estimatedCostEx: Number(total.toFixed(2)),
        priceSource: "poe-ninja",
        materials
      };
    }
    return { estimatedCostEx: null, priceSource: "unavailable", materials };
  }

  const slotPrice = pricing.slotPricesEx?.[candidate.key];
  if (typeof slotPrice === "number" && Number.isFinite(slotPrice) && slotPrice > 0) {
    return { estimatedCostEx: Number(slotPrice.toFixed(2)), priceSource: "trade-live" };
  }

  return { estimatedCostEx: null, priceSource: "unavailable" };
}

export function buildUpgradePlan(input: BuildUpgradePlanInput): UpgradePlan {
  const { snapshot, targetBuild, milestoneBundles = [], pricing, overlay } = input;
  const completedKeys = overlay?.completedKeys ?? new Set<string>();
  const collectedByKey = overlay?.collectedByKey ?? {};
  const appliedBundleIds = overlay?.appliedBundleIds ?? new Set<string>();
  const warnings: string[] = [];

  // Single detector pass: collect candidates, valid target keys, and any failed modules.
  const baseDeficits = computeHardDeficits(snapshot, targetBuild, []);
  const { candidates: rawCandidates, targetKeys, failedModules } = detectAllUpgrades(
    snapshot,
    targetBuild,
    baseDeficits,
    warnings
  );
  const candidates = rawCandidates.filter((c) => !completedKeys.has(c.key));
  const candidatesByKey = new Map(candidates.map((c) => [c.key, c]));

  // Recompute hard deficits once with incomplete bundles' prerequisite floors included.
  const incompleteBundles = milestoneBundles.filter((bundle) => {
    if (appliedBundleIds.has(bundle.id)) return false;
    const keys = bundle.memberKeys.map((k) => k.trim()).filter(Boolean);
    return (
      keys.length > 0 &&
      keys.some((key) => {
        if (completedKeys.has(key)) return false;
        if (candidatesByKey.has(key) || !targetKeys.has(key)) return true;
        const mod = getModuleForKey(key);
        return mod !== null && failedModules.has(mod);
      })
    );
  });
  const hardDeficits =
    incompleteBundles.length > 0
      ? computeHardDeficits(snapshot, targetBuild, incompleteBundles)
      : baseDeficits;

  // Refresh deficit attribution on candidates with raw stat text when bundle floors raised deficits.
  if (hardDeficits.length > baseDeficits.length || incompleteBundles.length > 0) {
    for (const candidate of candidates) {
      if (candidate.rawTargetText === undefined) continue;
      const addressed = matchAddressedDeficits(
        candidate.rawTargetText,
        candidate.rawCurrentText ?? "",
        hardDeficits
      );
      candidate.addressesDeficits = addressed;
      if (addressed.length > 0) {
        if (candidate.subKind === "rune") {
          candidate.baseScore = Math.max(
            candidate.baseScore,
            BASE_SCORES.runeCapBase + addressed.length * BASE_SCORES.runeCapPerDeficit
          );
        } else if (candidate.subKind === "jewel") {
          candidate.baseScore = Math.max(
            candidate.baseScore,
            BASE_SCORES.jewelCapBase + addressed.length * BASE_SCORES.jewelCapPerDeficit
          );
        } else {
          candidate.baseScore = Math.max(
            candidate.baseScore,
            BASE_SCORES.equipmentCapBase + addressed.length * BASE_SCORES.equipmentCapPerDeficit
          );
        }
      }
    }
  }

  const { statuses, bundleByKey } = evaluateBundles(
    milestoneBundles,
    snapshot,
    targetBuild,
    candidatesByKey,
    targetKeys,
    failedModules,
    pricing,
    overlay
  );

  const queue: UpgradeQueueItem[] = candidates.map((candidate) => {
    const bundle = bundleByKey.get(candidate.key) ?? null;
    const isLocked = bundle?.status === "locked";
    const lockReason = isLocked
      ? `Locked by ${bundle.name} — ${bundle.unmetPrerequisites.join("; ")}`
      : null;

    let priorityTier: UpgradePriorityTier;
    if (isLocked) {
      priorityTier = "milestone-locked";
    } else if (candidate.addressesDeficits.length > 0) {
      priorityTier = "cap-fix";
    } else if (bundle?.status === "ready") {
      priorityTier = "milestone-ready";
    } else {
      priorityTier = "general";
    }

    const addressesDeficits = isLocked ? [] : candidate.addressesDeficits;
    const summary =
      addressesDeficits.length > 0
        ? candidate.subKind === "rune"
          ? `Addresses ${addressesDeficits.join(", ")} · Update runes/soul cores`
          : `Addresses ${addressesDeficits.join(", ")} · ${candidate.currentText} → ${candidate.targetText}`
        : candidate.summary;

    const priceInfo = resolvePricing(candidate, pricing);
    const isCollected = Boolean(
      bundle && collectedByKey[candidate.key]?.bundleId === bundle.id
    );

    return {
      key: candidate.key,
      category: candidate.category,
      subKind: candidate.subKind,
      slot: candidate.slot,
      title: candidate.title,
      summary,
      currentText: candidate.currentText,
      targetText: candidate.targetText,
      priorityTier,
      priorityScore: candidate.baseScore,
      bundleId: bundle?.id ?? null,
      bundleName: bundle?.name ?? null,
      bundleLocked: isLocked,
      lockReason,
      addressesDeficits,
      details: candidate.details,
      baseType: candidate.baseType,
      targetRarity: candidate.targetRarity,
      targetName: candidate.targetName,
      targetModLines: candidate.targetModLines,
      estimatedCostEx: priceInfo.estimatedCostEx,
      priceSource: priceInfo.priceSource,
      materials: priceInfo.materials,
      collected: isCollected
    };
  });

  queue.sort((a, b) => {
    const tierDiff = TIER_RANK[a.priorityTier] - TIER_RANK[b.priorityTier];
    if (tierDiff !== 0) return tierDiff;
    if (pricing) {
      const aCost = a.estimatedCostEx ?? null;
      const bCost = b.estimatedCostEx ?? null;
      if (aCost !== null && bCost !== null) {
        const aVal = a.priorityScore / Math.max(aCost, 0.01);
        const bVal = b.priorityScore / Math.max(bCost, 0.01);
        if (bVal !== aVal) return bVal - aVal;
      } else if (aCost !== null || bCost !== null) {
        return aCost !== null ? -1 : 1;
      }
    }
    const scoreDiff = b.priorityScore - a.priorityScore;
    if (scoreDiff !== 0) return scoreDiff;
    return a.key.localeCompare(b.key);
  });

  const categoryCounts: UpgradeCategoryCounts = {
    all: queue.length,
    gear: 0,
    gems: 0,
    anoint: 0,
    passives: 0
  };
  for (const item of queue) {
    categoryCounts[item.category] += 1;
  }

  return {
    hardDeficits,
    milestoneBundles: statuses,
    queue,
    categoryCounts,
    warnings
  };
}
