import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import type { TradeRateLimiter } from "../../core/trade/rate-limiter";
import type { CredentialKind, Pob2Installation, SetupApi, SetupCheckResult } from "../../shared/setup-api";
import { verifyPob2Installation } from "../pob2/installation";
import type { PlannerWorkspace } from "../workspace";
import { createConnectionChecks, validDiscordWebhook, validPoeSession } from "./connections";
import { createCredentialStore, type EncryptedCredentials, type EncryptionAdapter } from "./credentials";

export interface StoredSetup extends Pob2Installation {
  credentials: EncryptedCredentials;
}

export function readDeveloperOverrides(envFile: string, isPackaged: boolean) {
  if (isPackaged) return {};
  try {
    const env = parseEnv(readFileSync(envFile, "utf8"));
    return {
      poeSession: env.POESESSID?.trim(),
      discordWebhook: env.DISCORD_WEBHOOK_URL?.trim()
    };
  } catch {
    return {};
  }
}

export interface SetupTradeSessionAdapter {
  isReady(): boolean;
  fetch: typeof fetch;
  openVerificationWindow(): Promise<{ signedIn: boolean }>;
  clearSession(): Promise<void>;
}

export function createSetupService(
  workspace: Pick<PlannerWorkspace, "readSetup" | "writeSetup" | "refreshSetupLeagues">,
  encryption: EncryptionAdapter,
  overrides: Partial<Record<CredentialKind, string>>,
  tradeRateLimiter: TradeRateLimiter,
  request: typeof fetch = fetch,
  tradeSession?: SetupTradeSessionAdapter
): SetupApi & { readCredential(kind: CredentialKind): string | undefined } {
  const store = createCredentialStore(encryption, overrides);
  const readCredential = (kind: CredentialKind) => store.get(workspace.readSetup().settings?.credentials ?? {}, kind);
  const checks = createConnectionChecks(request, tradeRateLimiter);

  async function check(
    kind: CredentialKind,
    draft: string | undefined,
    run: (value: string) => Promise<SetupCheckResult>
  ): Promise<SetupCheckResult> {
    let value: string | undefined;
    try {
      value = draft === undefined ? readCredential(kind) : draft.trim();
    } catch {
      return { status: "unavailable", message: "Could not unlock the saved credential. Enter a replacement to test it." };
    }
    if (!value) return { status: "invalid", message: "Enter a credential to test the connection." };
    return run(value);
  }

  return {
    readCredential,
    async getSetupState(refreshLeagues = false) {
      const liveLeagues = refreshLeagues ? await workspace.refreshSetupLeagues().catch(() => []) : [];
      const { settings, leagues } = workspace.readSetup();
      const credentials = settings?.credentials ?? {};
      return {
        complete: settings !== null,
        leagues: liveLeagues.length ? liveLeagues : leagues,
        pob2Directory: settings?.pob2Directory ?? "",
        luaJitPath: settings?.luaJitPath ?? "",
        secureStorage: store.available(),
        credentials: {
          poeSession: store.source(credentials, "poeSession"),
          discordWebhook: store.source(credentials, "discordWebhook")
        },
        ...(tradeSession ? { tradeBrowserSession: tradeSession.isReady() } : {})
      };
    },

    async saveSetup(input) {
      const poeSession = input.poeSession?.trim() ?? input.poeSession;
      const discordWebhook = input.discordWebhook?.trim() ?? input.discordWebhook;
      if (typeof poeSession === "string" && !validPoeSession(poeSession)) {
        throw new Error("Paste the POESESSID cookie value from your browser.");
      }
      if (typeof discordWebhook === "string" && !validDiscordWebhook(discordWebhook)) {
        throw new Error("Paste the webhook URL copied from Discord.");
      }
      const { settings } = workspace.readSetup();
      const credentials = store.update(settings?.credentials ?? {}, { poeSession, discordWebhook });
      return workspace.writeSetup(input.profileId, input.league.trim(), {
        pob2Directory: input.pob2Directory.trim(),
        luaJitPath: input.luaJitPath.trim(),
        credentials
      });
    },

    verifyPob2Installation,
    testTradeConnection: (draft) => {
      if (draft === undefined && tradeSession?.isReady()) {
        return checks.testBrowserTradeSession(tradeSession.fetch);
      }
      return check("poeSession", draft, checks.testTradeConnection);
    },
    sendDiscordTest: (draft) => check("discordWebhook", draft, checks.sendDiscordTest),
    ...(tradeSession
      ? {
          async openTradeSession(): Promise<SetupCheckResult> {
            const { signedIn } = await tradeSession.openVerificationWindow();
            if (!signedIn) {
              return {
                status: "invalid",
                message: "Sign in to pathofexile.com in the Trade2 window to enable Live Search."
              };
            }
            return checks.testBrowserTradeSession(tradeSession.fetch);
          },
          async clearTradeSession() {
            await tradeSession.clearSession();
            return this.getSetupState(false);
          }
        }
      : {})
  };
}
