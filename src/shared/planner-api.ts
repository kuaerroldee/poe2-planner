import type { GuidePresetDestination, ImportGuidePresetResult } from "./guide-preset-api";
import type {
  LocalOverlaySummary,
  MilestoneBundleDefinition,
  MilestoneBundlePrerequisites,
  PasteItemParseErrorCode,
  Pob2BuildMetadata,
  Pob2DecodeError,
  Pob2Item,
  Pob2Jewel,
  Pob2PassiveTree,
  Pob2SkillGroup,
  Pob2Vitals,
  UpgradePlan
} from "../core/pob";
import type {
  EconomyRatesSnapshot,
  SlotFilterConfig,
  SlotTradeSearchResult,
  TradeCatalogStatEntry,
  TradeCatalogStatus
} from "../core/trade";

export interface ProfileSummary {
  id: string;
  name: string;
  league: string;
  createdAt: string;
  updatedAt: string;
  snapshotCount: number;
  latestSnapshotAt: string | null;
}

export interface SnapshotHistoryEntry {
  id: string;
  importedAt: string;
  level: number;
  className: string;
  ascendClassName: string;
  dps: number;
  ehp: number;
}

export interface SnapshotSummary {
  id: string;
  profileId: string;
  importedAt: string;
  build: Pob2BuildMetadata;
  vitals: Pob2Vitals;
  equippedItemCount: number;
  skillGroupCount: number;
  jewelCount: number;
  passiveNodeCount: number;
  items: Pob2Item[];
  skills: Pob2SkillGroup[];
  jewels: Pob2Jewel[];
  passiveTree: Pob2PassiveTree;
  notes: string;
}

export interface TargetBuildSummary {
  profileId: string;
  title: string;
  guideUrl: string;
  guideNotes: string;
  updatedAt: string;
  build: Pob2BuildMetadata;
  vitals: Pob2Vitals;
  equippedItemCount: number;
  skillGroupCount: number;
  jewelCount: number;
  passiveNodeCount: number;
  treeTitle: string;
  notes: string;
}

export interface SaveTargetBuildInput {
  rawInput?: string;
  title?: string;
  guideUrl: string;
  guideNotes: string;
}

export type SaveTargetBuildResult =
  | { ok: true; state: WorkspaceState; targetBuild: TargetBuildSummary }
  | { ok: false; error: Pob2DecodeError };

export interface SaveMilestoneBundleInput {
  id?: string;
  name: string;
  notes: string;
  prerequisites: MilestoneBundlePrerequisites;
  memberKeys: string[];
}

export interface WorkspaceState {
  userDataDir: string;
  activeProfileId: string;
  profiles: ProfileSummary[];
  activeSnapshot: SnapshotSummary | null;
  snapshotHistory: SnapshotHistoryEntry[];
  activeTargetBuild: TargetBuildSummary | null;
  milestoneBundles: MilestoneBundleDefinition[];
  upgradePlan: UpgradePlan | null;
  economyRates: EconomyRatesSnapshot | null;
  catalogStatus: TradeCatalogStatus | null;
  slotFilters: Record<string, SlotFilterConfig>;
  slotSearchResults: Record<string, SlotTradeSearchResult>;
  localOverlay: LocalOverlaySummary;
}

export interface MarkListingBoughtInput {
  upgradeKey: string;
  offerId: string;
}

export interface PasteItemInput {
  rawText: string;
  targetUpgradeKey?: string;
}

export type PasteItemErrorCode =
  | PasteItemParseErrorCode
  | "NO_SNAPSHOT"
  | "AMBIGUOUS_SLOT"
  | "UNSUPPORTED_SLOT";

export type PasteItemResult =
  | {
      ok: true;
      state: WorkspaceState;
      mode: "equip-standalone" | "collect-bundle-piece";
      upgradeKey: string;
      bundleId: string | null;
    }
  | {
      ok: false;
      error: {
        code: PasteItemErrorCode;
        message: string;
        candidateKeys?: string[];
      };
    };

export interface CreateProfileInput {
  name: string;
  league: string;
}

export type ImportSnapshotResult =
  | { ok: true; state: WorkspaceState; snapshot: SnapshotSummary }
  | { ok: false; error: Pob2DecodeError };

export interface PlannerApi {
  getWorkspaceState(): Promise<WorkspaceState>;
  exportGuidePreset(profileId: string): Promise<string | null>;
  importGuidePreset(raw: string, destination: GuidePresetDestination): Promise<ImportGuidePresetResult>;
  createProfile(input: CreateProfileInput): Promise<WorkspaceState>;
  selectProfile(profileId: string): Promise<WorkspaceState>;
  importSnapshot(profileId: string, rawInput: string): Promise<ImportSnapshotResult>;
  saveTargetBuild(profileId: string, input: SaveTargetBuildInput): Promise<SaveTargetBuildResult>;
  saveMilestoneBundle(profileId: string, input: SaveMilestoneBundleInput): Promise<WorkspaceState>;
  deleteMilestoneBundle(profileId: string, bundleId: string): Promise<WorkspaceState>;
  refreshMarketData(profileId: string, force?: boolean): Promise<WorkspaceState>;
  searchSlotListings(
    profileId: string,
    upgradeKey: string,
    force?: boolean
  ): Promise<WorkspaceState>;
  searchTradeStats(query: string): Promise<TradeCatalogStatEntry[]>;
  saveSlotFilter(profileId: string, filter: SlotFilterConfig): Promise<WorkspaceState>;
  resetSlotFilter(profileId: string, upgradeKey: string): Promise<WorkspaceState>;
  markListingBought(profileId: string, input: MarkListingBoughtInput): Promise<WorkspaceState>;
  pasteItem(profileId: string, input: PasteItemInput): Promise<PasteItemResult>;
  completeUpgradeStep(profileId: string, upgradeKey: string): Promise<WorkspaceState>;
  applyMilestoneBundle(profileId: string, bundleId: string): Promise<WorkspaceState>;
  undoLastLocalChange(profileId: string): Promise<WorkspaceState>;
  revertLocalChanges(profileId: string): Promise<WorkspaceState>;
}
