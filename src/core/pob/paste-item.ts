export type PasteItemParseErrorCode =
  | "EMPTY_INPUT"
  | "UNRECOGNIZED_ITEM"
  | "UNIDENTIFIED_ITEM";

export interface PasteItemParseError {
  code: PasteItemParseErrorCode;
  message: string;
}

export interface ParsedPastedItem {
  itemClass: string;
  rarity: string;
  name: string;
  baseType: string;
  itemLevel: number;
  corrupted: boolean;
  totalSockets: number;
  openSockets: number;
  implicits: string[];
  explicits: string[];
  runeLines: string[];
  enchantLines: string[];
  inferredSlots: string[];
  isJewel: boolean;
  rawText: string;
}

export type ParsePastedItemResult =
  | { ok: true; item: ParsedPastedItem }
  | { ok: false; error: PasteItemParseError };

const ITEM_CLASS_SLOTS: ReadonlyArray<{ match: RegExp; slots: string[]; isJewel?: boolean }> = [
  { match: /^jewels?$/i, slots: [], isJewel: true },
  { match: /^body armours?$/i, slots: ["Body Armour"] },
  { match: /^helmets?$/i, slots: ["Helmet"] },
  { match: /^gloves?$/i, slots: ["Gloves"] },
  { match: /^boots?$/i, slots: ["Boots"] },
  { match: /^belts?$/i, slots: ["Belt"] },
  { match: /^amulets?$/i, slots: ["Amulet"] },
  { match: /^rings?$/i, slots: ["Ring 1", "Ring 2"] },
  { match: /^(?:shields?|bucklers?|focus(?:es)?|quivers?)$/i, slots: ["Weapon 2"] },
  { match: /^charms?$/i, slots: ["Charm 1", "Charm 2", "Charm 3"] },
  { match: /\bflasks?$/i, slots: ["Flask 1", "Flask 2"] },
  {
    match:
      /^(?:daggers?|wands?|sceptres?|claws?|one hand (?:swords?|axes?|maces?)|two hand (?:swords?|axes?|maces?)|bows?|crossbows?|staves|quarterstaves|spears?|flails?|warstaves?)$/i,
    slots: ["Weapon 1", "Weapon 2"]
  }
];

const BASE_TYPE_SLOT_FALLBACKS: ReadonlyArray<{ match: RegExp; slots: string[]; isJewel?: boolean }> = [
  { match: /\bring\b/i, slots: ["Ring 1", "Ring 2"] },
  { match: /\bamulet\b/i, slots: ["Amulet"] },
  { match: /\bbelt\b|\bsash\b/i, slots: ["Belt"] },
  { match: /\bcharm\b/i, slots: ["Charm 1", "Charm 2", "Charm 3"] },
  { match: /\bflask\b/i, slots: ["Flask 1", "Flask 2"] },
  { match: /\b(?:emerald|ruby|sapphire|diamond|time-lost)\b/i, slots: [], isJewel: true },
  { match: /\b(?:shield|buckler|focus|quiver)\b/i, slots: ["Weapon 2"] },
  { match: /\b(?:jacket|armour|coat|vest|raiment|robe|cuirass|plate|brigandine|mantle|garb)\b/i, slots: ["Body Armour"] },
  { match: /\b(?:helmet|helm|crown|cap|mask|circlet|hood|tiara|greathelm)\b/i, slots: ["Helmet"] },
  { match: /\b(?:gloves?|gauntlets?|mitts?|wraps?|bracers?)\b/i, slots: ["Gloves"] },
  { match: /\b(?:boots?|greaves?|shoes?|sandals?|slippers?|sabatons?)\b/i, slots: ["Boots"] },
  { match: /\b(?:dagger|wand|sceptre|sword|axe|mace|bow|crossbow|staff|quarterstaff|spear|flail)\b/i, slots: ["Weapon 1", "Weapon 2"] }
];

const PROPERTY_KEEP_RE = /^(?:Spirit|Armour|Evasion(?: Rating)?|Energy Shield|Physical Damage):\s*(.+)$/i;
const METADATA_SKIP_RE =
  /^(?:Item Class:|Rarity:|Requirements:|Level:|Str:|Dex:|Int:|Strength:|Dexterity:|Intelligence:|Quality:|Block chance:|Critical Hit Chance:|Attacks per Second:|Weapon Range:|Reload Time:|Charges:|Lasts |Currently has |Item Level:|Sockets:|Unique ID:|Note:|Limited to:|Radius:|Place into an allocated)/i;
