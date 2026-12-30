import { describe, expect, it } from "vitest";
import { buildUpgradePlan, decodePob2Input, type BuildStateData } from "../../src/core/pob";
import {
  buildTrade2SearchPayload,
  computePriceComparison,
  deriveSlotTradeDefaults,
  evaluateOpenSocketCredit,
  matching,
  orderedMatches
} from "../../src/core/trade/scoring";
import type {
  SlotFilterConfig,
  SlotTradeDefaults,
  TradeCatalogSnapshot,
  TradeListingOffer
} from "../../src/core/trade/types";
import { createDiffSnapshotPob2Xml, createTargetBuildPob2Xml } from "../fixtures/pob2-xml";

function parseBuild(xml: string): BuildStateData {
  const result = decodePob2Input(xml);
  if (!result.ok) throw new Error(result.error.message);
  const { rawXml: _rawXml, ...data } = result.data;
  return data;
}

const CATALOG: TradeCatalogSnapshot = {
  fetchedAt: "2026-12-30T12:00:00.000Z",
  leagues: ["Dawn of the Hunt"],
  stats: [
    { id: "explicit.stat_fire", text: "+#% to Fire Resistance", type: "explicit" },
    { id: "explicit.stat_str", text: "+# to Strength", type: "explicit" },
    { id: "explicit.stat_life", text: "+# to maximum Life", type: "explicit" },
    { id: "explicit.stat_es", text: "+# to maximum Energy Shield", type: "explicit" },
    { id: "explicit.stat_spirit", text: "+# to Spirit", type: "explicit" }
  ],
  itemBases: ["Ruby Ring", "Prismatic Ring", "Sleek Jacket"]
};

const RING_DEFAULTS: SlotTradeDefaults = {
  upgradeKey: "gear:Ring 2",
  slot: "Ring 2",
  hint: "You need at least 11% fire resistance and 2 Strength to meet your build requirements.",
  statKeys: ["fire", "str", "life", "es", "chaos", "cold", "lightning"],
  requiredFloors: { fire: 11, str: 2 },
  samplePriorities: ["life", "es"],
  supportsOpenSockets: false,
  isWeapon: false,
  defaultFilter: {
    upgradeKey: "gear:Ring 2",
    maxPriceEx: 60,
    includeInPerson: false,
    minItemLevel: 0,
    minOpenSockets: 0,
    allowCorrupted: true,
    showFirst: "price",
    rankingMode: "",
    priorities: [],
    minScore: 0,
    minStats: { fire: 11, str: 2, life: 0, es: 0, chaos: 0, cold: 0, lightning: 0 },
    weights: { fire: 1, str: 1, life: 0.5, es: 0.5, chaos: 1, cold: 0.5, lightning: 0.5 },
    watchEnabled: false
  }
};

const ARMOUR_DEFAULTS: SlotTradeDefaults = {
  upgradeKey: "gear:Body Armour",
  slot: "Body Armour",
  hint: "The full defensive swap needs at least 30 more Spirit.",
  statKeys: ["spirit", "evasion", "es", "fire", "cold"],
  requiredFloors: { spirit: 30 },
  samplePriorities: ["es", "evasion"],
  supportsOpenSockets: true,
  isWeapon: false,
  defaultFilter: {
    upgradeKey: "gear:Body Armour",
    maxPriceEx: 320,
    includeInPerson: false,
    minItemLevel: 0,
    minOpenSockets: 0,
    allowCorrupted: true,
    showFirst: "price",
    rankingMode: "",
    priorities: [],
    minScore: 0,
    minStats: { spirit: 30, evasion: 0, es: 0, fire: 0, cold: 0 },
    weights: { spirit: 2, evasion: 0.1, es: 0.5, fire: 1, cold: 1 },
    watchEnabled: false
  }
};

