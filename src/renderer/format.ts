import type { Pob2Attributes, Pob2Resistances, Pob2Spirit } from "../core/pob/types";

export type StatTone = "normal" | "caution" | "deficit";

export interface VitalDisplayEntry {
  label: string;
  valueText: string;
  tone: StatTone;
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const abs = Math.abs(value);
  if (Math.round(abs) >= 1_000_000 || abs / 1_000 >= 999.95) {
    return `${(value / 1_000_000).toFixed(2)}M`;
  }
  if (Math.round(abs) >= 1_000) {
    return `${(value / 1_000).toFixed(1)}k`;
  }
  return String(Math.round(value));
}

export function formatSnapshotAge(importedAtIso: string | null, now: Date): string {
  if (!importedAtIso) return "No Snapshot yet";
  const importedMs = Date.parse(importedAtIso);
  if (Number.isNaN(importedMs)) return "Snapshot unknown";
  const diffSeconds = Math.max(0, Math.floor((now.getTime() - importedMs) / 1000));
  if (diffSeconds < 60) return "Snapshot just now";
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `Snapshot ${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `Snapshot ${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `Snapshot ${diffDays}d ago`;
}

export function classifyResistances(res: Pob2Resistances): VitalDisplayEntry[] {
  const specs: Array<{ label: string; value: number; cap: number; hard: boolean }> = [
    { label: "Fire", value: res.fire, cap: 75, hard: true },
    { label: "Cold", value: res.cold, cap: 75, hard: true },
    { label: "Light", value: res.lightning, cap: 75, hard: true },
    { label: "Chaos", value: res.chaos, cap: 50, hard: false }
  ];

  return specs.map(({ label, value, cap, hard }) => {
    const gap = value - cap;
    if (gap < 0) {
      return {
        label,
        valueText: `${value}% (${gap}%)`,
        tone: hard ? "deficit" : "caution"
      };
    }
    return {
      label,
      valueText: `${value}%`,
      tone: "normal"
    };
  });
}

export function classifyAttributes(attrs: Pob2Attributes): VitalDisplayEntry[] {
  const specs: Array<{ label: string; value: number; req: number }> = [
    { label: "Str", value: attrs.str, req: attrs.strReq },
    { label: "Dex", value: attrs.dex, req: attrs.dexReq },
    { label: "Int", value: attrs.int, req: attrs.intReq }
  ];

  return specs.map(({ label, value, req }) => ({
    label,
    valueText: value < req ? `${value}/${req}` : String(value),
    tone: value < req ? "deficit" : "normal"
  }));
}

export function classifySpirit(spirit: Pob2Spirit): VitalDisplayEntry[] {
  return [
    {
      label: "Total",
      valueText: String(spirit.total),
      tone: "normal"
    },
    {
      label: "Free",
      valueText: String(spirit.unreserved),
      tone: spirit.unreserved < 0 ? "deficit" : "normal"
    }
  ];
}
