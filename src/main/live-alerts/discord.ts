import { formatDiscordAlert } from "../../core/watcher/alerts";
import type { LiveAlert } from "../../shared/live-alerts-api";
import { validDiscordWebhook } from "../setup/connections";

export async function sendDiscordAlert(
  value: string, alert: LiveAlert, signal: AbortSignal, request: typeof fetch = fetch
): Promise<void> {
  if (!validDiscordWebhook(value)) return;
  const response = await request(value, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(formatDiscordAlert(alert.slot, alert.offer))
  });
  await response.body?.cancel();
}
