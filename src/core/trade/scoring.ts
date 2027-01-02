import type { HardDeficit, UpgradeQueueItem } from "../pob/plan-types";
import { normalizeCurrencyKey, normalizePriceToExalted } from "./client";
import {
  TRADE_STAT_META,
  type CreditedRuneDeficit,
  type CustomAffixFilter,
  type EconomyRatesSnapshot,
  type RuneCreditInfo,
  type SlotFilterConfig,
  type SlotTradeDefaults,
  type TradeCatalogSnapshot,
  type TradeCatalogStatEntry,
  type TradeListingOffer,
  type TradePriceCurrency,
  type TradeSearchQueryPayload,
  type TradeStatKey
} from "./types";

const WEAPON_SLOT_RE = /^(?:Weapon\s*[12](?:\s*Swap)?)$/i;
const SOCKETABLE_ARMOR_RE = /^(?:Helmet|Body Armour|Gloves|Boots|Shield|Buckler|Focus|Weapon\s*[12])/i;
const RING_SLOT_RE = /^Ring\s*[12]$/i;
const AMULET_SLOT_RE = /^Amulet$/i;
const BELT_SLOT_RE = /^Belt$/i;
const JEWEL_KEY_RE = /^jewel:/i;

const ARMOR_RUNE_CREDITS: ReadonlyArray<{
  stat: TradeStatKey;
  amount: number;
  runeLabel: string;
}> = [
  { stat: "fire", amount: 12, runeLabel: "Desert Rune" },
  { stat: "cold", amount: 12, runeLabel: "Glacial Rune" },
  { stat: "lightning", amount: 12, runeLabel: "Storm Rune" },
  { stat: "spirit", amount: 15, runeLabel: "Soul Core of Azcapa" }
];

const DEFICIT_TO_TRADE_STAT: Record<string, TradeStatKey> = {
  "resist-fire": "fire",
  "resist-cold": "cold",
  "resist-lightning": "lightning",
  "resist-chaos": "chaos",
  "attr-str": "str",
  "attr-dex": "dex",
  "attr-int": "int",
  spirit: "spirit"
};

function round2(value: number): number {
  return Number(value.toFixed(2));
}

export function formatTradeStatLabel(stat: TradeStatKey): string {
  return TRADE_STAT_META[stat].label.replace(" %", "");
}

export function formatTradeModValue(stat: TradeStatKey, value: number): string {
  const meta = TRADE_STAT_META[stat];
  const rounded = round2(value);
  return `${rounded}${meta.isPercent ? "%" : ""} ${meta.label.replace(" %", "")}`;
}

export function formatPointTotal(points: number): string {
  const rounded = round2(points);
  return `${rounded} ${rounded === 1 ? "point" : "points"}`;
}

export function isUniqueTargetItem(
  item: Pick<UpgradeQueueItem, "targetRarity" | "targetName">
): boolean {
  return Boolean(
    item.targetRarity &&
      /^unique$/i.test(item.targetRarity.trim()) &&
      item.targetName?.trim()
  );
}

export function currencyShortLabel(currency: TradePriceCurrency | string): string {
  const key = normalizeCurrencyKey(currency);
  if (key === "exalted") return "ex";
  if (key === "divine") return "div";
  return key;
}

export function resolveMaxPriceEx(
  filter: Pick<SlotFilterConfig, "maxPriceEx" | "maxPriceCurrency" | "maxPriceAmount">,
  rates: EconomyRatesSnapshot | null = null
): number | null {
  const currency = filter.maxPriceCurrency ?? "exalted";
  if (currency !== "exalted") {
    if (filter.maxPriceAmount === null || filter.maxPriceAmount === undefined) {
      return null;
    }
    if (filter.maxPriceAmount === 0) {
      return normalizePriceToExalted(1, currency, rates) !== null ? 0 : null;
    }
    return normalizePriceToExalted(filter.maxPriceAmount, currency, rates);
  }
  return filter.maxPriceEx;
}

export function formatMaxPriceLabel(
  filter: Pick<SlotFilterConfig, "maxPriceEx" | "maxPriceCurrency" | "maxPriceAmount" | "maxPriceEquivalent">,
  rates: EconomyRatesSnapshot | null = null
): string | null {
  const currency = filter.maxPriceCurrency ?? "exalted";
  const amount = currency === "exalted" ? filter.maxPriceEx : (filter.maxPriceAmount ?? null);
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return null;
  const short = currencyShortLabel(currency);
  if (filter.maxPriceEquivalent === false) {
    return `${amount} ${short} only`;
  }
  if (currency === "exalted") {
    return `${amount} ex`;
  }
  const eqEx = resolveMaxPriceEx(filter, rates);
  return eqEx !== null ? `${amount} ${short} (≈ ${eqEx} ex)` : `${amount} ${short}`;
}

