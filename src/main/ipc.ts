import type { IpcMain } from "electron";
import { IPC_CHANNELS } from "../shared/ipc-channels";
import type { CreateProfileInput, PlannerApi } from "../shared/planner-api";

export function registerPlannerIpcHandlers(ipcMain: IpcMain, workspace: PlannerApi): void {
  ipcMain.handle(IPC_CHANNELS.getWorkspaceState, () => workspace.getWorkspaceState());
  ipcMain.handle(IPC_CHANNELS.createProfile, (_event, input: CreateProfileInput) =>
    workspace.createProfile(input)
  );
  ipcMain.handle(IPC_CHANNELS.selectProfile, (_event, profileId: string) =>
    workspace.selectProfile(profileId)
  );
  ipcMain.handle(IPC_CHANNELS.importSnapshot, (_event, profileId: string, rawInput: string) =>
    workspace.importSnapshot(profileId, rawInput)
  );
}
