import { extractOverlayItemStats } from "../pob/diff/stats";
import { buildOfferRawText } from "../pob/overlay";
import { normalizeCurrencyKey } from "../trade/client";
import { computeWeightedScore, currencyShortLabel, matching, resolveMaxPriceEx } from "../trade/scoring";
import type { EconomyRatesSnapshot, SlotFilterConfig, SlotTradeDefaults, TradeListingOffer } from "../trade/types";

export function eligibleLiveOffer(
  offer: TradeListingOffer,
  defaults: SlotTradeDefaults,
  filter: SlotFilterConfig,
  rates: EconomyRatesSnapshot | null = null
): TradeListingOffer | null {
  const currency = filter.maxPriceCurrency ?? "exalted";
  const amount = currency === "exalted" ? filter.maxPriceEx : (filter.maxPriceAmount ?? null);
  const equivalent = filter.maxPriceEquivalent !== false;
  if (amount === null || !Number.isFinite(amount) || amount <= 0) return null;
  if (equivalent) {
    const capEx = resolveMaxPriceEx(filter, rates);
    if (capEx !== null) {
      if (offer.normalizedPriceEx === null || offer.normalizedPriceEx >= capEx) return null;
    } else if (currency !== "exalted") {
      if (
        normalizeCurrencyKey(offer.priceCurrency) !== currency ||
        offer.priceAmount === null ||
        offer.priceAmount >= amount
      ) {
        return null;
      }
    } else {
      return null;
    }
  } else if (
    normalizeCurrencyKey(offer.priceCurrency) !== currency ||
    offer.priceAmount === null ||
    offer.priceAmount >= amount
  ) {
    return null;
  }
  const [eligible] = matching([offer], defaults, filter, rates);
  if (!eligible) return null;
  const score = computeWeightedScore(eligible, defaults, filter);
  return score > filter.minScore ? { ...eligible, score } : null;
}

const STAT_CHANGES = [
  ["life", "Life", ""], ["energyShield", "Energy Shield", ""], ["spirit", "Spirit", ""],
  ["fireResist", "Fire resistance", "%"], ["coldResist", "Cold resistance", "%"],
  ["lightningResist", "Lightning resistance", "%"], ["chaosResist", "Chaos resistance", "%"],
  ["str", "Strength", ""], ["dex", "Dexterity", ""], ["int", "Intelligence", ""]
] as const;

export function estimateAlertStatChanges(equippedText: string | undefined, offer: TradeListingOffer): string[] {
  const equipped = extractOverlayItemStats(equippedText ?? "");
  const candidate = extractOverlayItemStats(buildOfferRawText(offer));
  return STAT_CHANGES.flatMap(([key, label, unit]) => {
    const delta = candidate[key] - equipped[key];
    return delta ? [`${delta > 0 ? "+" : ""}${delta}${unit} ${label}`] : [];
  });
}

export function formatDiscordAlert(slotLabel: string, offer: TradeListingOffer, statChanges: string[] = []) {
  const priceLabel =
    offer.normalizedPriceEx !== null
      ? `${offer.normalizedPriceEx} ex`
      : offer.priceAmount !== null && offer.priceCurrency
        ? `${offer.priceAmount} ${currencyShortLabel(offer.priceCurrency)}`
        : "Unpriced";
  const fields = [
    { name: "Normalized price", value: priceLabel, inline: true },
    { name: "Trade method", value: offer.inPerson ? "In Person" : "Instant Buyout", inline: true },
    { name: "Upgrade score", value: `${offer.score} points (estimated)`, inline: true }
  ];
  if (offer.dpsDelta !== null) {
    fields.push({ name: "DPS change", value: String(offer.dpsDelta), inline: true });
  }
  if (offer.ehpDelta !== null) {
    fields.push({ name: "EHP change", value: String(offer.ehpDelta), inline: true });
  }
  if (statChanges.length) {
    fields.push({ name: "Item stat changes (estimated)", value: statChanges.join("\n").slice(0, 1024), inline: false });
  }
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      title: `${slotLabel} · ${offer.name}`.slice(0, 256),
      url: offer.tradeUrl,
      description: (offer.modLines.join("\n") || offer.baseType).slice(0, 4096),
      fields
    }]
  };
}
