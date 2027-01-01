import { setTimeout as wait } from "node:timers/promises";
import { parseRetryAfterMs, type TradeRateLimiter } from "../../core/trade/rate-limiter";
import type { Trade2Client } from "../../core/trade/client";
import { createLiveWatcher } from "../../core/watcher/watcher";
import type { LiveAlertsApi, LiveAlertsUpdate } from "../../shared/live-alerts-api";
import type { CredentialKind } from "../../shared/setup-api";
import { validPoeSession } from "../setup/connections";
import type { SlotWatch } from "../workspace/live-watch-plan";
import type { PlannerWorkspace } from "../workspace";
import { createDiscordAlertDispatcher } from "./discord";
import { connectTradeLiveSocket } from "./socket";

export function createLiveAlertsService(
  workspace: Pick<PlannerWorkspace, "getLiveWatchPlan" | "readLiveAlerts" | "recordLiveOffers" |
    "saveLiveAlertSettings" | "markLiveAlertsRead" | "dismissLiveAlert" | "markLiveAlertBought" | "resumeLiveWatch">,
  trade: Trade2Client,
  tradeLimiter: TradeRateLimiter,
  readCredential: (kind: CredentialKind) => string | undefined,
  publish: (update: LiveAlertsUpdate) => void
) {
  const shutdown = new AbortController();
  const queueDiscord = createDiscordAlertDispatcher(() => credential("discordWebhook"), shutdown.signal);
  let liveRetryAt = 0;
  let paused = false;

  function liveDelay() {
    return Math.max(liveRetryAt - Date.now(), tradeLimiter.requiredDelayMs("live"));
  }

  const watcher = createLiveWatcher<SlotWatch>({
    search: (watch, signal) => trade.createLiveSearch(watch.league, watch.payload, signal),
    async beforeConnect(signal) {
      for (let delay = liveDelay(); delay > 0; delay = liveDelay()) {
        await wait(Math.min(delay, 2_147_483_647), undefined, { signal });
      }
    },
    connect: (target, searchId, session, events) => connectTradeLiveSocket(
      target, searchId, session, events, (headers, status) => {
        tradeLimiter.observeHeaders("live", headers);
        if (status === 429) {
          const now = Date.now();
          liveRetryAt = Math.max(liveRetryAt, now + (parseRetryAfterMs(headers.get("Retry-After"), now) ?? 0));
        }
        return Math.min(liveDelay(), 2_147_483_647);
      }
    ),
    async onItems(watch, searchId, ids, signal) {
      const { offers } = await trade.fetchListings(watch.league, searchId, ids, watch.rates, signal);
      if (signal.aborted) return;
      const alerts = workspace.recordLiveOffers(watch, offers);
      if (!alerts.length) return;
      publish({ state: read(), deliveredAlertId: alerts.at(-1)?.id });
      for (const alert of alerts) queueDiscord(alert);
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
    return { ...workspace.readLiveAlerts(), ...watcher.status(), paused };
  }

  function reconcile() {
    if (shutdown.signal.aborted) return;
    const { targets, settings } = workspace.getLiveWatchPlan();
    const session = credential("poeSession");
    watcher.reconcile(paused ? [] : targets, settings.maxWatches, session && validPoeSession(session) ? session : undefined);
  }

  function setPaused(next: boolean) {
    if (shutdown.signal.aborted || paused === next) return;
    paused = next;
    reconcile();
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
    },
    async resumeAllLiveWatches() {
      setPaused(false);
      return read();
    }
  };

  return {
    api,
    reconcile,
    status: () => ({ ...watcher.status(), paused }),
    setPaused,
    stop() {
      shutdown.abort();
      watcher.stop();
    }
  };
}
