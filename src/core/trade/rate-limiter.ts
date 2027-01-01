const RULE_NAMES = ["Ip", "Account"] as const;

export interface RateLimitRule {
  maxHits: number;
  periodSeconds: number;
  penaltySeconds: number;
}

export interface RateLimitStateEntry {
  currentHits: number;
  periodSeconds: number;
  activePenaltySeconds: number;
}

export interface TradeRateLimiterOptions {
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  maxWaitMs?: number;
  maxRetries?: number;
}

export function formatCooldown(ms: number): string {
  const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
}

export function isCloudflareChallenge(headers: Headers): boolean {
  return (headers.get("cf-mitigated") ?? "").toLowerCase().includes("challenge");
}

export class TradeCloudflareError extends Error {
  readonly status: number;
  readonly scope: string;

  constructor(
    status: number,
    scope: string,
    message = "Trade2 requires Cloudflare verification. Click Verify Trade2 Session to continue."
  ) {
    super(message);
    this.name = "TradeCloudflareError";
    this.status = status;
    this.scope = scope;
  }
}

export class TradeRateLimitError extends Error {
  readonly scope: string;
  readonly retryAfterMs: number | null;

  constructor(message: string, scope: string, retryAfterMs: number | null = null) {
    super(message);
    this.name = "TradeRateLimitError";
    this.scope = scope;
    this.retryAfterMs = retryAfterMs;
  }
}

interface TrackedBucket {
  maxHits: number;
  periodMs: number;
  blockedUntilMs: number;
  hits: number[];
}

export function parseRateLimitPolicy(headerValue: string | null): RateLimitRule[] {
  if (!headerValue) return [];
  const rules: RateLimitRule[] = [];
  for (const part of headerValue.split(",")) {
    const pieces = part.trim().split(":").map((s) => Number(s));
    if (pieces.length !== 3 || pieces.some((n) => !Number.isFinite(n) || n < 0)) {
      return [];
    }
    const [maxHits, periodSeconds, penaltySeconds] = pieces as [number, number, number];
    if (maxHits <= 0 || periodSeconds <= 0) return [];
    rules.push({ maxHits, periodSeconds, penaltySeconds });
  }
  return rules;
}

export function parseRateLimitState(headerValue: string | null): RateLimitStateEntry[] {
  if (!headerValue) return [];
  const entries: RateLimitStateEntry[] = [];
  for (const part of headerValue.split(",")) {
    const pieces = part.trim().split(":").map((s) => Number(s));
    if (pieces.length !== 3 || pieces.some((n) => !Number.isFinite(n) || n < 0)) {
      return [];
    }
    const [currentHits, periodSeconds, activePenaltySeconds] = pieces as [number, number, number];
    if (periodSeconds <= 0) return [];
    entries.push({ currentHits, periodSeconds, activePenaltySeconds });
  }
  return entries;
}

export function parseRetryAfterMs(headerValue: string | null, nowMs: number): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  const asSeconds = Number(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.round(asSeconds * 1000);
  }
  const asDate = Date.parse(trimmed);
  if (!Number.isNaN(asDate)) {
    return Math.max(0, asDate - nowMs);
  }
  return null;
}

export class TradeRateLimiter {
  private readonly clock: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly maxWaitMs: number;
  private readonly maxRetries: number;
  private readonly customSleep: boolean;
  private readonly bucketsByKey = new Map<string, TrackedBucket[]>();
  private readonly globalPenaltiesByRule = new Map<string, number>();
  private readonly scopePenalties = new Map<string, number>();
  private readonly queuesByScope = new Map<string, Promise<void>>();

  constructor(options: TradeRateLimiterOptions = {}) {
    this.clock = options.clock ?? (() => Date.now());
    this.customSleep = options.sleep !== undefined;
    this.sleep =
      options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = options.random ?? (() => Math.random());
    this.baseBackoffMs = options.baseBackoffMs ?? 1000;
    this.maxBackoffMs = options.maxBackoffMs ?? 60_000;
    this.maxWaitMs = options.maxWaitMs ?? this.maxBackoffMs;
    this.maxRetries = options.maxRetries ?? 3;
  }

