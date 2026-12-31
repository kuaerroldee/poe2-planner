import type { Trade2Client } from "../../core/trade/client";
import { createLiveWatcher } from "../../core/watcher/watcher";
import type { LiveAlertsApi, LiveAlertsUpdate } from "../../shared/live-alerts-api";
import type { CredentialKind } from "../../shared/setup-api";
import { validPoeSession } from "../setup/connections";
import type { SlotWatch } from "../workspace/live-watch-plan";
import type { PlannerWorkspace } from "../workspace";
import { sendDiscordAlert } from "./discord";
import { connectTradeLiveSocket } from "./socket";

export function createLiveAlertsService(
  workspace: PlannerWorkspace,
  trade: Trade2Client,
  readCredential: (kind: CredentialKind) => string | undefined,
  publish: (update: LiveAlertsUpdate) => void
) {
  const shutdown = new AbortController();

  const watcher = createLiveWatcher<SlotWatch>({
    search: (watch, signal) => trade.createLiveSearch(watch.league, watch.payload, signal),
    connect: connectTradeLiveSocket,
    async onItems(watch, searchId, ids, signal) {
      const { offers } = await trade.fetchListings(watch.league, searchId, ids, watch.rates, signal);
      if (signal.aborted) return;
      const alerts = workspace.recordLiveOffers(watch, offers);
      if (!alerts.length) return;
      publish({ state: read(), deliveredAlertId: alerts.at(-1)?.id });
      const webhook = credential("discordWebhook");
      if (webhook) {
        for (const alert of alerts) {
          await sendDiscordAlert(webhook, alert, shutdown.signal).catch(() => {
            // The local alert is already persisted. Avoid retrying an ambiguous Discord delivery.
          });
        }
      }
    },
    onStatus: () => publish({ state: read() })
  });

  function credential(kind: CredentialKind) {
    try {
      return readCredential(kind);
    } catch {
      return undefined;
    }
  }

  function read() {
    return { ...workspace.readLiveAlerts(), ...watcher.status() };
  }

  function reconcile() {
    if (shutdown.signal.aborted) return;
    const { targets, settings } = workspace.getLiveWatchPlan();
    const session = credential("poeSession");
    watcher.reconcile(targets, settings.maxWatches, session && validPoeSession(session) ? session : undefined);
  }

  const api: Omit<LiveAlertsApi, "subscribeLiveAlerts"> = {
    async getLiveAlerts() { return read(); },
    async saveLiveAlertSettings(settings) {
      workspace.saveLiveAlertSettings(settings);
      reconcile();
      return read();
    },
    async markLiveAlertsRead() {
      workspace.markLiveAlertsRead();
      const state = read();
      publish({ state });
      return state;
    },
    async dismissLiveAlert(id) {
      workspace.dismissLiveAlert(id);
      const state = read();
      publish({ state });
      return state;
    },
    async markLiveAlertBought(id) {
      const state = await workspace.markLiveAlertBought(id);
      reconcile();
      return state;
    },
    async resumeLiveWatch(key) {
      workspace.resumeLiveWatch(key);
      reconcile();
      return read();
    }
  };

  return {
    api,
    reconcile,
    stop() {
      shutdown.abort();
      watcher.stop();
    }
  };
}
