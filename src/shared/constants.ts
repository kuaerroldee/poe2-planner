import type { MilestoneBundlePrerequisites } from "../core/pob/plan-types";

export const DEFAULT_LEAGUE = "Dawn of the Hunt";
export const MAX_POB2_INPUT_BYTES = 10 * 1024 * 1024;
export const MAX_BUNDLE_MEMBERS = 100;
export const MAX_TITLE_LENGTH = 200;
export const MAX_URL_LENGTH = 2048;
export const MAX_TEXT_LENGTH = 50_000;
export const MAX_PASTE_ITEM_LENGTH = 50_000;
export const MAX_PREREQ_VALUE = 100_000;
export const MAX_FILTER_PRIORITIES = 16;
export const MAX_FILTER_PRICE_EX = 1_000_000;
export const MAX_FILTER_STAT_VALUE = 100_000;
export const MAX_FILTER_WEIGHT = 10;
export const MAX_FILTER_SOCKETS = 6;
export const MAX_FILTER_ITEM_LEVEL = 100;
export const MAX_CUSTOM_AFFIXES = 20;
export const MAX_STAT_ID_LENGTH = 128;
export const MAX_STAT_TEXT_LENGTH = 300;
export const TRADE_CATALOG_TTL_MS = 24 * 60 * 60 * 1000;
export const ECONOMY_RATES_TTL_MS = 30 * 60 * 1000;
export const SLOT_SEARCH_TTL_MS = 5 * 60 * 1000;

export const TRADE_PRICE_CURRENCIES = ["exalted", "divine", "chaos"] as const;

export const TRADE_STAT_KEYS = [
  "fire",
  "cold",
  "lightning",
  "chaos",
  "str",
  "dex",
  "int",
  "spirit",
  "life",
  "es",
  "evasion",
  "physical",
  "speed",
  "crit",
  "multiplier",
  "recoup"
] as const;

export const PREREQ_KEYS: readonly (keyof MilestoneBundlePrerequisites)[] = [
  "minSpirit",
  "minFireResist",
  "minColdResist",
  "minLightningResist",
  "minChaosResist",
  "minStr",
  "minDex",
  "minInt"
];

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function isSafePoeCdnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:" && parsed.hostname === "web.poecdn.com";
  } catch {
    return false;
  }
}
