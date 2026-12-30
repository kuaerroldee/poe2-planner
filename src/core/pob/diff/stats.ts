import type {
  BuildStateData,
  HardDeficit,
  MilestoneBundleDefinition
} from "../plan-types";

export interface StatContribution {
  fireResist: number;
  coldResist: number;
  lightningResist: number;
  chaosResist: number;
  str: number;
  dex: number;
  int: number;
  spirit: number;
}

const ELEMENTAL_CAP = 75;

function zeroStats(): StatContribution {
  return {
    fireResist: 0,
    coldResist: 0,
    lightningResist: 0,
    chaosResist: 0,
    str: 0,
    dex: 0,
    int: 0,
    spirit: 0
  };
}

function addRuneAliasContribution(line: string, stats: StatContribution): void {
  const lower = line.toLowerCase();
  if (lower.includes("%") || /\+\d+\s+to\b/i.test(line)) {
    // Explicit stat line is already handled by numeric regexes below.
    return;
  }
  if (lower.includes("desert rune")) stats.fireResist += 12;
  if (lower.includes("glacial rune")) stats.coldResist += 12;
  if (lower.includes("storm rune")) stats.lightningResist += 12;
  if (lower.includes("soul core of azcapa")) stats.spirit += 15;
}

export function extractStatContribution(rawText: string): StatContribution {
  const stats = zeroStats();
  if (!rawText) return stats;

  const lines = rawText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/\{[^}]+\}/g, " ").trim();
    if (!line || line.startsWith("--------")) continue;

    let matchedNumeric = false;
    const addMatch = (regex: RegExp, apply: (value: number) => void) => {
      const m = regex.exec(line);
      if (m) {
        const value = Number(m[1]);
        if (Number.isFinite(value)) {
          apply(value);
          matchedNumeric = true;
        }
      }
    };

    addMatch(/([+-]?\d+)\s*%\s+to\s+Fire\s+Resistance/i, (v) => {
      stats.fireResist += v;
    });
    addMatch(/([+-]?\d+)\s*%\s+to\s+Cold\s+Resistance/i, (v) => {
      stats.coldResist += v;
    });
    addMatch(/([+-]?\d+)\s*%\s+to\s+Lightning\s+Resistance/i, (v) => {
      stats.lightningResist += v;
    });
    addMatch(/([+-]?\d+)\s*%\s+to\s+Chaos\s+Resistance/i, (v) => {
      stats.chaosResist += v;
    });
    addMatch(/([+-]?\d+)\s*%\s+to\s+all\s+Elemental\s+Resistances/i, (v) => {
      stats.fireResist += v;
      stats.coldResist += v;
      stats.lightningResist += v;
    });
    addMatch(/([+-]?\d+)\s+to\s+Strength\b/i, (v) => {
      stats.str += v;
    });
    addMatch(/([+-]?\d+)\s+to\s+Dexterity\b/i, (v) => {
      stats.dex += v;
    });
    addMatch(/([+-]?\d+)\s+to\s+Intelligence\b/i, (v) => {
      stats.int += v;
    });
    addMatch(/([+-]?\d+)\s+to\s+all\s+Attributes\b/i, (v) => {
      stats.str += v;
      stats.dex += v;
      stats.int += v;
    });
    addMatch(/([+-]?\d+)\s+to\s+(?:maximum\s+)?Spirit\b/i, (v) => {
      stats.spirit += v;
    });

    if (!matchedNumeric) {
      addRuneAliasContribution(line, stats);
    }
  }

  return stats;
}

function getBundleMaxPrereq(
  bundles: MilestoneBundleDefinition[],
  key: keyof MilestoneBundleDefinition["prerequisites"]
): number {
  let max = 0;
  for (const bundle of bundles) {
    const val = bundle.prerequisites[key];
    if (typeof val === "number" && Number.isFinite(val) && val > max) {
      max = val;
    }
  }
  return max;
}