function getSlotStatKeys(item: UpgradeQueueItem): {
  statKeys: TradeStatKey[];
  samplePriorities: TradeStatKey[];
} {
  if (JEWEL_KEY_RE.test(item.key) || item.subKind === "jewel") {
    return {
      statKeys: ["recoup", "speed", "crit", "multiplier", "chaos"],
      samplePriorities: ["crit", "multiplier"]
    };
  }
  if (WEAPON_SLOT_RE.test(item.slot)) {
    return {
      statKeys: ["physical", "speed", "crit", "multiplier"],
      samplePriorities: ["physical", "speed"]
    };
  }
  if (/^Body Armour$/i.test(item.slot)) {
    return {
      statKeys: ["spirit", "evasion", "es", "fire", "cold", "lightning", "chaos"],
      samplePriorities: ["es", "evasion"]
    };
  }
  if (RING_SLOT_RE.test(item.slot) || AMULET_SLOT_RE.test(item.slot) || BELT_SLOT_RE.test(item.slot)) {
    return {
      statKeys: ["fire", "str", "life", "es", "chaos", "cold", "lightning", "dex", "int", "spirit"],
      samplePriorities: ["life", "es"]
    };
  }
  return {
    statKeys: ["life", "es", "evasion", "fire", "cold", "lightning", "chaos", "str", "dex", "int"],
    samplePriorities: ["life", "es"]
  };
}

function computeRequiredFloors(
  item: UpgradeQueueItem,
  hardDeficits: HardDeficit[],
  statKeys: TradeStatKey[]
): Partial<Record<TradeStatKey, number>> {
  const floors: Partial<Record<TradeStatKey, number>> = {};
  if (item.bundleLocked) {
    return floors;
  }

  for (const deficit of hardDeficits) {
    if (!item.addressesDeficits.includes(deficit.label)) continue;
    const statKey = DEFICIT_TO_TRADE_STAT[deficit.id];
    if (!statKey || !statKeys.includes(statKey)) continue;
    if (deficit.missing > 0) {
      floors[statKey] = deficit.missing;
    }
  }
  return floors;
}

export function createDefaultSlotFilter(upgradeKey: string): SlotFilterConfig {
  return {
    upgradeKey,
    maxPriceEx: null,
    includeInPerson: false,
    minItemLevel: 0,
    minOpenSockets: 0,
    allowCorrupted: true,
    showFirst: "price",
    rankingMode: "",
    priorities: [],
    minScore: 0,
    minStats: {},
    weights: {},
    watchEnabled: false
  };
}

export function deriveSlotTradeDefaults(
  item: UpgradeQueueItem,
  hardDeficits: HardDeficit[]
): SlotTradeDefaults {
  const { statKeys, samplePriorities } = getSlotStatKeys(item);
  const requiredFloors = computeRequiredFloors(item, hardDeficits, statKeys);
  const isWeapon = WEAPON_SLOT_RE.test(item.slot);
  const supportsOpenSockets = SOCKETABLE_ARMOR_RE.test(item.slot);

  const minStats: Partial<Record<TradeStatKey, number>> = {};
  const weights: Partial<Record<TradeStatKey, number>> = {};
  for (const key of statKeys) {
    minStats[key] = requiredFloors[key] ?? 0;
    weights[key] = TRADE_STAT_META[key].defaultWeight;
  }

  const uniqueName = isUniqueTargetItem(item) ? item.targetName!.trim() : null;
  const floorParts = Object.entries(requiredFloors).map(([stat, value]) =>
    formatTradeModValue(stat as TradeStatKey, value ?? 0)
  );
  const hint =
    floorParts.length > 0
      ? `You need at least ${floorParts.join(" and ")} to meet your build requirements.`
      : uniqueName
        ? `Searching for unique ${uniqueName}${item.baseType ? ` (${item.baseType})` : ""}.`
        : `Compare key stats for ${item.slot} before picking an Acceptable Item.`;

  return {
    upgradeKey: item.key,
    slot: item.slot,
    hint,
    statKeys,
    requiredFloors,
    samplePriorities,
    supportsOpenSockets,
    isWeapon,
    uniqueName,
    defaultFilter: { ...createDefaultSlotFilter(item.key), minStats, weights }
  };
}

