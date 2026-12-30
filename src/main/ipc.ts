import type { IpcMain } from "electron";
import type { MilestoneBundlePrerequisites } from "../core/pob";
import {
  MAX_BUNDLE_MEMBERS,
  MAX_POB2_INPUT_BYTES,
  MAX_PREREQ_VALUE,
  MAX_TEXT_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_URL_LENGTH,
  PREREQ_KEYS
} from "../shared/constants";
import { IPC_CHANNELS } from "../shared/ipc-channels";
import type {
  CreateProfileInput,
  PlannerApi,
  SaveMilestoneBundleInput,
  SaveTargetBuildInput
} from "../shared/planner-api";

function assertObject(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function assertNonEmptyString(value: unknown, label: string, maxLength = MAX_TITLE_LENGTH): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${label} must be a non-empty string.`);
  }
  if (value.length > maxLength) {
    throw new RangeError(`${label} exceeds maximum length (${maxLength} characters).`);
  }
  return value;
}

function assertString(value: unknown, label: string, maxLength = MAX_TEXT_LENGTH): string {
  if (typeof value !== "string") {
    throw new TypeError(`${label} must be a string.`);
  }
  if (value.length > maxLength) {
    throw new RangeError(`${label} exceeds maximum length (${maxLength} characters).`);
  }
  return value;
}

function assertCreateProfileInput(value: unknown): CreateProfileInput {
  const candidate = assertObject(value, "Profile input");
  return {
    name: assertNonEmptyString(candidate.name, "Profile name"),
    league: assertNonEmptyString(candidate.league, "League name")
  };
}

function assertRawPob2Input(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${label} must be a string.`);
  }
  if (Buffer.byteLength(value, "utf8") > MAX_POB2_INPUT_BYTES) {
    throw new RangeError(`${label} exceeds the maximum supported size (10 MB).`);
  }
  return value;
}

function assertSaveTargetBuildInput(value: unknown): SaveTargetBuildInput {
  const candidate = assertObject(value, "Target Build input");
  const result: SaveTargetBuildInput = {
    guideUrl: assertString(candidate.guideUrl, "Guide URL", MAX_URL_LENGTH),
    guideNotes: assertString(candidate.guideNotes, "Guide notes", MAX_TEXT_LENGTH)
  };
  if (candidate.rawInput !== undefined) {
    result.rawInput = assertRawPob2Input(candidate.rawInput, "Target Build input");
  }
  if (candidate.title !== undefined) {
    result.title = assertString(candidate.title, "Target Build title", MAX_TITLE_LENGTH);
  }
  return result;
}

function assertPrerequisites(value: unknown): MilestoneBundlePrerequisites {
  const candidate = assertObject(value, "Milestone Bundle prerequisites");
  const out: MilestoneBundlePrerequisites = {};
  for (const key of PREREQ_KEYS) {
    const raw = candidate[key];
    if (raw === undefined) continue;
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      throw new TypeError(`Prerequisite ${key} must be a finite number.`);
    }
    if (raw < 0 || raw > MAX_PREREQ_VALUE) {
      throw new RangeError(`Prerequisite ${key} must be between 0 and ${MAX_PREREQ_VALUE}.`);
    }
    out[key] = raw;
  }
  return out;
}

function assertSaveMilestoneBundleInput(value: unknown): SaveMilestoneBundleInput {
  const candidate = assertObject(value, "Milestone Bundle input");
  if (!Array.isArray(candidate.memberKeys)) {
    throw new TypeError("Milestone Bundle memberKeys must be an array.");
  }
  if (candidate.memberKeys.length > MAX_BUNDLE_MEMBERS) {
    throw new RangeError(`Milestone Bundle cannot contain more than ${MAX_BUNDLE_MEMBERS} pieces.`);
  }
  const memberKeys = candidate.memberKeys.map((entry, idx) =>
    assertNonEmptyString(entry, `Milestone Bundle memberKeys[${idx}]`)
  );

  const result: SaveMilestoneBundleInput = {
    name: assertNonEmptyString(candidate.name, "Milestone Bundle name"),
    notes: assertString(candidate.notes, "Milestone Bundle notes", MAX_TEXT_LENGTH),
    prerequisites: assertPrerequisites(candidate.prerequisites),
    memberKeys
  };
  if (candidate.id !== undefined) {
    result.id = assertNonEmptyString(candidate.id, "Milestone Bundle ID");
  }
  return result;
}

export function registerPlannerIpcHandlers(
  ipcMain: Pick<IpcMain, "handle">,
  workspace: PlannerApi
): void {
  ipcMain.handle(IPC_CHANNELS.getWorkspaceState, () => workspace.getWorkspaceState());
  ipcMain.handle(IPC_CHANNELS.createProfile, (_event, input: unknown) =>
    workspace.createProfile(assertCreateProfileInput(input))
  );
  ipcMain.handle(IPC_CHANNELS.selectProfile, (_event, profileId: unknown) =>
    workspace.selectProfile(assertNonEmptyString(profileId, "Profile ID"))
  );
  ipcMain.handle(
    IPC_CHANNELS.importSnapshot,
    (_event, profileId: unknown, rawInput: unknown) =>
      workspace.importSnapshot(
        assertNonEmptyString(profileId, "Profile ID"),
        assertRawPob2Input(rawInput, "Snapshot input")
      )
  );
  ipcMain.handle(
    IPC_CHANNELS.saveTargetBuild,
    (_event, profileId: unknown, input: unknown) =>
      workspace.saveTargetBuild(
        assertNonEmptyString(profileId, "Profile ID"),
        assertSaveTargetBuildInput(input)
      )
  );
  ipcMain.handle(
    IPC_CHANNELS.saveMilestoneBundle,
    (_event, profileId: unknown, input: unknown) =>
      workspace.saveMilestoneBundle(
        assertNonEmptyString(profileId, "Profile ID"),
        assertSaveMilestoneBundleInput(input)
      )
  );
  ipcMain.handle(
    IPC_CHANNELS.deleteMilestoneBundle,
    (_event, profileId: unknown, bundleId: unknown) =>
      workspace.deleteMilestoneBundle(
        assertNonEmptyString(profileId, "Profile ID"),
        assertNonEmptyString(bundleId, "Milestone Bundle ID")
      )
  );
}
