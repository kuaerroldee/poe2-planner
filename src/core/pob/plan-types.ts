import type { ParsedPob2Build } from "./types";

export type UpgradeCategory = "gear" | "gems" | "anoint" | "passives";

export type UpgradeSubKind =
  | "equipment"
  | "gem"
  | "socket-links"
  | "jewel"
  | "anoint"
  | "rune"
  | "flask-charm"
  | "passive-tree";

export type UpgradePriorityTier =
  | "cap-fix"
  | "milestone-ready"
  | "general"
  | "milestone-locked";

export interface MilestoneBundlePrerequisites {
  minSpirit?: number;
  minFireResist?: number;
  minColdResist?: number;
  minLightningResist?: number;
  minChaosResist?: number;
  minStr?: number;
  minDex?: number;
  minInt?: number;
}

export interface MilestoneBundleDefinition {
  id: string;
  name: string;
  notes: string;
  prerequisites: MilestoneBundlePrerequisites;
  memberKeys: string[];
}

export interface HardDeficit {
  id: string;
  kind: "resistance" | "attribute" | "spirit";
  label: string;
  current: number;
  required: number;
  missing: number;
  summary: string;
}

export interface MilestoneBundleMemberStatus {
  upgradeKey: string;
  label: string;
  category: UpgradeCategory | null;
  satisfied: boolean;
  reason: string;
}

export interface MilestoneBundleStatus {
  id: string;
  name: string;
  notes: string;
  prerequisites: MilestoneBundlePrerequisites;
  status: "locked" | "ready" | "complete";
  readyCount: number;
  totalCount: number;
  unmetPrerequisites: string[];
  members: MilestoneBundleMemberStatus[];
}

export interface UpgradeQueueItem {
  key: string;
  category: UpgradeCategory;
  subKind: UpgradeSubKind;
  slot: string;
  title: string;
  summary: string;
  currentText: string;
  targetText: string;
  priorityTier: UpgradePriorityTier;
  priorityScore: number;
  bundleId: string | null;
  bundleName: string | null;
  bundleLocked: boolean;
  lockReason: string | null;
  addressesDeficits: string[];
  details: string[];
}

export interface UpgradeCategoryCounts {
  all: number;
  gear: number;
  gems: number;
  anoint: number;
  passives: number;
}

export interface UpgradePlan {
  hardDeficits: HardDeficit[];
  milestoneBundles: MilestoneBundleStatus[];
  queue: UpgradeQueueItem[];
  categoryCounts: UpgradeCategoryCounts;
  warnings: string[];
}

export type BuildStateData = Omit<ParsedPob2Build, "rawXml">;

export interface BuildUpgradePlanInput {
  snapshot: BuildStateData;
  targetBuild: BuildStateData;
  milestoneBundles?: MilestoneBundleDefinition[];
}