export function clampFilterToRequiredFloors(
  filter: SlotFilterConfig,
  defaults: SlotTradeDefaults
): SlotFilterConfig {
  const minStats: Partial<Record<TradeStatKey, number>> = { ...filter.minStats };
  for (const key of defaults.statKeys) {
    const floor = defaults.requiredFloors[key] ?? 0;
    const raw = minStats[key];
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < floor) {
      minStats[key] = floor;
    }
  }
  return {
    ...filter,
    upgradeKey: defaults.upgradeKey,
    minItemLevel: Math.max(0, Math.floor(filter.minItemLevel || 0)),
    minOpenSockets: defaults.supportsOpenSockets ? Math.max(0, Math.floor(filter.minOpenSockets || 0)) : 0,
    minScore: Math.max(0, Number.isFinite(filter.minScore) ? filter.minScore : 0),
    minStats,
    weights: { ...defaults.defaultFilter.weights, ...filter.weights },
    priorities: filter.priorities.filter((key) => defaults.statKeys.includes(key))
  };
}

const STAT_TYPE_PRIORITY: Record<string, number> = {
  explicit: 0,
  implicit: 1,
  enchant: 2,
  fractured: 3,
  crafted: 4,
  desecrated: 5,
  augment: 6,
  pseudo: 9
};

function statTypeRank(type: string): number {
  return STAT_TYPE_PRIORITY[type.toLowerCase()] ?? 7;
}

function normalizeModTemplate(raw: string): { template: string; numbers: number[] } {
  const cleaned = raw.replace(/\{[^}]+\}/g, " ").replace(/\s+/g, " ").trim();
  const numbers: number[] = [];
  const template = cleaned
    .replace(/([+-]?\d+(?:\.\d+)?)/g, (match) => {
      const n = Number(match);
      if (Number.isFinite(n)) numbers.push(n);
      return "#";
    })
    .replace(/^\+#/, "#")
    .toLowerCase();
  return { template, numbers };
}

function normalizeCatalogTemplate(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\+#/, "#")
    .toLowerCase();
}

export function matchTargetModLineToCatalog(
  modLine: string,
  catalog: TradeCatalogSnapshot | null
): CustomAffixFilter | null {
  if (!catalog || !modLine.trim()) return null;
  const { template, numbers } = normalizeModTemplate(modLine);
  if (!template) return null;

  let best: TradeCatalogStatEntry | null = null;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const entry of catalog.stats) {
    if (normalizeCatalogTemplate(entry.text) !== template) continue;
    const rank = statTypeRank(entry.type);
    if (rank < bestRank) {
      best = entry;
      bestRank = rank;
      if (rank === 0) break;
    }
  }
  if (!best) return null;

  return {
    statId: best.id,
    text: best.text,
    min: numbers.length > 0 ? numbers[0]! : null,
    fromTarget: true
  };
}

export function deriveTargetAffixes(
  item: Pick<UpgradeQueueItem, "targetRarity" | "targetName" | "targetModLines">,
  catalog: TradeCatalogSnapshot | null
): CustomAffixFilter[] {
  if (!isUniqueTargetItem(item) || !item.targetModLines?.length || !catalog) {
    return [];
  }
  const seen = new Set<string>();
  const out: CustomAffixFilter[] = [];
  for (const modLine of item.targetModLines) {
    const matched = matchTargetModLineToCatalog(modLine, catalog);
    if (!matched || seen.has(matched.statId)) continue;
    seen.add(matched.statId);
    const keepRollMin = /to level of all .*skills/i.test(matched.text);
    out.push({
      statId: matched.statId,
      text: matched.text,
      min: keepRollMin ? matched.min : null,
      fromTarget: true
    });
  }
  return out;
}

export function searchCatalogStats(
  catalog: TradeCatalogSnapshot | null,
  query: string,
  limit = 25
): TradeCatalogStatEntry[] {
  if (!catalog) return [];
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return [];

  const matches: TradeCatalogStatEntry[] = [];
  const seen = new Set<string>();
  for (const entry of catalog.stats) {
    if (seen.has(entry.id)) continue;
    const haystack = entry.text.toLowerCase();
    if (!tokens.every((token) => haystack.includes(token))) continue;
    seen.add(entry.id);
    matches.push(entry);
  }

  matches.sort((a, b) => {
    const rankDiff = statTypeRank(a.type) - statTypeRank(b.type);
    if (rankDiff !== 0) return rankDiff;
    const lenDiff = a.text.length - b.text.length;
    if (lenDiff !== 0) return lenDiff;
    return a.text.localeCompare(b.text);
  });

  return matches.slice(0, Math.max(1, limit));
}

