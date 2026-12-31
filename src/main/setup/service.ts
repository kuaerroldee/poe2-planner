import { constants, readFileSync } from "node:fs";
import { access, stat } from "node:fs/promises";
import path from "node:path";
import { parseEnv } from "node:util";
import type { TradeRateLimiter } from "../../core/trade/rate-limiter";
import type { CredentialKind, Pob2Installation, SetupApi, SetupCheckResult } from "../../shared/setup-api";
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

async function isFile(file: string, mode: number): Promise<boolean> {
  try {
    if (!(await stat(file)).isFile()) return false;
    await access(file, mode);
    return true;
  } catch {
    return false;
  }
}

async function verifyPob2Installation(input: Pob2Installation): Promise<SetupCheckResult> {
  if (!path.isAbsolute(input.pob2Directory) || !path.isAbsolute(input.luaJitPath)) {
    return { status: "invalid", message: "Enter absolute paths to the PoB2 folder and LuaJIT executable." };
  }

  const wrapperPaths = [
    path.join(input.pob2Directory, "HeadlessWrapper.lua"),
    path.join(input.pob2Directory, "src", "HeadlessWrapper.lua")
  ];
  const wrappers = await Promise.all(wrapperPaths.map((file) => isFile(file, constants.R_OK)));
  if (!wrappers.some(Boolean)) {
    return { status: "invalid", message: "Could not read HeadlessWrapper.lua in the PoB2 folder or its src folder." };
  }
  if (
    !/^luajit(?:[-.]\d[\w.-]*)?(?:\.exe)?$/i.test(path.basename(input.luaJitPath)) ||
    !(await isFile(input.luaJitPath, constants.X_OK))
  ) {
    return { status: "invalid", message: "Could not find an executable LuaJIT file at that path." };
  }
  return { status: "ok", message: "PoB2 wrapper and executable LuaJIT file found." };
}

export function createSetupService(
  workspace: Pick<PlannerWorkspace, "readSetup" | "writeSetup" | "refreshSetupLeagues">,
  encryption: EncryptionAdapter,
  overrides: Partial<Record<CredentialKind, string>>,
  tradeRateLimiter: TradeRateLimiter,
  request: typeof fetch = fetch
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
        }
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
    testTradeConnection: (draft) => check("poeSession", draft, checks.testTradeConnection),
    sendDiscordTest: (draft) => check("discordWebhook", draft, checks.sendDiscordTest)
  };
}
