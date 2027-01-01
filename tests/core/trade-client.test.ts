import { describe, expect, it, vi } from "vitest";
import {
  Trade2Client,
  TradeAuthError,
  normalizePriceToExalted
} from "../../src/core/trade/client";
import { TradeCloudflareError, TradeRateLimiter } from "../../src/core/trade/rate-limiter";
import type { EconomyRatesSnapshot } from "../../src/core/trade/types";

const SAMPLE_RATES: EconomyRatesSnapshot = {
  league: "Dawn of the Hunt",
  fetchedAt: "2026-12-30T12:00:00.000Z",
  exaltedPerDivine: 85,
  ratesInExalted: {
    exalted: 1,
    ex: 1,
    divine: 85,
    div: 85,
    chaos: 3.5
  },
  itemPricesInExalted: {
    "Greater Jeweller's Orb": 38,
    "Diluted Liquid Ire": 11,
    "Concentrated Liquid Suffering": 9,
    "Liquid Paranoia": 8,
    "Desert Rune": 2
  }
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

describe("normalizePriceToExalted", () => {
  it("converts Exalted, Chaos, and Divine prices accurately and returns null on unknown, non-positive, or missing rates", () => {
    expect(normalizePriceToExalted(28, "exalted", SAMPLE_RATES)).toBe(28);
    expect(normalizePriceToExalted(10, "chaos", SAMPLE_RATES)).toBe(35);
    expect(normalizePriceToExalted(2, "divine", SAMPLE_RATES)).toBe(170);
    expect(normalizePriceToExalted(0, "exalted", SAMPLE_RATES)).toBeNull();
    expect(normalizePriceToExalted(-1, "exalted", SAMPLE_RATES)).toBeNull();
    expect(normalizePriceToExalted(null, "exalted", SAMPLE_RATES)).toBeNull();
    expect(normalizePriceToExalted(1, "mirror", SAMPLE_RATES)).toBeNull();
    expect(normalizePriceToExalted(5, "exalted", null)).toBeNull();
    expect(normalizePriceToExalted(Number.NaN, "exalted", SAMPLE_RATES)).toBeNull();
  });
});

describe("Trade2Client", () => {
  it("syncs Trade2 leagues, stats, and item bases through the shared rate limiter", async () => {
    const seenUrls: string[] = [];
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      seenUrls.push(url);
      if (url.endsWith("/api/trade2/data/leagues")) {
        return jsonResponse({
          result: [
            { id: "Dawn of the Hunt", realm: "poe2", text: "Dawn of the Hunt" },
            { id: "Standard", realm: "poe2", text: "Standard" },
            { id: "Settlers", realm: "pc", text: "Settlers" }
          ]
        });
      }
      if (url.endsWith("/api/trade2/data/stats")) {
        return jsonResponse({
          result: [
            {
              id: "explicit",
              label: "Explicit",
              entries: [
                { id: "explicit.stat_3372524247", text: "+#% to Fire Resistance", type: "explicit" },
                { id: "explicit.stat_4080418644", text: "+# to Strength", type: "explicit" }
              ]
            }
          ]
        });
      }
      if (url.endsWith("/api/trade2/data/items")) {
        return jsonResponse({
          result: [
            {
              id: "accessory",
              label: "Accessories",
              entries: [
                { type: "Ruby Ring", text: "Ruby Ring" },
                { type: "Solar Amulet", text: "Solar Amulet" }
              ]
            }
          ]
        });
      }
      return jsonResponse({}, 404);
    });

    const client = new Trade2Client({
      fetchFn,
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined }),
      clock: () => new Date("2026-12-30T12:00:00.000Z")
    });

    const catalog = await client.syncCatalog();
    expect(seenUrls).toHaveLength(3);
    expect(catalog.fetchedAt).toBe("2026-12-30T12:00:00.000Z");
    expect(catalog.leagues).toEqual(["Dawn of the Hunt", "Standard"]);
    expect(catalog.stats).toHaveLength(2);
    expect(catalog.itemBases).toEqual(["Ruby Ring", "Solar Amulet"]);
  });

  it("converts poe.ninja core.primary='divine' responses into Exalted Orbs, isolates ratesInExalted to Currency, and omits values without an Exalted factor", async () => {
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("type=Currency")) {
        return jsonResponse({
          core: {
            primary: "divine",
            rates: { divine: 1, exalted: 85, chaos: 24 }
          },
          lines: [
            { id: "divine", primaryValue: 1 },
            { id: "exalted", primaryValue: 1 / 85 },
            { id: "chaos", primaryValue: 1 / 24 },
            { id: "greater-jewellers-orb", primaryValue: 38 / 85 }
          ],
          items: [
            { id: "divine", name: "Divine Orb", detailsId: "divine-orb" },
            { id: "exalted", name: "Exalted Orb", detailsId: "exalted-orb" },
            { id: "chaos", name: "Chaos Orb", detailsId: "chaos-orb" },
            { id: "greater-jewellers-orb", name: "Greater Jeweller's Orb", detailsId: "greater-jewellers-orb" }
          ]
        });
      }
      if (url.includes("type=Delirium")) {
        return jsonResponse({
          core: {
            primary: "divine",
            rates: { divine: 1, exalted: 85, chaos: 24 }
          },
          lines: [
            { id: "diluted-liquid-ire", primaryValue: 11 / 85 },
            { id: "concentrated-liquid-suffering", primaryValue: 9 / 85 },
            { id: "liquid-paranoia", primaryValue: 8 / 85 }
          ],
          items: [
            { id: "diluted-liquid-ire", name: "Diluted Liquid Ire" },
            { id: "concentrated-liquid-suffering", name: "Concentrated Liquid Suffering" },
            { id: "liquid-paranoia", name: "Liquid Paranoia" }
          ]
        });
      }
      if (url.includes("type=Runes")) {
        return jsonResponse({
          core: {
            primary: "chaos",
            rates: { chaos: 1 }
          },
          lines: [{ id: "desert-rune", primaryValue: 0.5 }],
          items: [{ id: "desert-rune", name: "Desert Rune" }]
        });
      }
      return jsonResponse({}, 404);
    });

    const client = new Trade2Client({
      fetchFn,
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined }),
      clock: () => new Date("2026-12-30T12:00:00.000Z")
    });

    const rates = await client.syncEconomyRates("Dawn of the Hunt");
    expect(rates.league).toBe("Dawn of the Hunt");
    expect(rates.exaltedPerDivine).toBe(85);
    expect(rates.ratesInExalted.exalted).toBe(1);
    expect(rates.ratesInExalted.divine).toBe(85);
    expect(rates.ratesInExalted.div).toBe(85);
    expect(rates.ratesInExalted.chaos).toBe(3.54);
    expect(rates.itemPricesInExalted["Greater Jeweller's Orb"]).toBe(38);
    expect(rates.itemPricesInExalted["Diluted Liquid Ire"]).toBe(11);
    expect(rates.itemPricesInExalted["Concentrated Liquid Suffering"]).toBe(9);
    expect(rates.itemPricesInExalted["Liquid Paranoia"]).toBe(8);
    expect(rates.itemPricesInExalted["Desert Rune"]).toBeUndefined();
  });

  it("inverts core.rates when poe.ninja uses core.primary='exalted'", async () => {
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("type=Currency")) {
        return jsonResponse({
          core: {
            primary: "exalted",
            rates: { exalted: 1, chaos: 1 / 3.5, divine: 1 / 85 }
          },
          lines: [{ id: "exalted", primaryValue: 1 }],
          items: [{ id: "exalted", name: "Exalted Orb" }]
        });
      }
      return jsonResponse({}, 404);
    });

    const client = new Trade2Client({
      fetchFn,
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined }),
      clock: () => new Date("2026-12-30T12:00:00.000Z")
    });

    const rates = await client.syncEconomyRates("Dawn of the Hunt");
    expect(rates.exaltedPerDivine).toBe(85);
    expect(rates.ratesInExalted.divine).toBe(85);
    expect(rates.ratesInExalted.chaos).toBe(3.5);
  });

  it("throws instead of returning an empty snapshot when the Currency feed lacks an Exalted factor or is malformed", async () => {
    const missingExaltedClient = new Trade2Client({
      fetchFn: vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("type=Currency")) {
          return jsonResponse({
            core: { primary: "divine", rates: { divine: 1, chaos: 24 } },
            lines: [{ id: "divine", primaryValue: 1 }],
            items: [{ id: "divine", name: "Divine Orb" }]
          });
        }
        return jsonResponse({}, 404);
      }),
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined }),
      clock: () => new Date("2026-12-30T12:00:00.000Z")
    });
    await expect(missingExaltedClient.syncEconomyRates("Dawn of the Hunt")).rejects.toThrow(
      /no currency feed/i
    );

    const malformedClient = new Trade2Client({
      fetchFn: vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("type=Currency")) {
          return jsonResponse(null);
        }
        return jsonResponse({}, 404);
      }),
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined }),
      clock: () => new Date("2026-12-30T12:00:00.000Z")
    });
    await expect(malformedClient.syncEconomyRates("Dawn of the Hunt")).rejects.toThrow(
      /no currency feed/i
    );
  });

  it("keeps economy refreshes isolated from an active Trade2 penalty window", async () => {
    const tradeSleeps: number[] = [];
    const economySleeps: number[] = [];
    const tradeLimiter = new TradeRateLimiter({
      clock: () => 1_000,
      sleep: async (ms) => {
        tradeSleeps.push(ms);
      }
    });
    const economyLimiter = new TradeRateLimiter({
      clock: () => 1_000,
      sleep: async (ms) => {
        economySleeps.push(ms);
      }
    });

    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/api/trade2/data/")) {
        return new Response(JSON.stringify({ result: [] }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-Rate-Limit-Ip": "1:60:60",
            "X-Rate-Limit-Ip-State": "1:60:30"
          }
        });
      }
      if (url.includes("type=Currency")) {
        return jsonResponse({
          core: { primary: "divine", rates: { divine: 1, exalted: 80 } },
          lines: [],
          items: []
        });
      }
      return jsonResponse({}, 404);
    });

    const client = new Trade2Client({
      fetchFn,
      rateLimiter: tradeLimiter,
      economyRateLimiter: economyLimiter,
      clock: () => new Date("2026-12-30T12:00:00.000Z")
    });

    await client.syncCatalog();
    const rates = await client.syncEconomyRates("Dawn of the Hunt");
    expect(tradeSleeps.length).toBeGreaterThan(0);
    expect(economySleeps).toEqual([]);
    expect(rates.exaltedPerDivine).toBe(80);
  });

  it("keeps missing, invalid, or zero listing price amounts as null instead of fabricating 0 ex", async () => {
    const badPrices: Array<Record<string, unknown>> = [
      {},
      { price: { currency: "exalted" } },
      { price: { amount: null, currency: "exalted" } },
      { price: { amount: "5", currency: "exalted" } },
      { price: { amount: 0, currency: "exalted" } }
    ];
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/api/trade2/search/poe2/")) {
        return jsonResponse({ id: "s1", result: badPrices.map((_, i) => `b-${i}`) });
      }
      return jsonResponse({
        result: badPrices.map((listingExtra, i) => ({
          id: `b-${i}`,
          listing: { method: "instant", account: { name: "seller" }, ...listingExtra },
          item: { name: `Item ${i}`, typeLine: "Ruby Ring", ilvl: 80, explicitMods: [] }
        }))
      });
    });

    const client = new Trade2Client({
      fetchFn,
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined }),
      clock: () => new Date("2026-12-30T12:00:00.000Z")
    });

    const raw = await client.searchSlot("Dawn of the Hunt", { query: {} }, SAMPLE_RATES);
    for (const offer of raw.offers) {
      expect(offer.priceAmount).toBeNull();
      expect(offer.normalizedPriceEx).toBeNull();
    }
  });

  it("searches Trade2, batches fetch IDs at max 10 per request, validates icon URLs to web.poecdn.com, and marks Instant Buyout vs In-Person", async () => {
    const fetchUrls: string[] = [];
    const twelveIds = Array.from({ length: 12 }, (_, i) => `id-${i + 1}`);
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      fetchUrls.push(url);
      if (url.includes("/api/trade2/search/poe2/")) {
        return jsonResponse({ id: "search-abc", result: twelveIds });
      }
      if (url.includes("/api/trade2/fetch/")) {
        const idsPart = url.split("/api/trade2/fetch/")[1]!.split("?")[0]!;
        const ids = idsPart.split(",");
        expect(ids.length).toBeLessThanOrEqual(10);
        return jsonResponse({
          result: ids.map((id, idx) => ({
            id,
            listing: {
              ...(id === "id-3"
                ? { fee: 1200 }
                : id === "id-4"
                  ? { status: "securable" }
                  : { method: id === "id-2" ? "whisper" : "instant" }),
              whisper: id === "id-2" ? "@Seller Hi, I want to buy Gloom Twirl" : "",
              price: {
                amount: id === "id-2" ? 2 : 28 + idx,
                currency: id === "id-2" ? "divine" : "exalted"
              },
              account: { name: `seller-${id}` }
            },
            item: {
              name: id === "id-2" ? "Gloom Twirl" : "Viper Band",
              typeLine: "Ruby Ring",
              ilvl: 81,
              corrupted: false,
              icon:
                id === "id-1"
                  ? "https://web.poecdn.com/gen/image/ruby-ring.png"
                  : id === "id-2"
                    ? "https://evil.example/tracker.png"
                    : "javascript:alert(1)",
              sockets: [{ group: 0, type: "rune" }],
              socketedItems: [],
              explicitMods: ["+24% to Fire Resistance", "+16 to Strength", "+62 to maximum Life"]
            }
          }))
        });
      }
      return jsonResponse({}, 404);
    });

    const client = new Trade2Client({
      fetchFn,
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined }),
      clock: () => new Date("2026-12-30T12:00:00.000Z")
    });

    const raw = await client.searchSlot("Dawn of the Hunt", { query: {} }, SAMPLE_RATES);
    expect(fetchUrls.filter((u) => u.includes("/api/trade2/fetch/"))).toHaveLength(2);
    expect(raw.searchId).toBe("search-abc");
    expect(raw.tradeUrl).toBe("https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/search-abc");
    expect(raw.offers).toHaveLength(12);

    const first = raw.offers[0]!;
    expect(first.inPerson).toBe(false);
    expect(first.normalizedPriceEx).toBe(28);
    expect(first.iconUrl).toBe("https://web.poecdn.com/gen/image/ruby-ring.png");
    expect(first.openSockets).toBe(1);
    expect(first.mods.fire).toBe(24);
    expect(first.mods.str).toBe(16);
    expect(first.mods.life).toBe(62);

    const second = raw.offers[1]!;
    expect(second.inPerson).toBe(true);
    expect(second.normalizedPriceEx).toBe(170);
    expect(second.iconUrl).toBeNull();
    expect(second.whisper).toBe("@Seller Hi, I want to buy Gloom Twirl");

    const third = raw.offers[2]!;
    expect(third.inPerson).toBe(false);
    expect(third.iconUrl).toBeNull();

    const fourth = raw.offers[3]!;
    expect(fourth.inPerson).toBe(false);
  });
});

