import { createHash } from "node:crypto";
import {
  MAX_POB2_FINALISTS, type Pob2Deltas, type VerifiedListing,
  type VerifyFinalistsInput, type VerifyFinalistsResult
} from "../../shared/pob2-verifier-api";
import { Pob2ProcessError, runPob2Process, type Pob2Runtime } from "./process";

const CACHE_LIMIT = 256;

export interface FinalistSource {
  xml: string;
  offers: Array<{ offerId: string; itemText: string | null }>;
}

function cacheKey(...parts: string[]): string {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(String(Buffer.byteLength(part)) + ":").update(part);
  return hash.digest("hex");
}

export function createFinalistVerifier(deps: {
  readInput(input: VerifyFinalistsInput): FinalistSource | null;
  isCurrent(input: VerifyFinalistsInput): boolean;
  verificationRevision(): number;
  resolveRuntime(): Promise<Pob2Runtime | null>;
  run?: typeof runPob2Process;
}) {
  const cache = new Map<string, Pob2Deltas>();
  const stopping = new AbortController();
  const run = deps.run ?? runPob2Process;
  let running = false;

  return {
    stop() { stopping.abort(); },

    async verify(input: VerifyFinalistsInput): Promise<VerifyFinalistsResult> {
      if (running) return { status: "busy", message: "PoB2 is already verifying another slot." };
      running = true;
      const revision = deps.verificationRevision();
      try {
        const runtime = await deps.resolveRuntime();
        if (!runtime) {
          return { status: "unavailable", message: "Choose a local PoB2 source folder and LuaJIT executable in Setup." };
        }
        const source = deps.readInput(input);
        if (!source || revision !== deps.verificationRevision() || !deps.isCurrent(input)) {
          return { status: "stale", message: "The Snapshot or listings changed. Open the slot and verify again." };
        }
        const snapshotHash = cacheKey(source.xml);
        const finalists = source.offers.slice(0, MAX_POB2_FINALISTS);
        const pending = new Map<string, string>();
        const keys = finalists.map(({ itemText }) => {
          if (!itemText) return null;
          const key = cacheKey(snapshotHash, input.upgradeKey, runtime.fingerprint, itemText);
          const hit = cache.get(key);
          if (hit) {
            cache.delete(key);
            cache.set(key, hit);
          } else {
            pending.set(key, itemText);
          }
          return key;
        });
        const fresh = new Map<string, Pob2Deltas>();
        if (pending.size) {
          const rows = await run(runtime, {
            xml: source.xml, upgradeKey: input.upgradeKey, items: [...pending.values()]
          }, { signal: stopping.signal });
          [...pending.keys()].forEach((key, index) => {
            const row = rows[index];
            if (row) fresh.set(key, row);
          });
        }
        const runtimeChanged = pending.size > 0 && (await deps.resolveRuntime())?.fingerprint !== runtime.fingerprint;
        if (runtimeChanged) {
          return { status: "stale", message: "The PoB2 installation changed. Verify the listings again." };
        }
        if (stopping.signal.aborted || revision !== deps.verificationRevision() || !deps.isCurrent(input)) {
          return { status: "stale", message: "The Snapshot or listings changed. Open the slot and verify again." };
        }
        const listings: VerifiedListing[] = [];
        finalists.forEach(({ offerId, itemText }, index) => {
          const key = keys[index];
          const deltas = key ? fresh.get(key) ?? cache.get(key) : undefined;
          if (itemText && deltas) listings.push({ offerId, itemText, deltas });
        });
        for (const [key, deltas] of fresh) cache.set(key, deltas);
        while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
        return { status: "ok", listings, skipped: finalists.length - listings.length };
      } catch (error) {
        return {
          status: error instanceof Pob2ProcessError ? error.kind : "failed",
          message: error instanceof Pob2ProcessError ? error.message : "PoB2 could not evaluate these listings."
        };
      } finally {
        running = false;
      }
    }
  };
}