export function offerMatchesCustomAffix(
  offer: TradeListingOffer,
  affix: CustomAffixFilter
): boolean {
  const normalizedText = affix.text.replace(/\s+/g, " ").trim();
  const isAddsRange = /\badds\s+#\s+to\s+#(?!\w)/i.test(normalizedText);
  const escaped = normalizedText
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/(?:\\?\+|-)#/g, "\\+?([+-]?\\d+(?:\\.\\d+)?)")
    .replace(/#/g, "([+-]?\\d+(?:\\.\\d+)?)");
  const pattern = new RegExp(`^${escaped}$`, "i");

  for (const rawLine of offer.modLines) {
    const clean = rawLine.replace(/\{[^}]+\}/g, " ").replace(/\s+/g, " ").trim();
    const match = pattern.exec(clean);
    if (!match) continue;
    if (affix.min === null) return true;
    const value = isAddsRange
      ? match[1] !== undefined && match[2] !== undefined
        ? (Number(match[1]) + Number(match[2])) / 2
        : Number.NaN
      : match[1] !== undefined
        ? Number(match[1])
        : Number.NaN;
    if (!Number.isFinite(value)) continue;
    if (value < affix.min) continue;
    return true;
  }
  return false;
}

function findTradeStatId(
  statKey: TradeStatKey,
  catalog: TradeCatalogSnapshot | null
): string | null {
  if (!catalog) return null;
  const patterns = TRADE_STAT_META[statKey].matchPatterns;
  for (const pattern of patterns) {
    const found = catalog.stats.find((entry) => pattern.test(entry.text));
    if (found) return found.id;
  }
  return null;
}

function maxArmorRuneSockets(slot: string, allowCorrupted: boolean): number {
  if (/^Body Armour$/i.test(slot)) {
    return allowCorrupted ? 3 : 2;
  }
  return allowCorrupted ? 2 : 1;
}

function trade2CategoryForSlot(item: UpgradeQueueItem): string | null {
  if (JEWEL_KEY_RE.test(item.key) || item.subKind === "jewel") return "jewel";
  if (RING_SLOT_RE.test(item.slot)) return "accessory.ring";
  if (AMULET_SLOT_RE.test(item.slot)) return "accessory.amulet";
  if (BELT_SLOT_RE.test(item.slot)) return "accessory.belt";
  if (/^Body Armour$/i.test(item.slot)) return "armour.chest";
  if (/^Helmet$/i.test(item.slot)) return "armour.helmet";
  if (/^Gloves$/i.test(item.slot)) return "armour.gloves";
  if (/^Boots$/i.test(item.slot)) return "armour.boots";
  if (/^Shield$/i.test(item.slot)) return "armour.shield";
  if (/^Buckler$/i.test(item.slot)) return "armour.buckler";
  if (/^Focus$/i.test(item.slot)) return "armour.focus";
  if (WEAPON_SLOT_RE.test(item.slot)) return "weapon";
  return null;
}