export function computeHardDeficits(
  snapshot: BuildStateData,
  targetBuild: BuildStateData,
  incompleteBundles: MilestoneBundleDefinition[]
): HardDeficit[] {
  const deficits: HardDeficit[] = [];
  const snapRes = snapshot.vitals.resistances;
  const targetRes = targetBuild.vitals.resistances;
  const snapAttr = snapshot.vitals.attributes;
  const targetAttr = targetBuild.vitals.attributes;
  const snapSpirit = snapshot.vitals.spirit;
  const targetSpirit = targetBuild.vitals.spirit;

  const pushIfBelow = (
    id: string,
    kind: HardDeficit["kind"],
    label: string,
    current: number,
    required: number,
    unit = ""
  ) => {
    if (required > 0 && current < required) {
      const missing = required - current;
      deficits.push({
        id,
        kind,
        label,
        current,
        required,
        missing,
        summary: `${label} ${current}${unit}/${required}${unit} (need +${missing}${unit})`
      });
    }
  };

  pushIfBelow(
    "resist-fire",
    "resistance",
    "Fire Resistance",
    snapRes.fire,
    Math.max(ELEMENTAL_CAP, getBundleMaxPrereq(incompleteBundles, "minFireResist")),
    "%"
  );
  pushIfBelow(
    "resist-cold",
    "resistance",
    "Cold Resistance",
    snapRes.cold,
    Math.max(ELEMENTAL_CAP, getBundleMaxPrereq(incompleteBundles, "minColdResist")),
    "%"
  );
  pushIfBelow(
    "resist-lightning",
    "resistance",
    "Lightning Resistance",
    snapRes.lightning,
    Math.max(ELEMENTAL_CAP, getBundleMaxPrereq(incompleteBundles, "minLightningResist")),
    "%"
  );

  const chaosFloor = Math.max(
    targetRes.chaos > 0 ? Math.min(targetRes.chaos, ELEMENTAL_CAP) : 0,
    getBundleMaxPrereq(incompleteBundles, "minChaosResist")
  );
  pushIfBelow("resist-chaos", "resistance", "Chaos Resistance", snapRes.chaos, chaosFloor, "%");

  pushIfBelow(
    "attr-str",
    "attribute",
    "Strength",
    snapAttr.str,
    Math.max(snapAttr.strReq, targetAttr.strReq, getBundleMaxPrereq(incompleteBundles, "minStr"))
  );
  pushIfBelow(
    "attr-dex",
    "attribute",
    "Dexterity",
    snapAttr.dex,
    Math.max(snapAttr.dexReq, targetAttr.dexReq, getBundleMaxPrereq(incompleteBundles, "minDex"))
  );
  pushIfBelow(
    "attr-int",
    "attribute",
    "Intelligence",
    snapAttr.int,
    Math.max(snapAttr.intReq, targetAttr.intReq, getBundleMaxPrereq(incompleteBundles, "minInt"))
  );

  const spiritFloor = Math.max(
    targetSpirit.total,
    getBundleMaxPrereq(incompleteBundles, "minSpirit")
  );
  if (snapSpirit.unreserved < 0) {
    const required = Math.max(spiritFloor, snapSpirit.total + Math.abs(snapSpirit.unreserved));
    deficits.push({
      id: "spirit",
      kind: "spirit",
      label: "Spirit",
      current: snapSpirit.total,
      required,
      missing: required - snapSpirit.total,
      summary: `Spirit unreserved ${snapSpirit.unreserved} (need +${Math.abs(snapSpirit.unreserved)})`
    });
  } else {
    pushIfBelow("spirit", "spirit", "Spirit", snapSpirit.total, spiritFloor);
  }

  return deficits;
}

const DEFICIT_STAT_KEY: Record<string, keyof StatContribution> = {
  "Fire Resistance": "fireResist",
  "Cold Resistance": "coldResist",
  "Lightning Resistance": "lightningResist",
  "Chaos Resistance": "chaosResist",
  Strength: "str",
  Dexterity: "dex",
  Intelligence: "int",
  Spirit: "spirit"
};

export function matchAddressedDeficits(
  targetRawText: string,
  currentRawText: string,
  hardDeficits: HardDeficit[]
): string[] {
  if (hardDeficits.length === 0) return [];
  const targetStats = extractStatContribution(targetRawText);
  const currentStats = extractStatContribution(currentRawText);
  const addressed: string[] = [];

  for (const deficit of hardDeficits) {
    const statKey = DEFICIT_STAT_KEY[deficit.label];
    if (!statKey) continue;
    if (targetStats[statKey] > currentStats[statKey]) {
      addressed.push(deficit.label);
    }
  }

  return addressed;
}