const RUNE_SUFFIX_RE = /\s*\((?:rune|soul core)\)\s*$/i;
const IMPLICIT_SUFFIX_RE = /\s*\(implicit\)\s*$/i;
const ENCHANT_SUFFIX_RE = /\s*\(enchant\)\s*$/i;
const CORRUPTED_LINE_RE = /^corrupted$/i;
const UNIDENTIFIED_LINE_RE = /^unidentified$/i;
const AUGMENTED_SUFFIX_RE = /\s*\(augmented\)\s*$/i;

function normalizeRarity(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower === "unique") return "Unique";
  if (lower === "rare") return "Rare";
  if (lower === "magic") return "Magic";
  if (lower === "normal") return "Normal";
  if (lower === "currency") return "Currency";
  if (lower === "gem") return "Gem";
  return raw.trim();
}

function inferSlotsFromItem(
  itemClass: string,
  baseType: string
): { inferredSlots: string[]; isJewel: boolean } {
  const trimmedClass = itemClass.trim();
  if (trimmedClass) {
    for (const rule of ITEM_CLASS_SLOTS) {
      if (rule.match.test(trimmedClass)) {
        return { inferredSlots: [...rule.slots], isJewel: Boolean(rule.isJewel) };
      }
    }
  }
  const trimmedBase = baseType.trim();
  if (trimmedBase) {
    for (const rule of BASE_TYPE_SLOT_FALLBACKS) {
      if (rule.match.test(trimmedBase)) {
        return { inferredSlots: [...rule.slots], isJewel: Boolean(rule.isJewel) };
      }
    }
  }
  return { inferredSlots: [], isJewel: false };
}

function countSocketsFromLine(line: string): number {
  const body = line.replace(/^Sockets:\s*/i, "").trim();
  if (!body) return 0;
  const tokens = body.match(/\b[SRGWBA]\b/gi);
  return tokens ? tokens.length : 0;
}

function stripPoBTag(line: string): string {
  return line.replace(/\{[^}]+\}/g, "").trim();
}