export function buildTrade2SearchPayload(
  item: UpgradeQueueItem,
  defaults: SlotTradeDefaults,
  filter: SlotFilterConfig,
  catalog: TradeCatalogSnapshot | null,
  rates: EconomyRatesSnapshot | null = null
): { payload: TradeSearchQueryPayload; warnings: string[] } {
  const effective = clampFilterToRequiredFloors(filter, defaults);
  const warnings: string[] = [];
  const uniqueName = isUniqueTargetItem(item) ? item.targetName!.trim() : null;
  const andFilters: Array<Record<string, unknown>> = [];
  const countGroups: Array<Record<string, unknown>> = [];
  const weightFilters: Array<Record<string, unknown>> = [];
  let hasUnmappedWeight = false;
  const emptySocketStatId =
    catalog?.stats.find((entry) => /\bempty\s+rune\s+socket/i.test(entry.text))?.id ?? null;

  for (const statKey of defaults.statKeys) {
    const statId = findTradeStatId(statKey, catalog);
    const minVal = effective.minStats[statKey] ?? 0;
    const weightVal = effective.weights[statKey] ?? 0;

    if (!statId) {
      if (minVal > 0 || weightVal > 0) {
        warnings.push(`Unmapped Trade2 stat "${statKey}" — filter applied locally only.`);
      }
      if (weightVal > 0) {
        hasUnmappedWeight = true;
      }
      continue;
    }

    if (minVal > 0) {
      const runeCredit =
        defaults.supportsOpenSockets && !defaults.isWeapon
          ? ARMOR_RUNE_CREDITS.find((c) => c.stat === statKey)
          : undefined;
      if (runeCredit) {
        const maxSockets = maxArmorRuneSockets(item.slot, effective.allowCorrupted);
        const reducedMin = Math.max(0, minVal - runeCredit.amount * maxSockets);
        if (reducedMin > 0) {
          andFilters.push({ id: statId, value: { min: reducedMin } });
        } else if (emptySocketStatId) {
          countGroups.push({
            type: "count",
            value: { min: 1 },
            filters: [
              { id: statId, value: { min: minVal } },
              { id: emptySocketStatId, value: { min: 1 } }
            ]
          });
        } else {
          warnings.push(
            `"${formatTradeStatLabel(statKey)}" floor (${minVal}) can be met with open rune sockets — applied locally only.`
          );
        }
      } else {
        andFilters.push({ id: statId, value: { min: minVal } });
      }
    }

    if (weightVal > 0) {
      weightFilters.push({ id: statId, value: { weight: weightVal } });
    }
  }

  const andById = new Map<string, Record<string, unknown>>();
  for (const entry of andFilters) {
    if (typeof entry.id === "string" && entry.id) {
      andById.set(entry.id, entry);
    }
  }
  const activeAffixes =
    effective.customAffixes !== undefined
      ? effective.customAffixes
      : deriveTargetAffixes(item, catalog);
  for (const affix of activeAffixes) {
    if (!affix.statId) continue;
    const hasMin = affix.min !== null && Number.isFinite(affix.min);
    const existing = andById.get(affix.statId);
    if (existing) {
      if (hasMin) {
        const existingValue =
          existing.value && typeof existing.value === "object"
            ? (existing.value as { min?: number })
            : undefined;
        if (
          existingValue?.min === undefined ||
          !Number.isFinite(existingValue.min) ||
          affix.min! > existingValue.min
        ) {
          existing.value = { ...existingValue, min: affix.min };
        }
      }
      continue;
    }
    const entry: Record<string, unknown> = {
      id: affix.statId,
      ...(hasMin ? { value: { min: affix.min } } : {})
    };
    andById.set(affix.statId, entry);
    andFilters.push(entry);
  }

  const statsGroups: Array<Record<string, unknown>> = [];
  if (andFilters.length > 0) {
    statsGroups.push({ type: "and", filters: andFilters });
  }
  statsGroups.push(...countGroups);
  if (weightFilters.length > 0 && (!uniqueName || effective.rankingMode === "score")) {
    const group: Record<string, unknown> = { type: "weight", filters: weightFilters };
    if (effective.rankingMode === "score" && effective.minScore > 0 && !hasUnmappedWeight) {
      group.value = { min: effective.minScore };
    }
    statsGroups.push(group);
  }

  const filters: Record<string, unknown> = {};
  const category = trade2CategoryForSlot(item);
  if (category || uniqueName) {
    filters.type_filters = {
      filters: {
        ...(category ? { category: { option: category } } : {}),
        ...(uniqueName ? { rarity: { option: "unique" } } : {})
      }
    };
  }
  const priceCurrency: TradePriceCurrency = effective.maxPriceCurrency ?? "exalted";
  const priceAmount =
    priceCurrency === "exalted" ? effective.maxPriceEx : (effective.maxPriceAmount ?? null);
  const useEquivalent = effective.maxPriceEquivalent !== false;
  const capEx = resolveMaxPriceEx(effective, rates);
  if (useEquivalent) {
    if (capEx !== null && Number.isFinite(capEx)) {
      filters.trade_filters = {
        filters: {
          price: {
            max: capEx
          }
        }
      };
    } else if (priceAmount !== null && Number.isFinite(priceAmount)) {
      filters.trade_filters = {
        filters: {
          price: {
            option: priceCurrency,
            max: priceAmount
          }
        }
      };
      if (priceCurrency !== "exalted") {
        warnings.push(
          `Economy rates unavailable — filtering Trade2 by ${priceAmount} ${currencyShortLabel(priceCurrency)} listings only.`
        );
      }
    }
  } else if (priceAmount !== null && Number.isFinite(priceAmount)) {
    filters.trade_filters = {
      filters: {
        price: {
          option: priceCurrency,
          max: priceAmount
        }
      }
    };
  }

  const reqFilters: Record<string, unknown> = {};
  if (effective.minItemLevel > 0) {
    reqFilters.ilvl = { min: effective.minItemLevel };
  }
  if (Object.keys(reqFilters).length > 0) {
    filters.req_filters = { filters: reqFilters };
  }

  const miscFilters: Record<string, unknown> = {};
  if (!effective.allowCorrupted) {
    miscFilters.corrupted = { option: false };
  }
  if (Object.keys(miscFilters).length > 0) {
    filters.misc_filters = { filters: miscFilters };
  }

  if (effective.minOpenSockets > 0 && defaults.supportsOpenSockets) {
    filters.equipment_filters = {
      filters: {
        rune_sockets: { min: effective.minOpenSockets }
      }
    };
  }

  const baseType = item.baseType?.trim() || "";
  const query: Record<string, unknown> = {
    ...(uniqueName ? { name: uniqueName } : {}),
    ...(uniqueName && baseType && baseType.toLowerCase() !== uniqueName.toLowerCase()
      ? { type: baseType }
      : {}),
    status: { option: effective.includeInPerson ? "available" : "securable" },
    stats: statsGroups,
    filters
  };

  return {
    payload: {
      query,
      sort: { price: "asc" }
    },
    warnings
  };
}

