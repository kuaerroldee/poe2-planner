import type { TRADE_PRICE_CURRENCIES, TRADE_STAT_KEYS } from "../../shared/constants";

export type TradePriceCurrency = (typeof TRADE_PRICE_CURRENCIES)[number];
export type TradeStatKey = (typeof TRADE_STAT_KEYS)[number];
export type TradeRankingMode = "" | "priorities" | "score";
export type TradeShowFirst = "price" | TradeStatKey;

export interface EconomyRatesSnapshot {
  league: string;
  fetchedAt: string;
  exaltedPerDivine: number | null;
  ratesInExalted: Record<string, number>;
  itemPricesInExalted: Record<string, number>;
}

export interface TradeCatalogStatEntry {
  id: string;
  text: string;
  type: string;
}

export interface TradeCatalogSnapshot {
  fetchedAt: string;
  leagues: string[];
  stats: TradeCatalogStatEntry[];
  itemBases: string[];
}

export interface CustomAffixFilter {
  statId: string;
  text: string;
  min: number | null;
  max?: number | null;
  fromTarget?: boolean;
}

export interface SlotFilterConfig {
  upgradeKey: string;
  maxPriceEx: number | null;
  maxPriceCurrency?: TradePriceCurrency;
  maxPriceAmount?: number | null;
  maxPriceEquivalent?: boolean;
  customAffixes?: CustomAffixFilter[];
  includeInPerson: boolean;
  minItemLevel: number;
  minOpenSockets: number;
  allowCorrupted: boolean;
  showFirst: TradeShowFirst;
  rankingMode: TradeRankingMode;
  priorities: TradeStatKey[];
  minScore: number;
  minStats: Partial<Record<TradeStatKey, number>>;
  weights: Partial<Record<TradeStatKey, number>>;
  watchEnabled: boolean;
}

export interface CreditedRuneDeficit {
  stat: TradeStatKey;
  amount: number;
  runeLabel: string;
}

export interface RuneCreditInfo {
  socketsUsed: number;
  creditedDeficits: CreditedRuneDeficit[];
}

export interface TradeListingOffer {
  id: string;
  name: string;
  baseType: string;
  itemLevel: number;
  corrupted: boolean;
  inPerson: boolean;
  seller: string;
  priceAmount: number | null;
  priceCurrency: string;
  normalizedPriceEx: number | null;
  openSockets: number;
  iconUrl: string | null;
  mods: Partial<Record<TradeStatKey, number>>;
  modLines: string[];
  pob2Text?: string;
  dpsDelta: number | null;
  ehpDelta: number | null;
  whisper: string;
  tradeUrl: string;
  runeCredit?: RuneCreditInfo | null;
  score?: number;
}

export interface PriceComparisonNote {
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
}

export interface SlotTradeDefaults {
  upgradeKey: string;
  slot: string;
  hint: string;
  statKeys: TradeStatKey[];
  requiredFloors: Partial<Record<TradeStatKey, number>>;
  samplePriorities: TradeStatKey[];
  supportsOpenSockets: boolean;
  isWeapon: boolean;
  uniqueName?: string | null;
  defaultFilter: SlotFilterConfig;
}

export interface TradeSearchQueryPayload {
  query: Record<string, unknown>;
  sort?: Record<string, "asc" | "desc">;
}

export interface RawSlotSearchResponse {
  searchId: string | null;
  tradeUrl: string | null;
  fetchedAt: string;
  offers: TradeListingOffer[];
  warnings: string[];
}

export interface SlotTradeSearchResult {
  upgradeKey: string;
  league: string;
  searchId: string | null;
  tradeUrl: string | null;
  fetchedAt: string;
  warnings: string[];
  offers: TradeListingOffer[];
  eligibleOffers: TradeListingOffer[];
  rankedOffers: TradeListingOffer[];
  cheapestEligibleEx: number | null;
  priceComparison: PriceComparisonNote;
}

export interface TradeCatalogStatus {
  fetchedAt: string | null;
  leagueCount: number;
  statCount: number;
  itemBaseCount: number;
  stale: boolean;
  error: string | null;
}

export interface TradeStatMeta {
  label: string;
  isPercent: boolean;
  defaultWeight: number;
  matchPatterns: RegExp[];
}

export const TRADE_STAT_META: Record<TradeStatKey, TradeStatMeta> = {
  fire: {
    label: "Fire resistance %",
    isPercent: true,
    defaultWeight: 1,
    matchPatterns: [/to fire resistance/i, /to all elemental resistances/i, /fire and .* resistances/i]
  },
  cold: {
    label: "Cold resistance %",
    isPercent: true,
    defaultWeight: 0.5,
    matchPatterns: [/to cold resistance/i, /to all elemental resistances/i, /cold and .* resistances/i]
  },
  lightning: {
    label: "Lightning resistance %",
    isPercent: true,
    defaultWeight: 0.5,
    matchPatterns: [/to lightning resistance/i, /to all elemental resistances/i, /lightning and .* resistances/i]
  },
  chaos: {
    label: "Chaos resistance %",
    isPercent: true,
    defaultWeight: 1,
    matchPatterns: [/to chaos resistance/i]
  },
  str: {
    label: "Strength",
    isPercent: false,
    defaultWeight: 1,
    matchPatterns: [/to strength/i, /to all attributes/i]
  },
  dex: {
    label: "Dexterity",
    isPercent: false,
    defaultWeight: 1,
    matchPatterns: [/to dexterity/i, /to all attributes/i]
  },
  int: {
    label: "Intelligence",
    isPercent: false,
    defaultWeight: 1,
    matchPatterns: [/to intelligence/i, /to all attributes/i]
  },
  spirit: {
    label: "Spirit",
    isPercent: false,
    defaultWeight: 2,
    matchPatterns: [/to (?:maximum )?spirit/i]
  },
  life: {
    label: "Life",
    isPercent: false,
    defaultWeight: 0.5,
    matchPatterns: [/to maximum life/i]
  },
  es: {
    label: "Energy Shield",
    isPercent: false,
    defaultWeight: 0.5,
    matchPatterns: [/to maximum energy shield/i]
  },
  evasion: {
    label: "Evasion",
    isPercent: false,
    defaultWeight: 0.1,
    matchPatterns: [/to evasion rating/i]
  },
  physical: {
    label: "Physical DPS",
    isPercent: false,
    defaultWeight: 0.5,
    matchPatterns: [/adds # to # physical damage/i, /increased physical damage/i]
  },
  speed: {
    label: "Attack speed %",
    isPercent: true,
    defaultWeight: 2,
    matchPatterns: [/increased attack speed/i]
  },
  crit: {
    label: "Crit chance %",
    isPercent: true,
    defaultWeight: 1,
    matchPatterns: [/increased critical hit chance/i, /critical hit chance/i]
  },
  multiplier: {
    label: "Crit damage %",
    isPercent: true,
    defaultWeight: 1,
    matchPatterns: [/increased critical damage bonus/i, /critical damage bonus/i]
  },
  recoup: {
    label: "Life recoup %",
    isPercent: true,
    defaultWeight: 2,
    matchPatterns: [/of damage taken recouped as life/i]
  }
};
