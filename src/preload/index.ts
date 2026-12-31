import { SETUP_CHANNELS, type SetupApi } from "../shared/setup-api";
import { contextBridge, ipcRenderer } from "electron";
import type { SlotFilterConfig } from "../core/trade";
import { IPC_CHANNELS } from "../shared/ipc-channels";
import type {
  CreateProfileInput,
  MarkListingBoughtInput,
  PasteItemInput,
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
    ipcRenderer.invoke(IPC_CHANNELS.resetSlotFilter, profileId, upgradeKey),
  markListingBought: (profileId: string, input: MarkListingBoughtInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.markListingBought, profileId, input),
  pasteItem: (profileId: string, input: PasteItemInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.pasteItem, profileId, input),
  completeUpgradeStep: (profileId: string, upgradeKey: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.completeUpgradeStep, profileId, upgradeKey),
  applyMilestoneBundle: (profileId: string, bundleId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.applyMilestoneBundle, profileId, bundleId),
  undoLastLocalChange: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.undoLastLocalChange, profileId),
  revertLocalChanges: (profileId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.revertLocalChanges, profileId)
};

contextBridge.exposeInMainWorld("plannerApi", plannerApi);


const setupApi: SetupApi = {
  getSetupState: (refreshLeagues) => ipcRenderer.invoke(SETUP_CHANNELS.getSetupState, refreshLeagues),
  saveSetup: (input) => ipcRenderer.invoke(SETUP_CHANNELS.saveSetup, input),
  verifyPob2Installation: (input) => ipcRenderer.invoke(SETUP_CHANNELS.verifyPob2Installation, input),
  testTradeConnection: (value) => ipcRenderer.invoke(SETUP_CHANNELS.testTradeConnection, value),
  sendDiscordTest: (value) => ipcRenderer.invoke(SETUP_CHANNELS.sendDiscordTest, value)
};

contextBridge.exposeInMainWorld("setupApi", setupApi);
