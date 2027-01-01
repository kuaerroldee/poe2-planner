import { describe, expect, it, vi } from "vitest";
import {
  TradeCloudflareError,
  TradeRateLimitError,
  TradeRateLimiter,
  isCloudflareChallenge,
  parseRateLimitPolicy,
  parseRateLimitState
} from "../../src/core/trade/rate-limiter";

function makeFakeClock(initialMs = 1_000_000) {
  let nowMs = initialMs;
  const sleeps: number[] = [];
  return {
    get nowMs() {
      return nowMs;
    },
    sleeps,
    clock: () => nowMs,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      nowMs += ms;
    }
  };
}

function headers(record: Record<string, string>): Headers {
  return new Headers(record);
}

describe("parseRateLimitPolicy and parseRateLimitState", () => {
  it("parses multi-bucket Trade2 rate-limit policy and state headers", () => {
    expect(parseRateLimitPolicy("12:4:60,16:12:120")).toEqual([
      { maxHits: 12, periodSeconds: 4, penaltySeconds: 60 },
      { maxHits: 16, periodSeconds: 12, penaltySeconds: 120 }
    ]);
    expect(parseRateLimitState("4:4:0,16:12:45")).toEqual([
      { currentHits: 4, periodSeconds: 4, activePenaltySeconds: 0 },
      { currentHits: 16, periodSeconds: 12, activePenaltySeconds: 45 }
    ]);
    expect(parseRateLimitPolicy(null)).toEqual([]);
    expect(parseRateLimitState("malformed,1:2")).toEqual([]);
  });
});

