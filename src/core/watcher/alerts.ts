import { computeWeightedScore, matching } from "../trade/scoring";
import type { SlotFilterConfig, SlotTradeDefaults, TradeListingOffer } from "../trade/types";

export function eligibleLiveOffer(
  offer: TradeListingOffer, defaults: SlotTradeDefaults, filter: SlotFilterConfig
): TradeListingOffer | null {
  if (filter.maxPriceEx === null || offer.normalizedPriceEx === null ||
      offer.normalizedPriceEx >= filter.maxPriceEx) return null;
  const [eligible] = matching([offer], defaults, filter);
  if (!eligible) return null;
  const score = computeWeightedScore(eligible, defaults, filter);
  return score > filter.minScore ? { ...eligible, score } : null;
}

export function formatDiscordAlert(slotLabel: string, offer: TradeListingOffer) {
  const fields = [
    { name: "Normalized price", value: `${offer.normalizedPriceEx} ex`, inline: true },
    { name: "Trade method", value: offer.inPerson ? "In Person" : "Instant Buyout", inline: true },
    { name: "Upgrade score", value: `${offer.score} points (estimated)`, inline: true }
  ];
  if (offer.dpsDelta !== null) {
    fields.push({ name: "DPS change", value: String(offer.dpsDelta), inline: true });
  }
  if (offer.ehpDelta !== null) {
    fields.push({ name: "EHP change", value: String(offer.ehpDelta), inline: true });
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
