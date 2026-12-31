import type { MilestoneBundleDefinition } from "../core/pob/plan-types";
import type { SlotFilterConfig } from "../core/trade/types";
import type { CreateProfileInput, WorkspaceState } from "./planner-api";

export const MAX_GUIDE_PRESET_BYTES = 16 * 1024 * 1024;

export interface GuidePresetV1 {
  schemaVersion: 1;
  targetBuild: {
    title: string;
    pob2Export: string;
    guideUrl: string;
    guideNotes: string;
  };
  milestoneBundles: Omit<MilestoneBundleDefinition, "id">[];
  slotDefaults: Pick<SlotFilterConfig, "upgradeKey" | "maxPriceEx" | "weights">[];
}

export type GuidePresetDestination =
  | { profileId: string }
  | { newProfile: CreateProfileInput };

export type ImportGuidePresetResult =
  | { ok: true; state: WorkspaceState }
  | { ok: false; error: string };

export const GUIDE_PRESET_FILE_CHANNELS = {
  open: "guide-preset:open",
  save: "guide-preset:save"
} as const;

export interface GuidePresetFilesApi {
  open(): Promise<string | null>;
  save(json: string): Promise<boolean>;
}