describe("TradeRateLimiter", () => {
  it("sleeps proactively when X-Rate-Limit-Ip or X-Rate-Limit-Account hits its bucket ceiling", async () => {
    const fake = makeFakeClock();
    const limiter = new TradeRateLimiter({
      clock: fake.clock,
      sleep: fake.sleep,
      random: () => 0
    });

    const callOrder: number[] = [];
    await limiter.schedule("search", async () => {
      callOrder.push(1);
      return new Response("{}", {
        status: 200,
        headers: headers({
          "X-Rate-Limit-Rules": "Ip,Account",
          "X-Rate-Limit-Ip": "2:4:60",
          "X-Rate-Limit-Ip-State": "2:4:0",
          "X-Rate-Limit-Account": "5:10:60",
          "X-Rate-Limit-Account-State": "1:10:0"
        })
      });
    });

    await limiter.schedule("search", async () => {
      callOrder.push(2);
      return new Response("{}", { status: 200 });
    });

    expect(callOrder).toEqual([1, 2]);
    expect(fake.sleeps).toEqual([4000]);
  });

  it("shares Ip and Account rate-limit buckets globally across search, fetch, and catalog scopes", async () => {
    const fake = makeFakeClock();
    const limiter = new TradeRateLimiter({
      clock: fake.clock,
      sleep: fake.sleep,
      random: () => 0
    });

    await limiter.schedule("search", async () => {
      return new Response("{}", {
        status: 200,
        headers: headers({
          "X-Rate-Limit-Ip": "2:4:60",
          "X-Rate-Limit-Ip-State": "2:4:0",
          "X-Rate-Limit-Account": "5:10:60",
          "X-Rate-Limit-Account-State": "5:10:9"
        })
      });
    });

    await limiter.schedule("fetch", async () => new Response("{}", { status: 200 }));
    await limiter.schedule("catalog", async () => new Response("{}", { status: 200 }));

    expect(fake.sleeps[0]).toBe(9_000);
    expect(fake.nowMs).toBe(1_009_000);
  });

  it("isolates per-endpoint hit-window policies so differing scopes neither overwrite hit tracking nor block unrelated endpoints without a penalty", async () => {
    const fake = makeFakeClock();
    const limiter = new TradeRateLimiter({
      clock: fake.clock,
      sleep: fake.sleep,
      random: () => 0
    });

    await limiter.schedule("search", async () => {
      return new Response("{}", {
        status: 200,
        headers: headers({
          "X-Rate-Limit-Ip": "5:10:60",
          "X-Rate-Limit-Ip-State": "4:10:0"
        })
      });
    });

    await limiter.schedule("fetch", async () => {
      return new Response("{}", {
        status: 200,
        headers: headers({
          "X-Rate-Limit-Ip": "12:4:10",
          "X-Rate-Limit-Ip-State": "12:4:0"
        })
      });
    });

    await limiter.schedule("search", async () => new Response("{}", { status: 200 }));
    expect(fake.sleeps).toEqual([]);

    await limiter.schedule("search", async () => new Response("{}", { status: 200 }));
    expect(fake.sleeps).toEqual([10_000]);
  });

  it("resets prior blockedUntilMs when an endpoint periodMs changes and avoids prefix scope collisions", async () => {
    let nowMs = 1_000_000;
    const sleeps: number[] = [];
    const limiter = new TradeRateLimiter({
      clock: () => nowMs,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        nowMs += ms;
      },
      random: () => 0
    });

    await limiter.schedule("search2", async () => {
      return new Response("{}", {
        status: 200,
        headers: headers({
          "X-Rate-Limit-Ip": "1:30:60",
          "X-Rate-Limit-Ip-State": "1:30:0"
        })
      });
    });

    await limiter.schedule("search", async () => {
      return new Response("{}", {
        status: 200,
        headers: headers({
          "X-Rate-Limit-Ip": "1:10:60",
          "X-Rate-Limit-Ip-State": "1:10:0"
        })
      });
    });
    expect(sleeps).toEqual([]);

    await limiter.schedule("search", async () => {
      nowMs = 1_005_000;
      return new Response("{}", {
        status: 200,
        headers: headers({
          "X-Rate-Limit-Ip": "5:4:60",
          "X-Rate-Limit-Ip-State": "1:4:0"
        })
      });
    });
    expect(sleeps).toEqual([10_000]);

    await limiter.schedule("search", async () => new Response("{}", { status: 200 }));
    expect(sleeps).toEqual([10_000]);
  });

  it("honors active server penalty seconds in -State headers across concurrent calls", async () => {
    const fake = makeFakeClock();
    const limiter = new TradeRateLimiter({
      clock: fake.clock,
      sleep: fake.sleep,
      random: () => 0
    });

    await limiter.schedule("fetch", async () => {
      return new Response("{}", {
        status: 200,
        headers: headers({
          "X-Rate-Limit-Account": "6:4:60",
          "X-Rate-Limit-Account-State": "6:4:12"
        })
      });
    });

    const timestamps: number[] = [];
    await Promise.all([
      limiter.schedule("fetch", async () => {
        timestamps.push(fake.clock());
        return new Response("{}", { status: 200 });
      }),
      limiter.schedule("fetch", async () => {
        timestamps.push(fake.clock());
        return new Response("{}", { status: 200 });
      })
    ]);

    expect(fake.sleeps[0]).toBe(12_000);
    expect(timestamps[0]).toBe(1_012_000);
    expect(timestamps[1]).toBe(1_012_000);
  });

  it("backs off on HTTP 429 honoring Retry-After and jittered exponential backoff, then succeeds", async () => {
    const fake = makeFakeClock();
    const limiter = new TradeRateLimiter({
      clock: fake.clock,
      sleep: fake.sleep,
      random: () => 0.5,
      baseBackoffMs: 1000,
      maxRetries: 2
    });

    let attempts = 0;
    const response = await limiter.schedule("search", async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response("Too Many Requests", {
          status: 429,
          headers: headers({ "Retry-After": "3" })
        });
      }
      if (attempts === 2) {
        return new Response("Too Many Requests", { status: 429 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    expect(attempts).toBe(3);
    expect(response.status).toBe(200);
    // Attempt 1 honors Retry-After 3s (3000ms); attempt 2 uses 2000ms * (1 + 0.5 * 0.25) = 2250ms.
    expect(fake.sleeps).toEqual([3000, 2250]);
  });

  it("throws TradeRateLimitError when HTTP 429 exhausts maxRetries", async () => {
    const fake = makeFakeClock();
    const limiter = new TradeRateLimiter({
      clock: fake.clock,
      sleep: fake.sleep,
      random: () => 0,
      baseBackoffMs: 500,
      maxRetries: 1
    });

    let attempts = 0;
    await expect(
      limiter.schedule("search", async () => {
        attempts += 1;
        return new Response("Rate limited", {
          status: 429,
          headers: headers({ "Retry-After": "2" })
        });
      })
    ).rejects.toBeInstanceOf(TradeRateLimitError);
    expect(attempts).toBe(2);
    expect(fake.sleeps).toEqual([2000]);
  });

  it("fails fast on long Retry-After cooldowns, cancels the body, and enforces cached cooldown on follow-up calls", async () => {
    const fake = makeFakeClock();
    const limiter = new TradeRateLimiter({
      clock: fake.clock,
      sleep: fake.sleep,
      maxWaitMs: 15_000,
      maxRetries: 3
    });

    const cancel = vi.fn(async () => undefined);
    const response = new Response("Rate limited", {
      status: 429,
      headers: headers({ "Retry-After": "600" })
    });
    vi.spyOn(response.body!, "cancel").mockImplementation(cancel);

    const firstError = await limiter
      .schedule("fetch", async () => response)
      .catch((error: unknown) => error);
    expect(firstError).toBeInstanceOf(TradeRateLimitError);
    expect((firstError as TradeRateLimitError).retryAfterMs).toBe(600_000);
    expect((firstError as TradeRateLimitError).message).toMatch(/10m/);
    expect(cancel).toHaveBeenCalledOnce();
    expect(fake.sleeps).toEqual([]);

    await fake.sleep(10_000);
    const followUp = vi.fn(async () => new Response("{}", { status: 200 }));
    const secondError = await limiter
      .schedule("fetch", followUp)
      .catch((error: unknown) => error);
    expect(secondError).toBeInstanceOf(TradeRateLimitError);
    expect((secondError as TradeRateLimitError).retryAfterMs).toBe(590_000);
    expect((secondError as TradeRateLimitError).message).toMatch(/9m 50s/);
    expect(followUp).not.toHaveBeenCalled();
  });

  it("fails fast and reports the server -State penalty when it exceeds a shorter 429 Retry-After", async () => {
    const fake = makeFakeClock();
    const failFastLimiter = new TradeRateLimiter({
      clock: fake.clock,
      sleep: fake.sleep,
      maxWaitMs: 15_000,
      maxRetries: 3
    });

    const failFastError = await failFastLimiter
      .schedule(
        "fetch",
        async () =>
          new Response("Rate limited", {
            status: 429,
            headers: headers({
              "Retry-After": "5",
              "X-Rate-Limit-Ip-State": "12:4:600"
            })
          })
      )
      .catch((error: unknown) => error);
    expect(failFastError).toBeInstanceOf(TradeRateLimitError);
    expect((failFastError as TradeRateLimitError).retryAfterMs).toBe(600_000);
    expect((failFastError as TradeRateLimitError).message).toMatch(/10m/);
    expect(fake.sleeps).toEqual([]);

    const exhaustedLimiter = new TradeRateLimiter({
      clock: fake.clock,
      sleep: fake.sleep,
      maxWaitMs: 1_000_000,
      maxRetries: 0
    });
    const exhaustedError = await exhaustedLimiter
      .schedule(
        "fetch",
        async () =>
          new Response("Rate limited", {
            status: 429,
            headers: headers({
              "Retry-After": "5",
              "X-Rate-Limit-Ip-State": "12:4:600"
            })
          })
      )
      .catch((error: unknown) => error);
    expect(exhaustedError).toBeInstanceOf(TradeRateLimitError);
    expect((exhaustedError as TradeRateLimitError).retryAfterMs).toBe(600_000);
    expect((exhaustedError as TradeRateLimitError).message).toMatch(/10m/);
  });

  it("uses per-scope queues so sleeping on fetch does not block settings while global penalties still apply", async () => {
    let nowMs = 1_000_000;
    let releaseFetchSleep!: () => void;
    let fetchSleeping!: () => void;
    const fetchStartedSleep = new Promise<void>((resolve) => { fetchSleeping = resolve; });
    let firstSleep = true;
    const sleep = (ms: number) => {
      if (firstSleep && ms === 5_000) {
        firstSleep = false;
        fetchSleeping();
        return new Promise<void>((resolve) => {
          releaseFetchSleep = () => {
            nowMs += ms;
            resolve();
          };
        });
      }
      nowMs += ms;
      return Promise.resolve();
    };
    const limiter = new TradeRateLimiter({
      clock: () => nowMs,
      sleep,
      maxWaitMs: 15_000,
      maxRetries: 1
    });

    const fetchPromise = limiter.schedule("fetch", async () =>
      new Response("Rate limited", { status: 429, headers: headers({ "Retry-After": "5" }) })
    ).catch((err: unknown) => err);

    await fetchStartedSleep;
    const settingsRes = await limiter.schedule("settings", async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    expect(settingsRes.status).toBe(200);
    releaseFetchSleep();
    expect(await fetchPromise).toBeInstanceOf(TradeRateLimitError);
  });

  it("aborts cleanly while waiting in backoff without invoking the task again", async () => {
    vi.useFakeTimers();
    try {
      const limiter = new TradeRateLimiter({ maxWaitMs: 15_000, maxRetries: 2 });
      const controller = new AbortController();
      const task = vi.fn(async () =>
        new Response("Rate limited", { status: 429, headers: headers({ "Retry-After": "10" }) })
      );
      const pending = limiter.schedule("search", task, controller.signal);
      await vi.waitFor(() => expect(task).toHaveBeenCalledTimes(1));
      controller.abort(new DOMException("Aborted", "AbortError"));
      await expect(pending).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(task).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails fast on cf-mitigated: challenge without retrying or recording a rate-limit penalty", async () => {
    const fake = makeFakeClock();
    const limiter = new TradeRateLimiter({
      clock: fake.clock,
      sleep: fake.sleep,
      maxWaitMs: 60_000,
      maxRetries: 3
    });
    const cancel = vi.fn(async () => undefined);
    const task = vi.fn(async () => {
      const res = new Response("Just a moment...", {
        status: 429,
        headers: headers({
          "cf-mitigated": "challenge",
          "Retry-After": "120"
        })
      });
      Object.defineProperty(res, "body", { value: { cancel } });
      return res;
    });

    expect(isCloudflareChallenge(headers({ "cf-mitigated": "challenge" }))).toBe(true);
    expect(isCloudflareChallenge(headers({ server: "cloudflare" }))).toBe(false);

    const err = await limiter.schedule("search", task).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TradeCloudflareError);
    expect((err as TradeCloudflareError).status).toBe(429);
    expect((err as TradeCloudflareError).scope).toBe("search");
    expect(task).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledOnce();
    expect(fake.sleeps).toEqual([]);
    expect(limiter.requiredDelayMs("search")).toBe(0);
  });
});