export function evaluateOpenSocketCredit(
  offer: TradeListingOffer,
  minStats: Partial<Record<TradeStatKey, number>>,
  defaults: SlotTradeDefaults
): { satisfied: boolean; credit: RuneCreditInfo | null } {
  const canUseArmorRunes = defaults.supportsOpenSockets && !defaults.isWeapon;
  let remainingSockets = canUseArmorRunes ? Math.max(0, offer.openSockets) : 0;
  let socketsUsed = 0;
  const creditedDeficits: CreditedRuneDeficit[] = [];

  for (const statKey of defaults.statKeys) {
    const required = minStats[statKey] ?? 0;
    if (required <= 0) continue;
    const actual = offer.mods[statKey] ?? 0;
    if (actual >= required) continue;

    const deficit = required - actual;
    const runeOption = canUseArmorRunes
      ? ARMOR_RUNE_CREDITS.find((entry) => entry.stat === statKey)
      : undefined;
    if (!runeOption || remainingSockets <= 0) {
      return { satisfied: false, credit: null };
    }

    const neededSockets = Math.ceil(deficit / runeOption.amount);
    if (neededSockets > remainingSockets) {
      return { satisfied: false, credit: null };
    }

    remainingSockets -= neededSockets;
    socketsUsed += neededSockets;
    creditedDeficits.push({
      stat: statKey,
      amount: neededSockets * runeOption.amount,
      runeLabel: runeOption.runeLabel
    });
  }

  return {
    satisfied: true,
    credit: socketsUsed > 0 ? { socketsUsed, creditedDeficits } : null
  };
}

export function computeWeightedScore(
  offer: TradeListingOffer,
  defaults: SlotTradeDefaults,
  filter: SlotFilterConfig
): number {
  const total = defaults.statKeys.reduce((sum, key) => {
    const value = offer.mods[key] ?? 0;
    const weight = filter.weights[key] ?? 0;
    return sum + value * weight;
  }, 0);
  return round2(total);
}

export function preferredStatsForFilter(filter: SlotFilterConfig): TradeStatKey[] {
  if (filter.rankingMode === "priorities") return filter.priorities;
  return filter.rankingMode === "" && filter.showFirst !== "price" ? [filter.showFirst] : [];
}

function priorityCoverage(offer: TradeListingOffer, keys: TradeStatKey[]): number {
  return keys.filter((key) => (offer.mods[key] ?? 0) > 0).length;
}

function compareByNormalizedPrice(a: TradeListingOffer, b: TradeListingOffer): number {
  const aPrice = a.normalizedPriceEx ?? Number.POSITIVE_INFINITY;
  const bPrice = b.normalizedPriceEx ?? Number.POSITIVE_INFINITY;
  if (aPrice !== bPrice) return aPrice - bPrice;
  return a.id.localeCompare(b.id);
}

/**
 * Pure eligibility filter sorted by lowest normalized Exalted price.
 * Used as the sole source for Upgrade plan prices, Milestone Bundle costs, and alerts.
 */
