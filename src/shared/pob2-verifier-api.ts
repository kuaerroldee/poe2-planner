import type { Pob2Installation } from "./setup-api";

export const POB2_VERIFIER_CHANNELS = {
  chooseInstallation: "planner:choose-pob2-installation",
  verifyFinalists: "planner:verify-pob2-finalists"
} as const;

export const MAX_POB2_FINALISTS = 12;

export const VERIFIED_STAT_KEYS = [
  "dps", "ehp", "fire", "cold", "lightning", "chaos", "str", "dex", "int", "spirit"
] as const;

export type VerifiedStat = typeof VERIFIED_STAT_KEYS[number];
export type Pob2Deltas = Record<VerifiedStat, number>;

export interface VerifiedListing {
  offerId: string;
  itemText: string;
  deltas: Pob2Deltas;
}

export interface VerifyFinalistsInput {
  profileId: string;
  snapshotId: string;
  upgradeKey: string;
}

export type VerifyFinalistsResult =
  | { status: "ok"; listings: VerifiedListing[]; skipped: number }
  | { status: "unavailable" | "stale" | "busy" | "timeout" | "failed"; message: string };

export interface Pob2VerifierApi {
  chooseInstallation(): Promise<Pob2Installation | null>;
  verifyFinalists(input: VerifyFinalistsInput): Promise<VerifyFinalistsResult>;
}