const RING_OFFERS: TradeListingOffer[] = [
  {
    id: "viper",
    name: "Viper Band",
    baseType: "Ruby Ring",
    itemLevel: 81,
    corrupted: false,
    inPerson: false,
    seller: "s1",
    priceAmount: 28,
    priceCurrency: "exalted",
    normalizedPriceEx: 28,
    openSockets: 0,
    iconUrl: null,
    mods: { fire: 24, str: 16, life: 62, chaos: 19 },
    modLines: [],
    dpsDelta: 6100,
    ehpDelta: 4320,
    whisper: "@s1 Viper Band",
    tradeUrl: "https://www.pathofexile.com/trade2"
  },
  {
    id: "dusk",
    name: "Dusk Loop",
    baseType: "Prismatic Ring",
    itemLevel: 83,
    corrupted: false,
    inPerson: false,
    seller: "s2",
    priceAmount: 38,
    priceCurrency: "exalted",
    normalizedPriceEx: 38,
    openSockets: 0,
    iconUrl: null,
    mods: { fire: 21, str: 14, es: 54, cold: 10, lightning: 10 },
    modLines: [],
    dpsDelta: 7400,
    ehpDelta: 3980,
    whisper: "@s2 Dusk Loop",
    tradeUrl: "https://www.pathofexile.com/trade2"
  },
  {
    id: "gloom",
    name: "Gloom Twirl",
    baseType: "Ruby Ring",
    itemLevel: 80,
    corrupted: false,
    inPerson: true,
    seller: "s3",
    priceAmount: 20,
    priceCurrency: "exalted",
    normalizedPriceEx: 20,
    openSockets: 0,
    iconUrl: null,
    mods: { fire: 22, str: 12, life: 71 },
    modLines: [],
    dpsDelta: 4800,
    ehpDelta: 4410,
    whisper: "@s3 Gloom Twirl",
    tradeUrl: "https://www.pathofexile.com/trade2"
  }
];

const ARMOUR_OFFERS: TradeListingOffer[] = [
  {
    id: "mirage",
    name: "Mirage Shroud",
    baseType: "Sleek Jacket",
    itemLevel: 81,
    corrupted: false,
    inPerson: false,
    seller: "a1",
    priceAmount: 245,
    priceCurrency: "exalted",
    normalizedPriceEx: 245,
    openSockets: 2,
    iconUrl: null,
    mods: { spirit: 52, evasion: 1180, es: 340, fire: 24 },
    modLines: [],
    dpsDelta: 2550,
    ehpDelta: 6340,
    whisper: "@a1 Mirage Shroud",
    tradeUrl: "https://www.pathofexile.com/trade2"
  },
  {
    id: "blight",
    name: "Blight Coat",
    baseType: "Sleek Jacket",
    itemLevel: 83,
    corrupted: false,
    inPerson: true,
    seller: "a2",
    priceAmount: 185,
    priceCurrency: "exalted",
    normalizedPriceEx: 185,
    openSockets: 2,
    iconUrl: null,
    mods: { spirit: 54, evasion: 1220, es: 365, cold: 28 },
    modLines: [],
    dpsDelta: 2600,
    ehpDelta: 6600,
    whisper: "@a2 Blight Coat",
    tradeUrl: "https://www.pathofexile.com/trade2"
  },
  {
    id: "dread",
    name: "Dread Veil",
    baseType: "Sleek Jacket",
    itemLevel: 84,
    corrupted: false,
    inPerson: false,
    seller: "a3",
    priceAmount: 285,
    priceCurrency: "exalted",
    normalizedPriceEx: 285,
    openSockets: 1,
    iconUrl: null,
    mods: { spirit: 56, evasion: 1080, es: 390, fire: 18 },
    modLines: [],
    dpsDelta: 2790,
    ehpDelta: 6950,
    whisper: "@a3 Dread Veil",
    tradeUrl: "https://www.pathofexile.com/trade2"
  }
];

function makeFilter(defaults: SlotTradeDefaults, overrides: Partial<SlotFilterConfig> = {}): SlotFilterConfig {
  return {
    ...defaults.defaultFilter,
    minStats: { ...defaults.defaultFilter.minStats },
    weights: { ...defaults.defaultFilter.weights },
    priorities: [...defaults.defaultFilter.priorities],
    ...overrides
  };
}

