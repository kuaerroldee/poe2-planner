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

export interface OverlayItemStats extends StatContribution {
  life: number;
  energyShield: number;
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
  // Skip lines with explicit stat payloads (numeric stats parsed above, or payloads like "Adds N").
  if (
    lower.includes("%") ||
    /\+\d+\s+to\b/i.test(line) ||
    line.includes(":") ||
    /\badds\s+\d+/i.test(line)
  ) {
    return;
  }
  if (lower.includes("desert rune")) stats.fireResist += 12;
  if (lower.includes("glacial rune")) stats.coldResist += 12;
  if (lower.includes("storm rune")) stats.lightningResist += 12;
  if (lower.includes("soul core of azcapa")) stats.spirit += 15;
}

function applyResistanceByName(name: string, value: number, stats: StatContribution): boolean {
  const lower = name.toLowerCase();
  if (lower === "fire") {
    stats.fireResist += value;
    return true;
  }
  if (lower === "cold") {
    stats.coldResist += value;
    return true;
  }
  if (lower === "lightning") {
    stats.lightningResist += value;
    return true;
  }
  if (lower === "chaos") {
    stats.chaosResist += value;
    return true;
  }
  return false;
}

function applyAttributeByName(name: string, value: number, stats: StatContribution): boolean {
  const lower = name.toLowerCase();
  if (lower === "strength") {
    stats.str += value;
    return true;
  }
  if (lower === "dexterity") {
    stats.dex += value;
    return true;
  }
  if (lower === "intelligence") {
    stats.int += value;
    return true;
  }
  return false;
}

export function extractOverlayItemStats(rawText: string): OverlayItemStats {
  const stats: OverlayItemStats = { ...zeroStats(), life: 0, energyShield: 0 };
  if (!rawText) return stats;

  let baseSpiritProperty = 0;
  let explicitSpirit = 0;
  const lines = rawText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/\{[^}]+\}/g, " ").trim();
    if (!line || line.startsWith("--------")) continue;

    // Item property header "Spirit: 52" (augmented total in PoE 2).
    const spiritPropMatch = /^Spirit:\s*(\d+)/i.exec(line);
    if (spiritPropMatch) {
      const value = Number(spiritPropMatch[1]);
      if (Number.isFinite(value) && value > baseSpiritProperty) {
        baseSpiritProperty = value;
      }
      continue;
    }

    let matchedNumeric = false;
    const addMatch = (regex: RegExp, apply: (value: number, m: RegExpExecArray) => void) => {
      const m = regex.exec(line);
      if (m) {
        const value = Number(m[1]);
        if (Number.isFinite(value)) {
          apply(value, m);
          matchedNumeric = true;
        }
      }
    };

    // Dual-element resistance (e.g. "+12% to Fire and Cold Resistances")
    const dualResMatch = /([+-]?\d+)\s*%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+and\s+(Fire|Cold|Lightning|Chaos)\s+Resistances/i.exec(
      line
    );
    if (dualResMatch) {
      const value = Number(dualResMatch[1]);
      if (Number.isFinite(value)) {
        applyResistanceByName(dualResMatch[2]!, value, stats);
        applyResistanceByName(dualResMatch[3]!, value, stats);
        matchedNumeric = true;
      }
    } else {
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
    }

    // Dual attributes (e.g. "+14 to Strength and Intelligence")
    const dualAttrMatch = /([+-]?\d+)\s+to\s+(Strength|Dexterity|Intelligence)\s+and\s+(Strength|Dexterity|Intelligence)\b/i.exec(
      line
    );
    if (dualAttrMatch) {
      const value = Number(dualAttrMatch[1]);
      if (Number.isFinite(value)) {
        applyAttributeByName(dualAttrMatch[2]!, value, stats);
        applyAttributeByName(dualAttrMatch[3]!, value, stats);
        matchedNumeric = true;
      }
    } else {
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
    }

    addMatch(/([+-]?\d+)\s+to\s+(?:maximum\s+)?Spirit\b/i, (v) => {
      explicitSpirit += v;
    });
    addMatch(/([+-]?\d+)\s+to\s+maximum\s+Life\b/i, (v) => {
      stats.life += v;
    });
    addMatch(/([+-]?\d+)\s+to\s+maximum\s+Energy\s+Shield\b/i, (v) => {
      stats.energyShield += v;
    });

    if (!matchedNumeric) {
      const beforeRuneSpirit = stats.spirit;
      addRuneAliasContribution(line, stats);
      if (stats.spirit !== beforeRuneSpirit) {
        explicitSpirit += stats.spirit - beforeRuneSpirit;
        stats.spirit = beforeRuneSpirit;
      }
    }
  }

  stats.spirit = Math.max(baseSpiritProperty, explicitSpirit);
  return stats;
}

