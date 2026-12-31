import type { ParsedPob2Build } from "../../core/pob/types";
import type { EconomyRatesSnapshot, TradeSearchQueryPayload } from "../../core/trade/types";
import type { WatchTarget } from "../../core/watcher/watcher";
import type { LiveAlertScope } from "./live-store";

export interface SlotWatch extends WatchTarget, LiveAlertScope {
  payload: TradeSearchQueryPayload;
  rates: EconomyRatesSnapshot | null;
}

export function snapshotSlotText(snapshot: Pick<ParsedPob2Build, "items" | "jewels">, key: string) {
  if (key.startsWith("jewel:")) {
    return snapshot.jewels.find((jewel) => `jewel:${jewel.nodeId}` === key)?.rawText;
  }
  return snapshot.items.find((item) => `gear:${item.slot}` === key)?.rawText;
}