describe("deriveSlotTradeDefaults and buildTrade2SearchPayload", () => {
  it("derives required hard floors from UpgradePlan deficits and builds Instant Buyout default query payload", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({ fireResist: 64, str: 112, reqStr: 114, spirit: 130, spiritUnreserved: 30 })
    );
    const target = parseBuild(createTargetBuildPob2Xml());
    const plan = buildUpgradePlan({ snapshot, targetBuild: target });
    const ringItem = plan.queue.find((i) => i.key === "gear:Ring 1")!;

    const defaults = deriveSlotTradeDefaults(ringItem, plan.hardDeficits);
    expect(defaults.requiredFloors.fire).toBe(11);
    expect(defaults.requiredFloors.str).toBe(2);
    expect(defaults.defaultFilter.includeInPerson).toBe(false);
    expect(defaults.defaultFilter.showFirst).toBe("price");
    expect(defaults.defaultFilter.rankingMode).toBe("");
    expect(defaults.defaultFilter.watchEnabled).toBe(false);
    expect(defaults.samplePriorities).toHaveLength(2);

    const instantPayload = buildTrade2SearchPayload(ringItem, defaults, defaults.defaultFilter, CATALOG);
    expect((instantPayload.payload.query.status as { option: string }).option).toBe("securable");
    const statsGroups = instantPayload.payload.query.stats as Array<{ type: string; filters: Array<{ id: string }> }>;
    expect(statsGroups.some((g) => g.type === "and" && g.filters.some((f) => f.id === "explicit.stat_fire"))).toBe(true);
    expect(statsGroups.some((g) => g.type === "weight")).toBe(true);

    const inPersonFilter = makeFilter(defaults, { includeInPerson: true, allowCorrupted: false, minItemLevel: 80, minOpenSockets: 1, maxPriceEx: 50 });
    const inPersonPayload = buildTrade2SearchPayload(ringItem, defaults, inPersonFilter, CATALOG);
    expect((inPersonPayload.payload.query.status as { option: string }).option).toBe("available");
    expect(inPersonPayload.warnings.some((w) => /unmapped/i.test(w))).toBe(true);
  });
});

describe("evaluateOpenSocketCredit", () => {
  it("credits empty rune sockets on armor toward resist and Spirit deficits, rejects 0 sockets, and blocks armor-only rune credit on weapons", () => {
    const shortFireArmour: TradeListingOffer = {
      ...ARMOUR_OFFERS[0]!,
      openSockets: 1,
      mods: { fire: 14, spirit: 35 }
    };
    const fireCredit = evaluateOpenSocketCredit(shortFireArmour, { fire: 24 }, ARMOUR_DEFAULTS);
    expect(fireCredit.satisfied).toBe(true);
    expect(fireCredit.credit).toEqual({
      socketsUsed: 1,
      creditedDeficits: [{ stat: "fire", amount: 12, runeLabel: "Desert Rune" }]
    });

    const shortSpiritArmour: TradeListingOffer = {
      ...ARMOUR_OFFERS[0]!,
      openSockets: 1,
      mods: { spirit: 15 }
    };
    const spiritCredit = evaluateOpenSocketCredit(shortSpiritArmour, { spirit: 30 }, ARMOUR_DEFAULTS);
    expect(spiritCredit.satisfied).toBe(true);
    expect(spiritCredit.credit?.creditedDeficits[0]?.runeLabel).toBe("Soul Core of Azcapa");

    const zeroSockets = evaluateOpenSocketCredit({ ...shortFireArmour, openSockets: 0 }, { fire: 24 }, ARMOUR_DEFAULTS);
    expect(zeroSockets.satisfied).toBe(false);

    const weaponDefaults: SlotTradeDefaults = {
      ...ARMOUR_DEFAULTS,
      upgradeKey: "gear:Weapon 1",
      slot: "Weapon 1",
      isWeapon: true
    };
    const weaponCredit = evaluateOpenSocketCredit(shortFireArmour, { fire: 24 }, weaponDefaults);
    expect(weaponCredit.satisfied).toBe(false);
  });
});