export function extractStatContribution(rawText: string): StatContribution {
  const { life: _life, energyShield: _energyShield, ...rest } = extractOverlayItemStats(rawText);
  return rest;
}

function getBundleMaxPrereq(
  bundles: MilestoneBundleDefinition[],
  key: keyof MilestoneBundleDefinition["prerequisites"]
): number | undefined {
  let max: number | undefined;
  for (const bundle of bundles) {
    const val = bundle.prerequisites[key];
    if (typeof val === "number" && Number.isFinite(val)) {
      if (max === undefined || val > max) {
        max = val;
      }
    }
  }
  return max;
}

function maxOptionalFloor(base: number | undefined, extra: number | undefined): number | undefined {
  if (base === undefined) return extra;
  if (extra === undefined) return base;
  return Math.max(base, extra);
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
    required: number | undefined,
    unit = ""
  ) => {
    if (required !== undefined && current < required) {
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
    maxOptionalFloor(ELEMENTAL_CAP, getBundleMaxPrereq(incompleteBundles, "minFireResist")),
    "%"
  );
  pushIfBelow(
    "resist-cold",
    "resistance",
    "Cold Resistance",
    snapRes.cold,
    maxOptionalFloor(ELEMENTAL_CAP, getBundleMaxPrereq(incompleteBundles, "minColdResist")),
    "%"
  );
  pushIfBelow(
    "resist-lightning",
    "resistance",
    "Lightning Resistance",
    snapRes.lightning,
    maxOptionalFloor(ELEMENTAL_CAP, getBundleMaxPrereq(incompleteBundles, "minLightningResist")),
    "%"
  );

  const baseChaosFloor = targetRes.chaos > 0 ? Math.min(targetRes.chaos, ELEMENTAL_CAP) : undefined;
  const chaosFloor = maxOptionalFloor(
    baseChaosFloor,
    getBundleMaxPrereq(incompleteBundles, "minChaosResist")
  );
  pushIfBelow("resist-chaos", "resistance", "Chaos Resistance", snapRes.chaos, chaosFloor, "%");

  pushIfBelow(
    "attr-str",
    "attribute",
    "Strength",
    snapAttr.str,
    maxOptionalFloor(
      Math.max(snapAttr.strReq, targetAttr.strReq) || undefined,
      getBundleMaxPrereq(incompleteBundles, "minStr")
    )
  );
  pushIfBelow(
    "attr-dex",
    "attribute",
    "Dexterity",
    snapAttr.dex,
    maxOptionalFloor(
      Math.max(snapAttr.dexReq, targetAttr.dexReq) || undefined,
      getBundleMaxPrereq(incompleteBundles, "minDex")
    )
  );
  pushIfBelow(
    "attr-int",
    "attribute",
    "Intelligence",
    snapAttr.int,
    maxOptionalFloor(
      Math.max(snapAttr.intReq, targetAttr.intReq) || undefined,
      getBundleMaxPrereq(incompleteBundles, "minInt")
    )
  );

  const spiritFloor = maxOptionalFloor(
    targetSpirit.total > 0 ? targetSpirit.total : undefined,
    getBundleMaxPrereq(incompleteBundles, "minSpirit")
  );
  if (snapSpirit.unreserved < 0) {
    const required = Math.max(
      spiritFloor ?? 0,
      snapSpirit.total + Math.abs(snapSpirit.unreserved)
    );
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
  "resist-fire": "fireResist",
  "resist-cold": "coldResist",
  "resist-lightning": "lightningResist",
  "resist-chaos": "chaosResist",
  "attr-str": "str",
  "attr-dex": "dex",
  "attr-int": "int",
  spirit: "spirit"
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
    const statKey = DEFICIT_STAT_KEY[deficit.id];
    if (!statKey) continue;
    if (targetStats[statKey] > currentStats[statKey]) {
      addressed.push(deficit.label);
    }
  }

  return addressed;
}