export function matching(
  offers: TradeListingOffer[],
  defaults: SlotTradeDefaults,
  filter: SlotFilterConfig,
  rates: EconomyRatesSnapshot | null = null
): TradeListingOffer[] {
  const effective = clampFilterToRequiredFloors(filter, defaults);
  const eligible: TradeListingOffer[] = [];
  const priceCurrency: TradePriceCurrency = effective.maxPriceCurrency ?? "exalted";
  const priceAmount =
    priceCurrency === "exalted" ? effective.maxPriceEx : (effective.maxPriceAmount ?? null);
  const capEx = resolveMaxPriceEx(effective, rates);
  const uniqueNameLower = defaults.uniqueName?.trim().toLowerCase() ?? null;

  for (const offer of offers) {
    if (uniqueNameLower && offer.name.trim().toLowerCase() !== uniqueNameLower) continue;
    if (effective.customAffixes?.length) {
      if (!effective.customAffixes.every((affix) => offerMatchesCustomAffix(offer, affix))) {
        continue;
      }
    }
    if (offer.inPerson && !effective.includeInPerson) continue;
    if (!effective.allowCorrupted && offer.corrupted) continue;
    if (offer.itemLevel < effective.minItemLevel) continue;
    if (defaults.supportsOpenSockets && offer.openSockets < effective.minOpenSockets) continue;
    if (effective.maxPriceEquivalent === false) {
      if (priceAmount !== null) {
        if (
          normalizeCurrencyKey(offer.priceCurrency) !== priceCurrency ||
          offer.priceAmount === null ||
          offer.priceAmount > priceAmount
        ) {
          continue;
        }
      }
    } else if (capEx !== null) {
      if (offer.normalizedPriceEx === null || offer.normalizedPriceEx > capEx) {
        continue;
      }
    } else if (priceCurrency !== "exalted" && priceAmount !== null) {
      if (
        normalizeCurrencyKey(offer.priceCurrency) !== priceCurrency ||
        offer.priceAmount === null ||
        offer.priceAmount > priceAmount
      ) {
        continue;
      }
    }

    const socketCheck = evaluateOpenSocketCredit(offer, effective.minStats, defaults);
    if (!socketCheck.satisfied) continue;

    if (effective.rankingMode === "score") {
      const score = computeWeightedScore(offer, defaults, effective);
      if (score < effective.minScore) continue;
      eligible.push({ ...offer, runeCredit: socketCheck.credit, score });
    } else {
      eligible.push({ ...offer, runeCredit: socketCheck.credit, score: undefined });
    }
  }

  return eligible.sort(compareByNormalizedPrice);
}

/**
 * Browsing sort layered strictly on top of matching().
 */
export function orderedMatches(
  offers: TradeListingOffer[],
  defaults: SlotTradeDefaults,
  filter: SlotFilterConfig,
  rates: EconomyRatesSnapshot | null = null
): TradeListingOffer[] {
  const effective = clampFilterToRequiredFloors(filter, defaults);
  const results = matching(offers, defaults, effective, rates);

  if (effective.rankingMode === "score") {
    return results.sort(
      (a, b) => (b.score ?? 0) - (a.score ?? 0) || compareByNormalizedPrice(a, b)
    );
  }

  const keys = preferredStatsForFilter(effective);
  if (keys.length === 0) return results;

  return results.sort((a, b) => {
    const coverageDiff = priorityCoverage(b, keys) - priorityCoverage(a, keys);
    if (coverageDiff !== 0) return coverageDiff;
    for (const key of keys) {
      const diff = (b.mods[key] ?? 0) - (a.mods[key] ?? 0);
      if (diff !== 0) return diff;
    }
    return compareByNormalizedPrice(a, b);
  });
}

