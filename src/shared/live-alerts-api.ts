import type { TradeListingOffer } from "../core/trade/types";
import type { WorkspaceState } from "./planner-api";

export const LIVE_ALERTS_CHANNELS = {
  get: "planner:get-live-alerts",
  update: "planner:live-alerts-update",
  saveSettings: "planner:save-live-alert-settings",
  read: "planner:read-live-alerts",
  dismiss: "planner:dismiss-live-alert",
  bought: "planner:buy-live-alert",
  resume: "planner:resume-live-watch",
  resumeAll: "planner:resume-all-live-watches"
} as const;

export interface LiveAlertSettings {
  maxWatches: number;
  chime: boolean;
}

export interface LiveAlert {
  id: string;
  upgradeKey: string;
  slot: string;
  createdAt: string;
  unread: boolean;
  statChanges: string[];
  offer: TradeListingOffer;
}

export interface LiveAlertsState {
  profileId: string;
  session: "missing" | "ready" | "expired" | "challenge";
  activeCount: number;
  pendingCount?: number;
  lastError?: string;
  unreadCount: number;
  paused: boolean;
  settings: LiveAlertSettings;
  pausedKeys: string[];
  alerts: LiveAlert[];
}

export interface LiveAlertsUpdate {
  state: LiveAlertsState;
  deliveredAlertId?: string;
}

export interface LiveAlertsApi {
  getLiveAlerts(): Promise<LiveAlertsState>;
  subscribeLiveAlerts(listener: (update: LiveAlertsUpdate) => void): () => void;
  saveLiveAlertSettings(settings: LiveAlertSettings): Promise<LiveAlertsState>;
  markLiveAlertsRead(): Promise<LiveAlertsState>;
  dismissLiveAlert(id: string): Promise<LiveAlertsState>;
  markLiveAlertBought(id: string): Promise<WorkspaceState>;
  resumeLiveWatch(upgradeKey: string): Promise<LiveAlertsState>;
  resumeAllLiveWatches(): Promise<LiveAlertsState>;
}
