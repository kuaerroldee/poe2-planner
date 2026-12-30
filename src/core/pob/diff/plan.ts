import type {
  BuildStateData,
  BuildUpgradePlanInput,
  MilestoneBundleDefinition,
  MilestoneBundleMemberStatus,
  MilestoneBundlePrerequisites,
  MilestoneBundleStatus,
  UpgradeCategory,
  UpgradeCategoryCounts,
  UpgradePlan,
  UpgradePriorityTier,
  UpgradeQueueItem
} from "../plan-types";
import { detectAllUpgrades, type CandidateUpgrade } from "./detectors";
import { computeHardDeficits } from "./stats";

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
  candidatesByKey: Map<string, CandidateUpgrade>
): {
  statuses: MilestoneBundleStatus[];
  bundleByKey: Map<string, MilestoneBundleStatus>;
} {
  const statuses: MilestoneBundleStatus[] = [];
  const bundleByKey = new Map<string, MilestoneBundleStatus>();

  for (const bundle of bundles) {
    const unmetPrerequisites = evaluatePrerequisites(bundle.prerequisites, snapshot);
    const uniqueKeys = [...new Set(bundle.memberKeys.map((k) => k.trim()).filter(Boolean))];
    const members: MilestoneBundleMemberStatus[] = uniqueKeys.map((upgradeKey) => {
      const candidate = candidatesByKey.get(upgradeKey);
      if (!candidate) {
        return {
          upgradeKey,
          label: fallbackLabelForKey(upgradeKey),
          category: inferCategoryFromKey(upgradeKey),
          satisfied: true,
          reason: "Matches Target Build"
        };
      }
      return {
        upgradeKey,
        label: candidate.title,
        category: candidate.category,
        satisfied: false,
        reason:
          unmetPrerequisites.length > 0
            ? `Waiting for ${unmetPrerequisites.join(", ")}`
            : "Ready to equip together"
      };
    });

    const readyCount = members.filter((m) => m.satisfied).length;
    const totalCount = members.length;
    const status: MilestoneBundleStatus["status"] =
      totalCount > 0 && readyCount === totalCount
        ? "complete"
        : unmetPrerequisites.length > 0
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
      unmetPrerequisites,
      members
    };

    statuses.push(bundleStatus);
    for (const member of members) {
      const existing = bundleByKey.get(member.upgradeKey);
      // A locked bundle takes precedence over ready/complete to prevent partial recommendation.
      if (!existing || (existing.status !== "locked" && bundleStatus.status === "locked")) {
        bundleByKey.set(member.upgradeKey, bundleStatus);
      }
    }
  }

  return { statuses, bundleByKey };
}

export function buildUpgradePlan(input: BuildUpgradePlanInput): UpgradePlan {
  const { snapshot, targetBuild, milestoneBundles = [] } = input;
  const warnings: string[] = [];

  // Pass 1: discover candidates without bundle floors so we know which bundles are incomplete.
  const preliminaryDeficits = computeHardDeficits(snapshot, targetBuild, []);
  const preliminaryCandidates = detectAllUpgrades(snapshot, targetBuild, preliminaryDeficits, []);
  const prelimByKey = new Map(preliminaryCandidates.map((c) => [c.key, c]));
  const incompleteBundles = milestoneBundles.filter((bundle) =>
    bundle.memberKeys.some((key) => prelimByKey.has(key.trim()))
  );

  // Pass 2: include incomplete bundle prerequisite floors in hard deficits and collect warnings once.
  const hardDeficits = computeHardDeficits(snapshot, targetBuild, incompleteBundles);
  const candidates = detectAllUpgrades(snapshot, targetBuild, hardDeficits, warnings);
  const candidatesByKey = new Map(candidates.map((c) => [c.key, c]));
  const { statuses, bundleByKey } = evaluateBundles(milestoneBundles, snapshot, candidatesByKey);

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

    return {
      key: candidate.key,
      category: candidate.category,
      subKind: candidate.subKind,
      slot: candidate.slot,
      title: candidate.title,
      summary: candidate.summary,
      currentText: candidate.currentText,
      targetText: candidate.targetText,
      priorityTier,
      priorityScore: candidate.baseScore,
      bundleId: bundle?.id ?? null,
      bundleName: bundle?.name ?? null,
      bundleLocked: isLocked,
      lockReason,
      addressesDeficits: candidate.addressesDeficits,
      details: candidate.details
    };
  });

  queue.sort((a, b) => {
    const tierDiff = TIER_RANK[a.priorityTier] - TIER_RANK[b.priorityTier];
    if (tierDiff !== 0) return tierDiff;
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
