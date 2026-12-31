import { isSafePoeCdnUrl } from "../shared/constants";
import concentratedLiquidSuffering from "./assets/items/concentrated-liquid-suffering.png";
import dilutedLiquidIre from "./assets/items/diluted-liquid-ire.png";
import emerald from "./assets/items/emerald.png";
import greaterJewellersOrb from "./assets/items/greater-jewellers-orb.png";
import honedDagger from "./assets/items/honed-dagger.png";
import liquidParanoia from "./assets/items/liquid-paranoia.png";
import prismaticRing from "./assets/items/prismatic-ring.png";
import rapidAttacksI from "./assets/items/rapid-attacks-i.png";
import rubyRing from "./assets/items/ruby-ring.png";
import sleekJacket from "./assets/items/sleek-jacket.png";
import solarAmulet from "./assets/items/solar-amulet.png";
import subterfugeMask from "./assets/items/subterfuge-mask.png";

const LOCAL_ICON_BY_NAME: Record<string, { src: string; variant: "" | "tall" | "notable" }> = {
  "ruby ring": { src: rubyRing, variant: "" },
  "prismatic ring": { src: prismaticRing, variant: "" },
  "subterfuge mask": { src: subterfugeMask, variant: "notable" },
  "rapid attacks i": { src: rapidAttacksI, variant: "" },
  "honed dagger": { src: honedDagger, variant: "tall" },
  "solar amulet": { src: solarAmulet, variant: "" },
  "sleek jacket": { src: sleekJacket, variant: "tall" },
  emerald: { src: emerald, variant: "" },
  "greater jeweller's orb": { src: greaterJewellersOrb, variant: "" },
  "diluted liquid ire": { src: dilutedLiquidIre, variant: "" },
  "concentrated liquid suffering": { src: concentratedLiquidSuffering, variant: "" },
  "liquid paranoia": { src: liquidParanoia, variant: "" }
};

export interface ResolvedItemArt {
  src: string;
  className: string;
}

export function resolveItemArt(
  baseOrName: string | undefined,
  liveIconUrl?: string | null
): ResolvedItemArt | null {
  if (liveIconUrl && isSafePoeCdnUrl(liveIconUrl)) {
    const localMatch = baseOrName ? LOCAL_ICON_BY_NAME[baseOrName.trim().toLowerCase()] : undefined;
    const variant = localMatch?.variant ?? "";
    return {
      src: liveIconUrl,
      className: variant ? `art ${variant}` : "art"
    };
  }
  if (!baseOrName) return null;
  const entry = LOCAL_ICON_BY_NAME[baseOrName.trim().toLowerCase()];
  if (!entry) return null;
  return {
    src: entry.src,
    className: entry.variant ? `art ${entry.variant}` : "art"
  };
}