it("loads current PoE 2 leagues even when the rest of the Trade2 catalog is unavailable", async () => {
  const fetchFn = vi.fn<typeof fetch>(async (input) =>
    String(input).endsWith("/api/trade2/data/leagues")
      ? jsonResponse({ result: [{ id: "Current Trade League", realm: "poe2" }, { id: "PoE 1", realm: "pc" }] })
      : jsonResponse({}, 503)
  );
  const client = new Trade2Client({ fetchFn });
  const catalog = client.syncCatalog();
  await expect(client.syncLeagues()).resolves.toEqual(["Current Trade League"]);
  await expect(catalog).rejects.toThrow("Failed to fetch Trade2 stats");
  expect(fetchFn.mock.calls.filter(([input]) => String(input).endsWith("/api/trade2/data/leagues"))).toHaveLength(1);
});

describe("Trade2Client session auth, timeouts, and error surfacing", () => {
  it("sends POESESSID only on search and fetch requests with redirect:error, and never on catalog or poe.ninja", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchFn = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith("/api/trade2/data/leagues")) return jsonResponse({ result: [] });
      if (url.endsWith("/api/trade2/data/stats")) return jsonResponse({ result: [] });
      if (url.endsWith("/api/trade2/data/items")) return jsonResponse({ result: [] });
      if (url.includes("poe.ninja")) {
        return jsonResponse({ core: { primary: "divine", rates: { divine: 1, exalted: 80 } }, lines: [], items: [] });
      }
      if (url.includes("/api/trade2/search/poe2/")) return jsonResponse({ id: "s1", result: ["id-1"] });
      return jsonResponse({ result: [] });
    });

    const client = new Trade2Client({
      fetchFn,
      getSession: () => "valid_session-123",
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined }),
      economyRateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
    });

    await client.syncCatalog();
    await client.syncEconomyRates("Standard");
    await client.searchSlot("Standard", { query: {} }, SAMPLE_RATES);
    await client.createLiveSearch("Standard", { query: {} }, new AbortController().signal);

    for (const call of calls) {
      const headers = new Headers(call.init?.headers);
      if (call.url.includes("/api/trade2/search/poe2/") || call.url.includes("/api/trade2/fetch/")) {
        expect(headers.get("Cookie")).toBe("POESESSID=valid_session-123");
        expect(call.init?.redirect).toBe("error");
      } else {
        expect(headers.get("Cookie")).toBeNull();
      }
    }
  });

  it("ignores malformed POESESSID values from getSession", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => jsonResponse({ id: "s1", result: [] }));
    const client = new Trade2Client({
      fetchFn,
      getSession: () => "bad; cookie=value",
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
    });
    await client.createLiveSearch("Standard", { query: {} }, new AbortController().signal);
    const headers = new Headers(fetchFn.mock.calls[0]?.[1]?.headers);
    expect(headers.get("Cookie")).toBeNull();
  });

  it.each([401, 403])("throws TradeAuthError on HTTP %i when POESESSID was sent without leaking it", async (status) => {
    const secret = "super_secret_session_99";
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(`Rejected ${secret}`, { status }));
    const client = new Trade2Client({
      fetchFn,
      getSession: () => secret,
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
    });

    const err = await client.createLiveSearch("Standard", { query: {} }, new AbortController().signal)
      .catch((error: unknown) => error);
    expect(err).toBeInstanceOf(TradeAuthError);
    expect((err as TradeAuthError).status).toBe(status);
    expect((err as TradeAuthError).message).toMatch(/Setup Wizard/i);
    expect((err as TradeAuthError).message).not.toContain(secret);
  });

  it("unwraps TypeError fetch failed cause codes cleanly without leaking POESESSID", async () => {
    const secret = "secret_token_42";
    const cause = Object.assign(new Error(`connect ECONNRESET POESESSID=${secret}`), { code: "ECONNRESET" });
    const fetchFn = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed", { cause });
    });
    const client = new Trade2Client({
      fetchFn,
      getSession: () => secret,
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
    });

    const err = await client.searchSlot("Standard", { query: {} }, SAMPLE_RATES)
      .catch((error: unknown) => error);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("ECONNRESET");
    expect((err as Error).message).not.toContain(secret);
  });

  it("times out a hanging fetchFn and leaves no lingering timers", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn<typeof fetch>((_input, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason ?? new Error("aborted")));
      }));
      const client = new Trade2Client({
        fetchFn,
        requestTimeoutMs: 500,
        rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
      });
      const pending = client.searchSlot("Standard", { query: {} }, SAMPLE_RATES);
      const assertion = expect(pending).rejects.toThrow(/timed out/i);
      await vi.advanceTimersByTimeAsync(500);
      await assertion;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the request timeout active through response body reading and cleans up timers", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn<typeof fetch>(async (_input, init) => {
        const body = new ReadableStream({
          start(controller) {
            init?.signal?.addEventListener("abort", () => {
              controller.error(init.signal?.reason ?? new Error("aborted"));
            });
          }
        });
        return new Response(body, {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      });
      const client = new Trade2Client({
        fetchFn,
        requestTimeoutMs: 500,
        rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
      });

      const leaguesPending = client.syncLeagues();
      const leaguesAssertion = expect(leaguesPending).rejects.toThrow(/timed out/i);
      await vi.advanceTimersByTimeAsync(500);
      await leaguesAssertion;
      expect(vi.getTimerCount()).toBe(0);

      const searchPending = client.searchSlot("Standard", { query: {} }, SAMPLE_RATES);
      const searchAssertion = expect(searchPending).rejects.toThrow(/timed out/i);
      await vi.advanceTimersByTimeAsync(500);
      await searchAssertion;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("includes Trade2 JSON error.message in non-OK search errors", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ error: { code: 2, message: "Invalid query" } }, 400)
    );
    const client = new Trade2Client({
      fetchFn,
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
    });
    await expect(client.searchSlot("Standard", { query: {} }, SAMPLE_RATES))
      .rejects.toThrow(/HTTP 400.*Invalid query/);
  });

  it("uses sessionFetchFn with credentials include and no manual Cookie when browser session is active", async () => {
    const nodeFetch = vi.fn<typeof fetch>();
    const browserFetch = vi.fn<typeof fetch>(async (url) => {
      if (String(url).includes("/search/")) {
        return jsonResponse({ id: "s1", result: ["a1"] });
      }
      return jsonResponse({ result: [] });
    });
    const client = new Trade2Client({
      fetchFn: nodeFetch,
      sessionFetchFn: browserFetch,
      hasBrowserSession: () => true,
      getSession: () => "ignored-cookie-value",
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
    });

    const result = await client.searchSlot("Standard", { query: {} }, SAMPLE_RATES);
    expect(result.searchId).toBe("s1");
    expect(nodeFetch).not.toHaveBeenCalled();
    expect(browserFetch).toHaveBeenCalledTimes(2);
    const searchInit = browserFetch.mock.calls[0]?.[1];
    expect(searchInit?.credentials).toBe("include");
    expect(searchInit?.redirect).toBe("error");
    const searchHeaders = searchInit?.headers as Record<string, string>;
    expect(searchHeaders.Cookie).toBeUndefined();
    expect(searchHeaders["User-Agent"]).toBeUndefined();

    const authFailFetch = vi.fn<typeof fetch>(async () => jsonResponse({}, 403));
    const authClient = new Trade2Client({
      fetchFn: nodeFetch,
      sessionFetchFn: authFailFetch,
      hasBrowserSession: () => true,
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
    });
    await expect(authClient.searchSlot("Standard", { query: {} }, SAMPLE_RATES))
      .rejects.toThrow(TradeAuthError);

    const cfFetch = vi.fn<typeof fetch>(async () =>
      new Response("Just a moment...", { status: 429, headers: { "cf-mitigated": "challenge" } })
    );
    const cfClient = new Trade2Client({
      fetchFn: nodeFetch,
      sessionFetchFn: cfFetch,
      hasBrowserSession: () => true,
      rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
    });
    await expect(cfClient.searchSlot("Standard", { query: {} }, SAMPLE_RATES))
      .rejects.toThrow(TradeCloudflareError);
  });

  it("clears request timeout timers and abort listeners on non-429 Cloudflare challenges", async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const removeListener = vi.spyOn(controller.signal, "removeEventListener");
      const fetchFn = vi.fn<typeof fetch>(async () =>
        new Response("Forbidden", { status: 403, headers: { "cf-mitigated": "challenge" } })
      );
      const client = new Trade2Client({
        fetchFn,
        requestTimeoutMs: 5_000,
        rateLimiter: new TradeRateLimiter({ clock: () => 0, sleep: async () => undefined })
      });

      await expect(client.createLiveSearch("Standard", { query: {} }, controller.signal))
        .rejects.toThrow(TradeCloudflareError);
      expect(vi.getTimerCount()).toBe(0);
      expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
    } finally {
      vi.useRealTimers();
    }
  });
});
