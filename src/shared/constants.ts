import type { MilestoneBundlePrerequisites } from "../core/pob/plan-types";

export const DEFAULT_LEAGUE = "Dawn of the Hunt";
export const MAX_POB2_INPUT_BYTES = 10 * 1024 * 1024;
export const MAX_BUNDLE_MEMBERS = 100;
export const MAX_TITLE_LENGTH = 200;
export const MAX_URL_LENGTH = 2048;
export const MAX_TEXT_LENGTH = 50_000;
export const MAX_PREREQ_VALUE = 100_000;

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
