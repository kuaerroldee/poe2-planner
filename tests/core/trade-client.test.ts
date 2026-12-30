import { describe, expect, it, vi } from "vitest";
import {
  Trade2Client,
  normalizePriceToExalted
} from "../../src/core/trade/client";
import { TradeRateLimiter } from "../../src/core/trade/rate-limiter";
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
  it("converts Exalted, Chaos, and Divine prices accurately and returns null on unknown rates", () => {
    expect(normalizePriceToExalted(28, "exalted", SAMPLE_RATES)).toBe(28);
    expect(normalizePriceToExalted(10, "chaos", SAMPLE_RATES)).toBe(35);
    expect(normalizePriceToExalted(2, "divine", SAMPLE_RATES)).toBe(170);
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

  it("parses poe.ninja PoE 2 economy exchange feeds and tolerates optional 404 categories", async () => {
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("type=Currency")) {
        return jsonResponse({
          core: {
            primary: "exalted",
            rates: { exalted: 1, chaos: 3.5, divine: 85 }
          },
          lines: [
            { id: "divine", primaryValue: 85 },
            { id: "chaos", primaryValue: 3.5 },
            { id: "greater-jewellers-orb", primaryValue: 38 }
          ],
          items: [
            { id: "divine", name: "Divine Orb", detailsId: "divine-orb" },
            { id: "chaos", name: "Chaos Orb", detailsId: "chaos-orb" },
            { id: "greater-jewellers-orb", name: "Greater Jeweller's Orb", detailsId: "greater-jewellers-orb" }
          ]
        });
      }
      if (url.includes("type=Delirium")) {
        return jsonResponse({
          lines: [
            { id: "diluted-liquid-ire", primaryValue: 11 },
            { id: "concentrated-liquid-suffering", primaryValue: 9 },
            { id: "liquid-paranoia", primaryValue: 8 }
          ],
          items: [
            { id: "diluted-liquid-ire", name: "Diluted Liquid Ire" },
            { id: "concentrated-liquid-suffering", name: "Concentrated Liquid Suffering" },
            { id: "liquid-paranoia", name: "Liquid Paranoia" }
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

    const rates = await client.syncEconomyRates("Dawn of the Hunt");
    expect(rates.league).toBe("Dawn of the Hunt");
    expect(rates.exaltedPerDivine).toBe(85);
    expect(rates.ratesInExalted.chaos).toBe(3.5);
    expect(rates.itemPricesInExalted["Greater Jeweller's Orb"]).toBe(38);
    expect(rates.itemPricesInExalted["Diluted Liquid Ire"]).toBe(11);
    expect(rates.itemPricesInExalted["Liquid Paranoia"]).toBe(8);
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
