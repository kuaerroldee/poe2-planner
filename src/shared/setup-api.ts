import type { WorkspaceState } from "./planner-api";

export const SETUP_CHANNELS = {
  getSetupState: "planner:get-setup-state",
  saveSetup: "planner:save-setup",
  verifyPob2Installation: "planner:verify-pob2-installation",
  testTradeConnection: "planner:test-trade-connection",
  sendDiscordTest: "planner:send-discord-test",
  openTradeSession: "planner:open-trade-session",
  clearTradeSession: "planner:clear-trade-session"
} as const;

export const MAX_POE_SESSION_LENGTH = 256;
export const MAX_DISCORD_WEBHOOK_LENGTH = 512;
export const MAX_INSTALLATION_PATH_LENGTH = 4096;

export function validPoeSession(value: string): boolean {
  return value.length <= MAX_POE_SESSION_LENGTH && value.trim() === value && /^[a-zA-Z0-9_-]+$/.test(value);
}

export type CredentialKind = "poeSession" | "discordWebhook";
export type CredentialSource = "missing" | "stored" | "developer";

export interface Pob2Installation {
  pob2Directory: string;
  luaJitPath: string;
}

export interface SetupState extends Pob2Installation {
  complete: boolean;
  secureStorage: boolean;
  leagues: string[];
  credentials: Record<CredentialKind, CredentialSource>;
  tradeBrowserSession?: boolean;
}

export interface SaveSetupInput extends Pob2Installation {
  profileId: string;
  league: string;
  /** Omit to keep, null to remove, or supply a replacement. */
  poeSession?: string | null;
  discordWebhook?: string | null;
}

export interface SetupCheckResult {
  status: "ok" | "invalid" | "rejected" | "network" | "unavailable";
  message: string;
}

export interface SetupApi {
  getSetupState(refreshLeagues?: boolean): Promise<SetupState>;
  saveSetup(input: SaveSetupInput): Promise<WorkspaceState>;
  verifyPob2Installation(input: Pob2Installation): Promise<SetupCheckResult>;
  testTradeConnection(value?: string): Promise<SetupCheckResult>;
  sendDiscordTest(value?: string): Promise<SetupCheckResult>;
  openTradeSession?(): Promise<SetupCheckResult>;
  clearTradeSession?(): Promise<SetupState>;
}
