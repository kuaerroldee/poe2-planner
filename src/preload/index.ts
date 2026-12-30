import { contextBridge, ipcRenderer } from "electron";
import { IPC_CHANNELS } from "../shared/ipc-channels";
import type { CreateProfileInput, PlannerApi } from "../shared/planner-api";

const plannerApi: PlannerApi = {
  getWorkspaceState: () => ipcRenderer.invoke(IPC_CHANNELS.getWorkspaceState),
  createProfile: (input: CreateProfileInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.createProfile, input),
  selectProfile: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.selectProfile, profileId),
  importSnapshot: (profileId: string, rawInput: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.importSnapshot, profileId, rawInput)
};

contextBridge.exposeInMainWorld("plannerApi", plannerApi);
