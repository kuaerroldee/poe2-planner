const RARITY: Record<number, string> = { 0: "NORMAL", 1: "MAGIC", 2: "RARE", 3: "UNIQUE", 9: "RELIC" };

const PROPERTY_NAMES: Record<string, string> = {
  Quality: "Quality", Armour: "Armour", Evasion: "Evasion", "Evasion Rating": "Evasion",
  "Energy Shield": "Energy Shield", Spirit: "Spirit", "Charm Slots": "Charm Slots",
  Radius: "Radius", "Limited to": "Limited to", "Runic Ward": "Runic Ward"
};

const MOD_FLAGS = ["fractured", "crafted", "desecrated", "mutated"];
const SOCKETED_JEWELS = ["Diamond", "Emerald", "Ruby", "Sapphire"];

const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

function line(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/<<[^>]*>>/g, "").replace(/[\r\n\x00-\x1f]/g, " ").trim()
    : "";
}

const firstValue = (fields: Record<string, unknown> | null) => line(list(list(fields?.values)[0])[0]);

const unmarked = (text: string) => text.replace(/\[([^|\]]+)\]/g, "$1").replace(/\[[^|\]]+\|([^\]]+)\]/g, "$1");

export function formatTradeItemForPob2(item: Record<string, unknown>): string | null {
  const declared = line(item.rarity).toUpperCase();
  const rarity = Object.values(RARITY).includes(declared) ? declared :
    typeof item.frameType === "number" ? RARITY[item.frameType] : null;
  const base = line(item.baseType);
  const typeLine = line(item.typeLine);
  const title = line(item.name);
  if (!rarity || !(typeLine || base) || item.identified === false) return null;

  const named = rarity === "RARE" || rarity === "UNIQUE" || rarity === "RELIC";
  const lines = [`Rarity: ${rarity}`];
  if (named) lines.push(title || base || typeLine);
  lines.push(named ? base || typeLine : typeLine || base);
  if (typeof item.ilvl === "number" && Number.isSafeInteger(item.ilvl) && item.ilvl > 0) {
    lines.push(`Item Level: ${item.ilvl}`);
  }
  for (const property of list(item.properties)) {
    const fields = record(property);
    const name = unmarked(line(fields?.name));
    const key = PROPERTY_NAMES[name];
    const value = firstValue(fields);
    if (!value) continue;
    if (/^Quality \([A-Za-z ]+ Modifiers\)$/.test(name)) {
      lines.push(`${name}: ${value}`);
      continue;
    }
    if (typeof key !== "string") continue;
    if (key === "Quality") {
      const quality = /[+-]?\d+/.exec(value)?.[0];
      if (quality) lines.push(`Quality: ${Number(quality)}`);
    } else {
      lines.push(`${key}: ${value}`);
    }
  }
  const sockets = list(item.sockets).map((socket) => record(socket)?.type === "jewel" ? "J" : "S");
  if (sockets.length && sockets.length <= 12) {
    lines.push(`Sockets: ${sockets.join(" ")}`);
    for (const socketed of list(item.socketedItems)) {
      const augment = line(record(socketed)?.baseType);
      if (augment && !SOCKETED_JEWELS.includes(augment)) lines.push(`Rune: ${augment}`);
    }
  }

  const mods = (field: string, tag = "") => list(item[field]).flatMap((entry) => {
    const detail = record(entry);
    const text = detail ? detail.description : entry;
    if (typeof text !== "string") return [];
    const flags = record(detail?.flags);
    const tags = tag + MOD_FLAGS.filter((flag) => flags?.[flag]).map((flag) => `{${flag}}`).join("");
    return text.split(/\r?\n/).map(line).filter(Boolean).map((value) => tags + value);
  });
  const grantedSkills = list(item.grantedSkills).flatMap((skill) => {
    const fields = record(skill);
    const name = line(fields?.name);
    const value = firstValue(fields);
    return name && value ? [`${name}: ${value}`] : [];
  });
  const implicit = [...mods("enchantMods", "{enchant}"), ...mods("runeMods", "{enchant}{rune}"), ...mods("implicitMods"),
    ...grantedSkills];
  lines.push(`Implicits: ${implicit.length}`, ...implicit, ...mods("explicitMods"),
    ...mods("fracturedMods", "{fractured}"), ...mods("desecratedMods", "{desecrated}"), ...mods("craftedMods", "{crafted}"));
  if (item.mirrored === true) lines.push("Mirrored");
  if (item.doubleCorrupted === true) lines.push("Twice Corrupted");
  else if (item.corrupted === true) lines.push("Corrupted");
  if (item.sanctified === true) lines.push("Sanctified");
  const text = lines.join("\n");
  return text.length <= 8192 ? text : null;
}
