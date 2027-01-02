import { expect, it } from "vitest";
import { eligibleLiveOffer, formatDiscordAlert } from "../../src/core/watcher/alerts";
import type { SlotTradeDefaults, TradeListingOffer } from "../../src/core/trade";

const defaults: SlotTradeDefaults = {
  upgradeKey: "gear:Ring 2", slot: "Ring 2", hint: "", samplePriorities: [], isWeapon: false,
  statKeys: ["life"],
  requiredFloors: {},
  supportsOpenSockets: false,
  defaultFilter: {
    upgradeKey: "gear:Ring 2", maxPriceEx: 30, minScore: 20,
    includeInPerson: false, minItemLevel: 0, minOpenSockets: 0, allowCorrupted: false,
    showFirst: "price", rankingMode: "", priorities: [], minStats: {},
    watchEnabled: true, weights: { life: 0.5 }
  }
};
const offer: TradeListingOffer = {
  id: "abc", name: "Viper Band", baseType: "Ruby Ring", seller: "seller#1001",
  normalizedPriceEx: 28, priceAmount: 28, priceCurrency: "exalted", itemLevel: 80,
  openSockets: 0, iconUrl: null, corrupted: false, inPerson: false,
  mods: { life: 60 }, modLines: ["+60 to maximum Life"], dpsDelta: null, ehpDelta: null,
  whisper: "", tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Standard/search-id"
};

it("requires both thresholds and always scores using weights independent of browsing order", () => {
  const filter = defaults.defaultFilter;
  expect(eligibleLiveOffer(offer, defaults, filter)?.score).toBe(30);
  expect(eligibleLiveOffer({ ...offer, normalizedPriceEx: 30 }, defaults, filter)).toBeNull();
  expect(eligibleLiveOffer({ ...offer, mods: { life: 40 } }, defaults, filter)).toBeNull();
  expect(eligibleLiveOffer({ ...offer, normalizedPriceEx: null }, defaults, filter)).toBeNull();
  expect(eligibleLiveOffer({ ...offer, inPerson: true }, defaults, filter)).toBeNull();
});

it("falls back to exact-currency matching without using stale maxPriceEx when rates are null", () => {
  const filter = {
    ...defaults.defaultFilter,
    maxPriceCurrency: "divine" as const,
    maxPriceAmount: 2,
    maxPriceEx: 170,
    maxPriceEquivalent: true
  };
  const oneDiv: TradeListingOffer = { ...offer, id: "div-1", priceCurrency: "divine", priceAmount: 1, normalizedPriceEx: null };
  const twoDiv: TradeListingOffer = { ...offer, id: "div-2", priceCurrency: "divine", priceAmount: 2, normalizedPriceEx: null };
  const exOffer: TradeListingOffer = { ...offer, id: "ex-100", priceCurrency: "exalted", priceAmount: 100, normalizedPriceEx: null };
  expect(eligibleLiveOffer(oneDiv, defaults, filter, null)?.id).toBe("div-1");
  expect(eligibleLiveOffer(twoDiv, defaults, filter, null)).toBeNull();
  expect(eligibleLiveOffer(exOffer, defaults, filter, null)).toBeNull();
});

it("formats the trade link, mods, normalized price, purchase type and estimated match score", () => {
  const payload = formatDiscordAlert("Ring 2", { ...offer, score: 30 });
  expect(payload).toMatchObject({
    allowed_mentions: { parse: [] },
    embeds: [{ title: "Ring 2 · Viper Band", url: offer.tradeUrl, description: "+60 to maximum Life" }]
  });
  expect(payload.embeds[0]?.fields.map((field) => field.value))
    .toEqual(["28 ex", "Instant Buyout", "30 points (estimated)"]);

  const unnormalized = formatDiscordAlert("Ring 2", {
    ...offer,
    normalizedPriceEx: null,
    priceAmount: 1,
    priceCurrency: "divine",
    score: 30
  });
  expect(unnormalized.embeds[0]?.fields[0]).toEqual({ name: "Normalized price", value: "1 div", inline: true });

  const unpriced = formatDiscordAlert("Ring 2", {
    ...offer,
    normalizedPriceEx: null,
    priceAmount: null,
    priceCurrency: "",
    score: 30
  });
  expect(unpriced.embeds[0]?.fields[0]).toEqual({ name: "Normalized price", value: "Unpriced", inline: true });
});
