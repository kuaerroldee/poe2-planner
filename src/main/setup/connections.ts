import type { SetupCheckResult } from "../../shared/setup-api";

const TRADE_ORIGIN = "https://www.pathofexile.com";
const TIMEOUT_MS = 8000;

export function validPoeSession(value: string): boolean {
  return /^[a-zA-Z0-9_-]{1,256}$/.test(value);
}

export function validDiscordWebhook(value: string): boolean {
  return value.length <= 512 &&
    /^https:\/\/discord\.com\/api\/(?:v10\/)?webhooks\/\d+\/[\w-]+$/.test(value);
}

export function createConnectionChecks(request: typeof fetch) {
  return {
    async testTradeConnection(value: string): Promise<SetupCheckResult> {
      if (!validPoeSession(value)) {
        return { status: "invalid", message: "Paste the POESESSID cookie value from your browser." };
      }

      try {
        const response = await request(`${TRADE_ORIGIN}/api/trade2/settings`, {
          redirect: "error",
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { Accept: "application/json", Cookie: `POESESSID=${value}` }
        });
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
      } catch {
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
