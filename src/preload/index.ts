import { GUIDE_PRESET_FILE_CHANNELS, type GuidePresetFilesApi } from "../shared/guide-preset-api";
import { POB2_VERIFIER_CHANNELS, type Pob2VerifierApi } from "../shared/pob2-verifier-api";
import { LIVE_ALERTS_CHANNELS, type LiveAlertsApi, type LiveAlertsUpdate } from "../shared/live-alerts-api";
import type { IpcRendererEvent } from "electron";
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
  exportGuidePreset: (profileId) => ipcRenderer.invoke(IPC_CHANNELS.exportGuidePreset, profileId),
  importGuidePreset: (raw, destination) => ipcRenderer.invoke(IPC_CHANNELS.importGuidePreset, raw, destination),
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
  searchTradeStats: (query: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.searchTradeStats, query),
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
  sendDiscordTest: (value) => ipcRenderer.invoke(SETUP_CHANNELS.sendDiscordTest, value),
  openTradeSession: () => ipcRenderer.invoke(SETUP_CHANNELS.openTradeSession),
  clearTradeSession: () => ipcRenderer.invoke(SETUP_CHANNELS.clearTradeSession)
};

contextBridge.exposeInMainWorld("setupApi", setupApi);


const liveAlertsApi: LiveAlertsApi = {
  getLiveAlerts: () => ipcRenderer.invoke(LIVE_ALERTS_CHANNELS.get),
  subscribeLiveAlerts: (listener) => {
    const receive = (_event: IpcRendererEvent, update: LiveAlertsUpdate) => listener(update);
    ipcRenderer.on(LIVE_ALERTS_CHANNELS.update, receive);
    return () => ipcRenderer.removeListener(LIVE_ALERTS_CHANNELS.update, receive);
  },
  saveLiveAlertSettings: (settings) => ipcRenderer.invoke(LIVE_ALERTS_CHANNELS.saveSettings, settings),
  markLiveAlertsRead: () => ipcRenderer.invoke(LIVE_ALERTS_CHANNELS.read),
  dismissLiveAlert: (id) => ipcRenderer.invoke(LIVE_ALERTS_CHANNELS.dismiss, id),
  markLiveAlertBought: (id) => ipcRenderer.invoke(LIVE_ALERTS_CHANNELS.bought, id),
  resumeLiveWatch: (key) => ipcRenderer.invoke(LIVE_ALERTS_CHANNELS.resume, key),
  resumeAllLiveWatches: () => ipcRenderer.invoke(LIVE_ALERTS_CHANNELS.resumeAll)
};
contextBridge.exposeInMainWorld("liveAlertsApi", liveAlertsApi);


const pob2VerifierApi: Pob2VerifierApi = {
  chooseInstallation: () => ipcRenderer.invoke(POB2_VERIFIER_CHANNELS.chooseInstallation),
  verifyFinalists: (input) => ipcRenderer.invoke(POB2_VERIFIER_CHANNELS.verifyFinalists, input)
};
contextBridge.exposeInMainWorld("pob2VerifierApi", pob2VerifierApi);

const guidePresetFiles: GuidePresetFilesApi = {
  open: () => ipcRenderer.invoke(GUIDE_PRESET_FILE_CHANNELS.open),
  save: (json) => ipcRenderer.invoke(GUIDE_PRESET_FILE_CHANNELS.save, json)
};
contextBridge.exposeInMainWorld("guidePresetFiles", guidePresetFiles);
