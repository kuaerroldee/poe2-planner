import { contextBridge, ipcRenderer } from "electron";
import type { SlotFilterConfig } from "../core/trade";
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
    ipcRenderer.invoke(IPC_CHANNELS.deleteMilestoneBundle, profileId, bundleId),
  refreshMarketData: (profileId: string, force?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.refreshMarketData, profileId, force),
  searchSlotListings: (profileId: string, upgradeKey: string, force?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.searchSlotListings, profileId, upgradeKey, force),
  saveSlotFilter: (profileId: string, filter: SlotFilterConfig) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveSlotFilter, profileId, filter),
  resetSlotFilter: (profileId: string, upgradeKey: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.resetSlotFilter, profileId, upgradeKey)
};

contextBridge.exposeInMainWorld("plannerApi", plannerApi);
