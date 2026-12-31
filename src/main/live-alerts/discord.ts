import { setTimeout as wait } from "node:timers/promises";
import { parseRetryAfterMs } from "../../core/trade/rate-limiter";
import { formatDiscordAlert } from "../../core/watcher/alerts";
import type { LiveAlert } from "../../shared/live-alerts-api";
import { validDiscordWebhook } from "../setup/connections";

const MAX_PENDING_DISCORD_ALERTS = 100;

export async function sendDiscordAlert(
  value: string, alert: LiveAlert, signal: AbortSignal, request: typeof fetch = fetch
): Promise<number | null> {
  if (!validDiscordWebhook(value)) return null;
  const response = await request(value, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(formatDiscordAlert(alert.slot, alert.offer, alert.statChanges))
  });
  await response.body?.cancel();
  return response.status === 429 ? parseRetryAfterMs(response.headers.get("Retry-After"), Date.now()) ?? 1000 : null;
}

export function createDiscordAlertDispatcher(
  readWebhook: () => string | undefined,
  signal: AbortSignal,
  request: typeof fetch = fetch
) {
  let tail = Promise.resolve();
  let pendingCount = 0;
  let retryAt = 0;

  return (alert: LiveAlert) => {
    if (signal.aborted || pendingCount >= MAX_PENDING_DISCORD_ALERTS || !readWebhook()) return;
    pendingCount += 1;
    tail = tail.then(async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        for (let delay = retryAt - Date.now(); delay > 0; delay = retryAt - Date.now()) {
          await wait(Math.min(delay, 2_147_483_647), undefined, { signal });
        }
        if (signal.aborted) return;
        const webhook = readWebhook();
        if (!webhook) return;
        const retryAfter = await sendDiscordAlert(webhook, alert, signal, request);
        if (retryAfter === null) return;
        retryAt = Date.now() + retryAfter;
      }
    }).catch(() => {
      // The alert is already in the local feed. A network error does not prove Discord rejected the message.
    }).finally(() => { pendingCount -= 1; });
  };
}