export function parsePastedItem(rawText: string): ParsePastedItemResult {
  const normalized = rawText.replace(/\r\n?/g, "\n").trim();
  if (!normalized) {
    return {
      ok: false,
      error: {
        code: "EMPTY_INPUT",
        message: "Paste an in-game PoE 2 Ctrl+C item block first."
      }
    };
  }

  const sections = normalized
    .split(/^-{3,}\s*$/m)
    .map((block) =>
      block
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    )
    .filter((lines) => lines.length > 0);

  if (sections.length === 0) {
    return {
      ok: false,
      error: {
        code: "EMPTY_INPUT",
        message: "Paste an in-game PoE 2 Ctrl+C item block first."
      }
    };
  }

  const headerLines = sections[0]!;
  let itemClass = "";
  let rarity = "";
  const identityLines: string[] = [];

  for (const line of headerLines) {
    const classMatch = /^Item Class:\s*(.+)$/i.exec(line);
    if (classMatch) {
      itemClass = classMatch[1]!.trim();
      continue;
    }
    const rarityMatch = /^Rarity:\s*(.+)$/i.exec(line);
    if (rarityMatch) {
      rarity = normalizeRarity(rarityMatch[1]!);
      continue;
    }
    identityLines.push(stripPoBTag(line));
  }

  if (!rarity && !itemClass) {
    return {
      ok: false,
      error: {
        code: "UNRECOGNIZED_ITEM",
        message: "Clipboard text is not a recognized PoE 2 item block (missing Rarity / Item Class)."
      }
    };
  }

  for (const section of sections.slice(1)) {
    if (section.some((line) => UNIDENTIFIED_LINE_RE.test(line))) {
      return {
        ok: false,
        error: {
          code: "UNIDENTIFIED_ITEM",
          message: "Identify the item in game before pasting it into POE2Planner."
        }
      };
    }
  }

  let name = "";
  let baseType = "";
  if (identityLines.length >= 2) {
    name = identityLines[0]!;
    baseType = identityLines[1]!;
  } else if (identityLines.length === 1) {
    name = identityLines[0]!;
    baseType = identityLines[0]!;
  } else {
    return {
      ok: false,
      error: {
        code: "UNRECOGNIZED_ITEM",
        message: "Item block is missing an item name or base type."
      }
    };
  }

  let itemLevel = 0;
  let corrupted = false;
  let totalSockets = 0;
  const propertyLines: string[] = [];
  const implicits: string[] = [];
  const explicits: string[] = [];
  const runeLines: string[] = [];
  const enchantLines: string[] = [];

  for (const section of sections.slice(1)) {
    if (section[0] && /^Requirements:$/i.test(section[0])) {
      continue;
    }

    for (const rawLine of section) {
      const line = stripPoBTag(rawLine);
      if (!line) continue;

      if (CORRUPTED_LINE_RE.test(line)) {
        corrupted = true;
        continue;
      }

      const ilvlMatch = /^Item Level:\s*(\d+)/i.exec(line);
      if (ilvlMatch) {
        itemLevel = Number(ilvlMatch[1]);
        continue;
      }

      if (/^Sockets:/i.test(line)) {
        totalSockets = countSocketsFromLine(line);
        continue;
      }

      const propMatch = PROPERTY_KEEP_RE.exec(line);
      if (propMatch) {
        const cleanValue = propMatch[1]!.replace(AUGMENTED_SUFFIX_RE, "").trim();
        const propName = line.split(":")[0]!.trim();
        propertyLines.push(`${propName}: ${cleanValue}`);
        continue;
      }

      if (METADATA_SKIP_RE.test(line)) {
        continue;
      }

      if (RUNE_SUFFIX_RE.test(line) || /^\{rune\}/i.test(rawLine)) {
        runeLines.push(line);
        continue;
      }

      if (ENCHANT_SUFFIX_RE.test(line) || /^\{enchant\}/i.test(rawLine) || /^Allocates\b/i.test(line)) {
        enchantLines.push(line.replace(ENCHANT_SUFFIX_RE, "").trim());
        continue;
      }

      if (IMPLICIT_SUFFIX_RE.test(line)) {
        implicits.push(line.replace(IMPLICIT_SUFFIX_RE, "").trim());
        continue;
      }

      // Skip PoE 2 grey flavour text / explanatory reminder lines wrapped in parentheses only.
      if (/^\([^)]+\)$/.test(line)) {
        continue;
      }

      explicits.push(line);
    }
  }

  const openSockets = Math.max(0, totalSockets - runeLines.length);
  const { inferredSlots, isJewel } = inferSlotsFromItem(itemClass, baseType);

  // Produce clean PoB2-compatible text so extractStatContribution and diff detectors reuse it.
  const outLines: string[] = [`Rarity: ${rarity.toUpperCase() || "RARE"}`];
  if (name && name !== baseType) {
    outLines.push(name);
  }
  outLines.push(baseType);
  for (const prop of propertyLines) {
    outLines.push(prop);
  }
  if (totalSockets > 0) {
    outLines.push(`Sockets: ${Array.from({ length: totalSockets }, () => "S").join(" ")}`);
  }
  if (itemLevel > 0) {
    outLines.push(`Item Level: ${itemLevel}`);
  }
  if (implicits.length > 0 || enchantLines.length > 0) {
    outLines.push(`Implicits: ${implicits.length + enchantLines.length}`);
    for (const enchant of enchantLines) {
      outLines.push(`{enchant}${enchant}`);
    }
    for (const implicit of implicits) {
      outLines.push(implicit);
    }
  } else {
    outLines.push("Implicits: 0");
  }
  for (const runeLine of runeLines) {
    outLines.push(`{rune}${runeLine.replace(RUNE_SUFFIX_RE, "").trim()}`);
  }
  for (const mod of explicits) {
    outLines.push(mod);
  }
  if (corrupted) {
    outLines.push("Corrupted");
  }

  return {
    ok: true,
    item: {
      itemClass,
      rarity: rarity || "Rare",
      name,
      baseType,
      itemLevel,
      corrupted,
      totalSockets,
      openSockets,
      implicits,
      explicits,
      runeLines,
      enchantLines,
      inferredSlots,
      isJewel,
      rawText: outLines.join("\n")
    }
  };
}
