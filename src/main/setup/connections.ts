import { DEFAULT_TRADE_USER_AGENT, TRADE2_ORIGIN } from "../../core/trade/client";
import { TradeCloudflareError, TradeRateLimitError, formatCooldown, type TradeRateLimiter } from "../../core/trade/rate-limiter";
import {
  MAX_DISCORD_WEBHOOK_LENGTH, validPoeSession, type SetupCheckResult
} from "../../shared/setup-api";
export { validPoeSession };
const TIMEOUT_MS = 8000;

export function validDiscordWebhook(value: string): boolean {
  return value.length <= MAX_DISCORD_WEBHOOK_LENGTH && value.trim() === value &&
    /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(value);
}

export function createConnectionChecks(request: typeof fetch, tradeRateLimiter: TradeRateLimiter) {
  return {
    async testTradeConnection(value: string): Promise<SetupCheckResult> {
      if (!validPoeSession(value)) {
        return { status: "invalid", message: "Paste the POESESSID cookie value from your browser." };
      }

      try {
        const response = await tradeRateLimiter.schedule("settings", () =>
          request(`${TRADE2_ORIGIN}/api/trade2/settings`, {
            redirect: "error",
            signal: AbortSignal.timeout(TIMEOUT_MS),
            headers: {
              Accept: "application/json",
              Cookie: `POESESSID=${value}`,
              "User-Agent": DEFAULT_TRADE_USER_AGENT
            }
          })
        );
        await response.body?.cancel();
        if (response.status === 401 || response.status === 403) {
          return {
            status: "rejected",
            message: `Trade2 rejected the session (HTTP ${response.status}). Sign in again and copy a fresh POESESSID.`
          };
        }
        if (response.status === 200 && response.headers.get("content-type")?.includes("application/json")) {
          return { status: "ok", message: "Trade2 accepted your session." };
        }
        return { status: "unavailable", message: `Trade2 could not verify the session (HTTP ${response.status}). Try again later.` };
      } catch (error) {
        if (error instanceof TradeCloudflareError) {
          return {
            status: "unavailable",
            message: "Trade2 requires Cloudflare verification. Click Sign in & Verify Trade2."
          };
        }
        if (error instanceof TradeRateLimitError) {
          const waitNote =
            error.retryAfterMs !== null && error.retryAfterMs > 0
              ? ` Try again in ${formatCooldown(error.retryAfterMs)}.`
              : " Wait before testing again.";
          return { status: "unavailable", message: `Trade2 is rate-limiting requests (HTTP 429).${waitNote}` };
        }
        return { status: "network", message: "Could not reach Trade2. Check your connection and try again." };
      }
    },

    async testBrowserTradeSession(sessionFetch: typeof fetch): Promise<SetupCheckResult> {
      try {
        const response = await tradeRateLimiter.schedule("settings", () =>
          sessionFetch(`${TRADE2_ORIGIN}/api/trade2/settings`, {
            redirect: "error",
            credentials: "include",
            signal: AbortSignal.timeout(TIMEOUT_MS),
            headers: { Accept: "application/json" }
          })
        );
        await response.body?.cancel();
        if (response.status === 401 || response.status === 403) {
          return {
            status: "rejected",
            message: `Trade2 rejected the browser session (HTTP ${response.status}). Sign in again via Sign in & Verify Trade2.`
          };
        }
        if (response.status === 200 && response.headers.get("content-type")?.includes("application/json")) {
          return { status: "ok", message: "Trade2 accepted your browser session." };
        }
        return { status: "unavailable", message: `Trade2 could not verify the session (HTTP ${response.status}). Try again later.` };
      } catch (error) {
        if (error instanceof TradeCloudflareError) {
          return {
            status: "unavailable",
            message: "Trade2 requires Cloudflare verification. Click Sign in & Verify Trade2."
          };
        }
        if (error instanceof TradeRateLimitError) {
          const waitNote =
            error.retryAfterMs !== null && error.retryAfterMs > 0
              ? ` Try again in ${formatCooldown(error.retryAfterMs)}.`
              : " Wait before testing again.";
          return { status: "unavailable", message: `Trade2 is rate-limiting requests (HTTP 429).${waitNote}` };
        }
        return { status: "network", message: "Could not reach Trade2. Check your connection and try again." };
      }
    },

    async sendDiscordTest(value: string): Promise<SetupCheckResult> {
      if (!validDiscordWebhook(value)) {
        return { status: "invalid", message: "Paste the webhook URL copied from Discord." };
      }

      try {
        const response = await request(value + "?wait=true", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            embeds: [{ title: "PoE 2 Planner test", description: "Your Discord webhook received a test alert." }],
            allowed_mentions: { parse: [] }
          })
        });
        if (response.status === 200) {
          const message = await response.json().catch(() => null);
          if (typeof message?.id === "string" && /^\d+$/.test(message.id)) {
            return { status: "ok", message: "Discord confirmed delivery of the test embed." };
          }
          return { status: "unavailable", message: "Discord returned no confirmation for the test embed." };
        }

        await response.body?.cancel();
        if ([401, 403, 404].includes(response.status)) {
          return { status: "rejected", message: "Discord rejected the webhook. Copy a current URL from Discord." };
        }
        return { status: "unavailable", message: `Discord could not confirm delivery (HTTP ${response.status}). Try again later.` };
      } catch {
        return { status: "network", message: "Could not reach Discord. Check your connection and try again." };
      }
    }
  };
}