export function computePriceComparison(
  rankedOffers: TradeListingOffer[],
  defaults: SlotTradeDefaults,
  filter: SlotFilterConfig
): {
  kind:
    | "single-stat"
    | "priority-coverage"
    | "priority-tiebreak"
    | "priority-tied"
    | "score"
    | "score-tied"
    | "none";
  text: string;
  deltaEx: number | null;
  referenceName: string | null;
} {
  const effective = clampFilterToRequiredFloors(filter, defaults);
  const keys = preferredStatsForFilter(effective);
  const isScore = effective.rankingMode === "score";

  if ((!isScore && keys.length === 0) || rankedOffers.length === 0) {
    return { kind: "none", text: "", deltaEx: null, referenceName: null };
  }

  const top = rankedOffers[0]!;
  const priced = rankedOffers.filter((o) => o.normalizedPriceEx !== null);
  const cheapest =
    priced.length > 0
      ? priced.reduce((best, offer) =>
          (offer.normalizedPriceEx ?? Infinity) < (best.normalizedPriceEx ?? Infinity) ? offer : best
        )
      : null;

  if (keys.length > 1) {
    const count = priorityCoverage(top, keys);
    if (count === 0) {
      return {
        kind: "none",
        text: "None of these items have your preferred stats. Showing the lowest price first.",
        deltaEx: null,
        referenceName: null
      };
    }

    const amount =
      count === keys.length
        ? count === 2
          ? "both stats"
          : `all ${count} stats`
        : `${count} of your ${keys.length} preferred stats`;

    const next = rankedOffers[1];
    if (!next) {
      return {
        kind: "priority-coverage",
        text: `${top.name} has ${amount}.`,
        deltaEx: null,
        referenceName: null
      };
    }

    if (priorityCoverage(next, keys) < count) {
      if (top.normalizedPriceEx === null || cheapest?.normalizedPriceEx === null || !cheapest) {
        return {
          kind: "priority-coverage",
          text: `${top.name} has ${amount}.`,
          deltaEx: null,
          referenceName: null
        };
      }
      const extra = round2(top.normalizedPriceEx - cheapest.normalizedPriceEx);
      return {
        kind: "priority-coverage",
        text: extra
          ? `${top.name} has ${amount} for ${extra} ex more than ${cheapest.name}.`
          : `${top.name} has ${amount} at the lowest price.`,
        deltaEx: extra,
        referenceName: cheapest.name
      };
    }

    const deciding = keys.find((key) => (top.mods[key] ?? 0) !== (next.mods[key] ?? 0));
    if (!deciding) {
      return {
        kind: "priority-tied",
        text: "Your preferred stats are tied. The lower price wins.",
        deltaEx: 0,
        referenceName: next.name
      };
    }

    const statLabel = formatTradeStatLabel(deciding);
    if (top.normalizedPriceEx === null || next.normalizedPriceEx === null) {
      return {
        kind: "priority-tiebreak",
        text: `${statLabel} breaks the tie.`,
        deltaEx: null,
        referenceName: next.name
      };
    }
    const gap = round2(top.normalizedPriceEx - next.normalizedPriceEx);
    const comparison =
      gap > 0
        ? `costs ${gap} ex more than ${next.name}`
        : gap < 0
          ? `costs ${round2(-gap)} ex less than ${next.name}`
          : `costs the same as ${next.name}`;
    return {
      kind: "priority-tiebreak",
      text: `${statLabel} breaks the tie. ${top.name} ${comparison}.`,
      deltaEx: gap,
      referenceName: next.name
    };
  }

  const first = keys[0];
  if (!isScore && first && !(top.mods[first] ?? 0)) {
    return {
      kind: "none",
      text: `No matching item has ${formatTradeStatLabel(first)}. Showing the lowest price first.`,
      deltaEx: null,
      referenceName: null
    };
  }
  if (rankedOffers.length === 1 || !cheapest || top.normalizedPriceEx === null || cheapest.normalizedPriceEx === null) {
    return { kind: "none", text: "", deltaEx: null, referenceName: null };
  }

  if (isScore && rankedOffers.every((offer) => (offer.score ?? 0) === (top.score ?? 0))) {
    return {
      kind: "score-tied",
      text: "Items are tied on points. Showing the lowest price first.",
      deltaEx: 0,
      referenceName: cheapest.name
    };
  }

  const extra = round2(top.normalizedPriceEx - cheapest.normalizedPriceEx);
  if (extra === 0) {
    const benefit = isScore
      ? "the most points"
      : first
        ? formatTradeModValue(first, top.mods[first] ?? 0)
        : "the best roll";
    return {
      kind: isScore ? "score" : "single-stat",
      text: `${top.name} offers ${benefit} at the lowest price.`,
      deltaEx: 0,
      referenceName: cheapest.name
    };
  }

  const difference = isScore
    ? round2((top.score ?? 0) - (cheapest.score ?? 0))
    : first
      ? round2((top.mods[first] ?? 0) - (cheapest.mods[first] ?? 0))
      : 0;
  const benefit = isScore
    ? formatPointTotal(difference)
    : first
      ? formatTradeModValue(first, difference)
      : "";

  return {
    kind: isScore ? "score" : "single-stat",
    text: `Compared with ${cheapest.name}, ${top.name} gives you +${benefit} for ${extra} ex more.`,
    deltaEx: extra,
    referenceName: cheapest.name
  };
}
