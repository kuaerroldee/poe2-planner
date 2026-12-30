import type {
  Pob2BuildMetadata,
  Pob2DecodeError,
  Pob2Item,
  Pob2Jewel,
  Pob2PassiveTree,
  Pob2SkillGroup,
  Pob2Vitals
} from "../core/pob/types";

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

export interface WorkspaceState {
  userDataDir: string;
  activeProfileId: string;
  profiles: ProfileSummary[];
  activeSnapshot: SnapshotSummary | null;
  snapshotHistory: SnapshotHistoryEntry[];
}

export interface CreateProfileInput {
  name: string;
  league: string;
}

export type ImportSnapshotResult =
  | { ok: true; state: WorkspaceState; snapshot: SnapshotSummary }
  | { ok: false; error: Pob2DecodeError };

export interface PlannerApi {
  getWorkspaceState(): Promise<WorkspaceState>;
  createProfile(input: CreateProfileInput): Promise<WorkspaceState>;
  selectProfile(profileId: string): Promise<WorkspaceState>;
  importSnapshot(profileId: string, rawInput: string): Promise<ImportSnapshotResult>;
}