describe("matching, orderedMatches, and computePriceComparison (PR #13 worked examples)", () => {
  it("Ring 2 Most Energy Shield puts Dusk Loop first while matching()[0] remains Viper Band at 28 ex", () => {
    const filter = makeFilter(RING_DEFAULTS, { showFirst: "es" });
    const eligible = matching(RING_OFFERS, RING_DEFAULTS, filter);
    const ranked = orderedMatches(RING_OFFERS, RING_DEFAULTS, filter);

    expect(eligible.map((o) => o.name)).toEqual(["Viper Band", "Dusk Loop"]);
    expect(ranked.map((o) => o.name)).toEqual(["Dusk Loop", "Viper Band"]);

    const note = computePriceComparison(ranked, RING_DEFAULTS, filter);
    expect(note.kind).toBe("single-stat");
    expect(note.deltaEx).toBe(10);
    expect(note.text).toContain("Viper Band");
    expect(note.text).toContain("+54 Energy Shield");
    expect(note.text).toContain("10 ex more");
  });

  it("Ring 2 Prioritize stats flips between Dusk Loop and Viper Band while keeping cheapest eligible offer at 28 ex", () => {
    const esFirst = makeFilter(RING_DEFAULTS, { rankingMode: "priorities", priorities: ["es", "life"] });
    expect(orderedMatches(RING_OFFERS, RING_DEFAULTS, esFirst).map((o) => o.name)).toEqual([
      "Dusk Loop",
      "Viper Band"
    ]);
    expect(matching(RING_OFFERS, RING_DEFAULTS, esFirst)[0]?.normalizedPriceEx).toBe(28);

    const lifeFirst = makeFilter(RING_DEFAULTS, { rankingMode: "priorities", priorities: ["life", "es"] });
    expect(orderedMatches(RING_OFFERS, RING_DEFAULTS, lifeFirst).map((o) => o.name)).toEqual([
      "Viper Band",
      "Dusk Loop"
    ]);
    expect(matching(RING_OFFERS, RING_DEFAULTS, lifeFirst)[0]?.normalizedPriceEx).toBe(28);
  });

  it("Ring 2 Set points per stat moves Dusk Loop from 72 to 99 ahead of Viper Band (90) and gates Minimum points 98 only while active", () => {
    const baseScore = makeFilter(RING_DEFAULTS, { rankingMode: "score" });
    const baseRanked = orderedMatches(RING_OFFERS, RING_DEFAULTS, baseScore);
    expect(baseRanked.map((o) => [o.name, o.score])).toEqual([
      ["Viper Band", 90],
      ["Dusk Loop", 72]
    ]);

    const raisedEs = makeFilter(RING_DEFAULTS, {
      rankingMode: "score",
      weights: { ...RING_DEFAULTS.defaultFilter.weights, es: 1 }
    });
    const raisedRanked = orderedMatches(RING_OFFERS, RING_DEFAULTS, raisedEs);
    expect(raisedRanked.map((o) => [o.name, o.score])).toEqual([
      ["Dusk Loop", 99],
      ["Viper Band", 90]
    ]);

    const withMinPoints = makeFilter(RING_DEFAULTS, { ...raisedEs, minScore: 98 });
    expect(matching(RING_OFFERS, RING_DEFAULTS, withMinPoints).map((o) => o.name)).toEqual(["Dusk Loop"]);

    const unticked = makeFilter(RING_DEFAULTS, {
      ...withMinPoints,
      rankingMode: "",
      showFirst: "es"
    });
    expect(matching(RING_OFFERS, RING_DEFAULTS, unticked).map((o) => o.name)).toEqual([
      "Viper Band",
      "Dusk Loop"
    ]);
  });

  it("Body armour Prioritize stats compares tied runner-up (40 ex more than Mirage Shroud, NOT 100 ex vs Blight Coat)", () => {
    const filter = makeFilter(ARMOUR_DEFAULTS, {
      includeInPerson: true,
      rankingMode: "priorities",
      priorities: ["es", "evasion", "fire"]
    });
    const ranked = orderedMatches(ARMOUR_OFFERS, ARMOUR_DEFAULTS, filter);
    expect(ranked.map((o) => o.name)).toEqual(["Dread Veil", "Mirage Shroud", "Blight Coat"]);

    const note = computePriceComparison(ranked, ARMOUR_DEFAULTS, filter);
    expect(note.kind).toBe("priority-tiebreak");
    expect(note.referenceName).toBe("Mirage Shroud");
    expect(note.deltaEx).toBe(40);
    expect(note.text).toContain("40 ex more");
    expect(note.text).toContain("Mirage Shroud");
    expect(note.text).not.toContain("Blight Coat");
  });

  it("Ring 2 Max price 27.8 yields 0 Instant Buyout matches and reveals Gloom Twirl (20 ex) when Include In-Person is enabled", () => {
    const instantOnly = makeFilter(RING_DEFAULTS, { maxPriceEx: 27.8, includeInPerson: false });
    expect(matching(RING_OFFERS, RING_DEFAULTS, instantOnly)).toEqual([]);

    const withInPerson = makeFilter(RING_DEFAULTS, { maxPriceEx: 27.8, includeInPerson: true });
    expect(matching(RING_OFFERS, RING_DEFAULTS, withInPerson).map((o) => o.name)).toEqual(["Gloom Twirl"]);
  });
});
