import { contextBridge, ipcRenderer } from "electron";
import { IPC_CHANNELS } from "../shared/ipc-channels";
import type {
  CreateProfileInput,
  PlannerApi,
  SaveMilestoneBundleInput,
  SaveTargetBuildInput
} from "../shared/planner-api";

const plannerApi: PlannerApi = {
  getWorkspaceState: () => ipcRenderer.invoke(IPC_CHANNELS.getWorkspaceState),
  createProfile: (input: CreateProfileInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.createProfile, input),
  selectProfile: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.selectProfile, profileId),
  importSnapshot: (profileId: string, rawInput: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.importSnapshot, profileId, rawInput),
  saveTargetBuild: (profileId: string, input: SaveTargetBuildInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveTargetBuild, profileId, input),
  saveMilestoneBundle: (profileId: string, input: SaveMilestoneBundleInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveMilestoneBundle, profileId, input),
  deleteMilestoneBundle: (profileId: string, bundleId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.deleteMilestoneBundle, profileId, bundleId)
};

contextBridge.exposeInMainWorld("plannerApi", plannerApi);