  private async waitMs(ms: number, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    if (this.customSleep || !signal) {
      await this.sleep(ms);
      signal?.throwIfAborted();
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  async schedule(
    scope: string,
    task: () => Promise<Response>,
    signal?: AbortSignal
  ): Promise<Response> {
    const run = async (): Promise<Response> => {
      for (let attempt = 0; ; attempt += 1) {
        signal?.throwIfAborted();
        const waitMs = this.requiredDelayMs(scope);
        if (waitMs > this.maxWaitMs) {
          throw new TradeRateLimitError(
            `Trade2 rate limit exceeded for "${scope}". Try again in ${formatCooldown(waitMs)}.`,
            scope,
            waitMs
          );
        }
        if (waitMs > 0) {
          await this.waitMs(waitMs, signal);
        }

        signal?.throwIfAborted();
        const response = await task();
        if (isCloudflareChallenge(response.headers)) {
          await response.body?.cancel().catch(() => undefined);
          throw new TradeCloudflareError(response.status, scope);
        }
        this.observeHeaders(scope, response.headers);

        if (response.status !== 429) {
          return response;
        }

        await response.body?.cancel().catch(() => undefined);
        const nowMs = this.clock();
        const retryAfterMs = parseRetryAfterMs(response.headers.get("Retry-After"), nowMs);
        const expDelay = Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** attempt);
        const jitterFactor = 1 + this.random() * 0.25;
        const backoffMs = retryAfterMs !== null ? retryAfterMs : Math.round(expDelay * jitterFactor);
        const observedWait = this.requiredDelayMs(scope);
        const exceedsMaxWait = Math.max(backoffMs, observedWait) > this.maxWaitMs;
        if (attempt >= this.maxRetries || exceedsMaxWait) {
          const effectiveRetryAfter =
            retryAfterMs !== null
              ? Math.max(retryAfterMs, observedWait)
              : observedWait > 0
                ? observedWait
                : null;
          const waitNote =
            effectiveRetryAfter !== null && effectiveRetryAfter > 0
              ? ` Try again in ${formatCooldown(effectiveRetryAfter)}.`
              : "";
          const message = exceedsMaxWait
            ? `Trade2 rate limit exceeded for "${scope}".${waitNote}`
            : `Trade2 rate limit exceeded for "${scope}" after ${attempt + 1} attempts.${waitNote}`;
          throw new TradeRateLimitError(message, scope, effectiveRetryAfter);
        }

        await this.waitMs(backoffMs, signal);
      }
    };

    const prior = this.queuesByScope.get(scope) ?? Promise.resolve();
    const resultPromise = prior.then(run, run);
    const tail = resultPromise.then(
      () => undefined,
      () => undefined
    );
    this.queuesByScope.set(scope, tail);
    void tail.finally(() => {
      if (this.queuesByScope.get(scope) === tail) {
        this.queuesByScope.delete(scope);
      }
    });
    return resultPromise;
  }

  requiredDelayMs(scope: string): number {
    const nowMs = this.clock();
    let maxWaitMs = 0;

    for (const blockedUntilMs of this.globalPenaltiesByRule.values()) {
      if (blockedUntilMs > nowMs) {
        maxWaitMs = Math.max(maxWaitMs, blockedUntilMs - nowMs);
      }
    }

    const scopeBlockedUntilMs = this.scopePenalties.get(scope) ?? 0;
    if (scopeBlockedUntilMs > nowMs) {
      maxWaitMs = Math.max(maxWaitMs, scopeBlockedUntilMs - nowMs);
    }

    for (const ruleName of RULE_NAMES) {
      const buckets = this.bucketsByKey.get(`${scope}:${ruleName}`);
      if (!buckets) continue;
      for (const bucket of buckets) {
        if (bucket.blockedUntilMs > nowMs) {
          maxWaitMs = Math.max(maxWaitMs, bucket.blockedUntilMs - nowMs);
        }
        bucket.hits = bucket.hits.filter((ts) => nowMs - ts < bucket.periodMs);
        if (bucket.hits.length >= bucket.maxHits) {
          const oldest = bucket.hits[0]!;
          const wait = oldest + bucket.periodMs - nowMs;
          if (wait > maxWaitMs) {
            maxWaitMs = wait;
          }
        }
      }
    }

    return maxWaitMs;
  }

  observeHeaders(scope: string, headers: Headers): void {
    const nowMs = this.clock();
    const retryAfterMs = parseRetryAfterMs(headers.get("Retry-After"), nowMs);
    if (retryAfterMs !== null && retryAfterMs > 0) {
      const priorScopePenalty = this.scopePenalties.get(scope) ?? 0;
      this.scopePenalties.set(scope, Math.max(priorScopePenalty, nowMs + retryAfterMs));
    }
    for (const ruleName of RULE_NAMES) {
      const policy = parseRateLimitPolicy(headers.get(`X-Rate-Limit-${ruleName}`));
      const state = parseRateLimitState(headers.get(`X-Rate-Limit-${ruleName}-State`));
      for (const stateEntry of state) {
        if (stateEntry.activePenaltySeconds > 0) {
          const priorPenalty = this.globalPenaltiesByRule.get(ruleName) ?? 0;
          this.globalPenaltiesByRule.set(
            ruleName,
            Math.max(priorPenalty, nowMs + stateEntry.activePenaltySeconds * 1000)
          );
        }
      }

      const key = `${scope}:${ruleName}`;
      const existing = this.bucketsByKey.get(key) ?? [];
      if (policy.length === 0) {
        for (const bucket of existing) {
          bucket.hits = bucket.hits.filter((ts) => nowMs - ts < bucket.periodMs);
          bucket.hits.push(nowMs);
          if (bucket.hits.length >= bucket.maxHits) {
            bucket.blockedUntilMs = Math.max(
              bucket.blockedUntilMs,
              bucket.hits[0]! + bucket.periodMs
            );
          }
        }
        continue;
      }

      const nextBuckets: TrackedBucket[] = policy.map((rule, idx) => {
        const periodMs = rule.periodSeconds * 1000;
        const stateEntry = state[idx];
        const prior = existing[idx];
        const samePeriod = prior !== undefined && prior.periodMs === periodMs;
        const priorHits = samePeriod
          ? prior.hits.filter((ts) => nowMs - ts < periodMs)
          : [];

        let blockedUntilMs = samePeriod ? prior.blockedUntilMs : 0;

        const hits = [...priorHits];
        if (stateEntry && stateEntry.currentHits >= rule.maxHits) {
          const missing = Math.max(0, stateEntry.currentHits - hits.length);
          for (let i = 0; i < missing; i += 1) {
            hits.push(nowMs);
          }
          blockedUntilMs = Math.max(blockedUntilMs, nowMs + periodMs);
        } else if (stateEntry && stateEntry.currentHits > hits.length) {
          const missing = stateEntry.currentHits - hits.length;
          for (let i = 0; i < missing; i += 1) {
            hits.push(nowMs);
          }
        } else if (!stateEntry) {
          hits.push(nowMs);
        }

        return {
          maxHits: rule.maxHits,
          periodMs,
          blockedUntilMs,
          hits
        };
      });

      this.bucketsByKey.set(key, nextBuckets);
    }
  }
}
