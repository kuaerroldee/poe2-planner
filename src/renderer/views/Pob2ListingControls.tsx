import { useEffect, useRef, useState } from "react";
import { buildOfferRawText } from "../../core/pob/overlay";
import type { TradeListingOffer } from "../../core/trade/types";
import type { Pob2Deltas, VerifyFinalistsResult } from "../../shared/pob2-verifier-api";
import { Icon } from "../icons";

export type VerifyListingSlot = (snapshotId: string, key: string) => Promise<VerifyFinalistsResult>;

const STAT_LABELS: Array<[keyof Pob2Deltas, string, string]> = [
  ["dps", "Damage", " DPS"], ["ehp", "Effective health", " EHP"], ["fire", "Fire resistance", "%"],
  ["cold", "Cold resistance", "%"], ["lightning", "Lightning resistance", "%"], ["chaos", "Chaos resistance", "%"],
  ["str", "Strength", ""], ["dex", "Dexterity", ""], ["int", "Intelligence", ""], ["spirit", "Spirit", ""]
];

export const formatVerifiedChange = (value: number, unit: string) =>
  `${value > 0 ? "+" : ""}${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}${unit}`;

export function VerifiedListingChanges({ deltas }: { deltas: Pob2Deltas }) {
  return <dl className="fields">
    {STAT_LABELS.map(([key, label, unit]) => (
      <div key={key}>
        <dt>{label}</dt><dd>{formatVerifiedChange(deltas[key], unit)}</dd>
      </div>
    ))}
  </dl>;
}

export function CopyPob2ItemButton({ offer }: { offer: TradeListingOffer }) {
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    setCopy("idle");
    return () => clearTimeout(timeout.current);
  }, [offer.id, offer.pob2Text]);
  async function copyItem() {
    clearTimeout(timeout.current);
    try {
      await navigator.clipboard.writeText(offer.pob2Text ?? buildOfferRawText(offer));
      setCopy("done");
      timeout.current = setTimeout(() => setCopy("idle"), 1800);
    } catch {
      setCopy("failed");
    }
  }
  return (
    <>
      <button type="button" className="btn btn-sm" onClick={() => void copyItem()}>
        <Icon name={copy === "done" ? "check" : "copy"} />
        {copy === "done" ? "Item copied for PoB2" : "Copy Item for PoB2"}
      </button>
      {copy === "failed" ? <span className="field-hint" role="status">Could not copy the item.</span> : null}
    </>
  );
}
