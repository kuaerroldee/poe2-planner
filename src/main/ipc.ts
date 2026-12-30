import type { IpcMain } from "electron";
import { MAX_POB2_INPUT_BYTES } from "../shared/constants";
import { IPC_CHANNELS } from "../shared/ipc-channels";
import type { CreateProfileInput, PlannerApi } from "../shared/planner-api";

function assertNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${label} must be a non-empty string.`);
  }
  return value;
}

function assertCreateProfileInput(value: unknown): CreateProfileInput {
  if (value === null || typeof value !== "object") {
    throw new TypeError("Profile input must be an object.");
  }
  const candidate = value as Record<string, unknown>;
  return {
    name: assertNonEmptyString(candidate.name, "Profile name"),
    league: assertNonEmptyString(candidate.league, "League name")
  };
}

function assertRawSnapshotInput(value: unknown): string {
  if (typeof value !== "string") {
    throw new TypeError("Snapshot input must be a string.");
  }
  if (Buffer.byteLength(value, "utf8") > MAX_POB2_INPUT_BYTES) {
    throw new RangeError("Snapshot input exceeds the maximum supported size (10 MB).");
  }
  return value;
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
        assertRawSnapshotInput(rawInput)
      )
  );
}
