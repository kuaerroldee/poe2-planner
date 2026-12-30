import { deflateSync, inflateRawSync, inflateSync } from "node:zlib";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import type {
  ParsedPob2Build,
  Pob2DecodeResult,
  Pob2Gem,
  Pob2Item,
  Pob2Jewel,
  Pob2PassiveTree,
  Pob2Resistances,
  Pob2SkillGroup,
  Pob2Vitals
} from "./types";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: false,
  isArray: (tagName) =>
    tagName === "PlayerStat" ||
    tagName === "Item" ||
    tagName === "ItemSet" ||
    tagName === "Slot" ||
    tagName === "SkillSet" ||
    tagName === "Skill" ||
    tagName === "Gem" ||
    tagName === "Spec" ||
    tagName === "Socket" ||
    tagName === "ModRange"
});

type XmlNode = Record<string, unknown>;

function asNode(value: unknown): XmlNode | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as XmlNode)
    : undefined;
}

function asNodeArray(value: unknown): XmlNode[] {
  if (Array.isArray(value)) {
    return value.map(asNode).filter((item): item is XmlNode => item !== undefined);
  }
  const single = asNode(value);
  return single ? [single] : [];
}

function getAttr(node: XmlNode | undefined, key: string): string {
  const value = node?.[`@_${key}`];
  return typeof value === "string" ? value : value === undefined ? "" : String(value);
}

function parseNum(raw: string | undefined, fallback = 0): number {
  if (!raw) return fallback;
  const num = Number(raw);
  return Number.isFinite(num) ? num : fallback;
}

function extractText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value.map(extractText).filter(Boolean).join("\n");
  }
  const node = asNode(value);
  if (!node) return "";
  return extractText(node["#text"]);
}

function parseItemHeader(rawText: string): { rarity: string; name: string; baseType: string } {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("--------"));

  let rarity = "NORMAL";
  let idx = 0;
  if (lines[0]?.toUpperCase().startsWith("RARITY:")) {
    rarity = lines[0].slice("RARITY:".length).trim().toUpperCase();
    idx = 1;
  }
  const first = lines[idx] ?? "";
  const second = lines[idx + 1] ?? "";
  const secondIsMeta = /^[A-Za-z ]+:/.test(second);
  if (second && !secondIsMeta && (rarity === "RARE" || rarity === "UNIQUE")) {
    return { rarity, name: first, baseType: second };
  }
  return { rarity, name: first, baseType: first };
}

function parseItemCatalog(itemsNode: XmlNode | undefined): Map<number, { rarity: string; name: string; baseType: string; rawText: string }> {
  const catalog = new Map<number, { rarity: string; name: string; baseType: string; rawText: string }>();
  for (const itemNode of asNodeArray(itemsNode?.Item)) {
    const id = parseNum(getAttr(itemNode, "id"), 0);
    if (id <= 0) continue;
    const rawText = extractText(itemNode).trim();
    const header = parseItemHeader(rawText);
    catalog.set(id, { ...header, rawText });
  }
  return catalog;
}

function parseEquippedItems(
  itemsNode: XmlNode | undefined,
  catalog: Map<number, { rarity: string; name: string; baseType: string; rawText: string }>
): Pob2Item[] {
  const itemSets = asNodeArray(itemsNode?.ItemSet);
  const activeItemSetId = getAttr(itemsNode, "activeItemSet");
  const activeSet =
    itemSets.find((set) => getAttr(set, "id") === activeItemSetId) ?? itemSets[0];
  if (!activeSet) return [];

  const items: Pob2Item[] = [];
  for (const slotNode of asNodeArray(activeSet.Slot)) {
    const slot = getAttr(slotNode, "name");
    const itemId = parseNum(getAttr(slotNode, "itemId"), 0);
    if (!slot || itemId <= 0) continue;
    const entry = catalog.get(itemId);
    if (!entry) continue;
    items.push({ id: itemId, slot, ...entry });
  }
  return items;
}

function parseBoolAttr(node: XmlNode, key: string, fallback: boolean): boolean {
  const value = getAttr(node, key);
  if (!value) return fallback;
  return value.toLowerCase() === "true";
}

function parseSkills(skillsNode: XmlNode | undefined): Pob2SkillGroup[] {
  if (!skillsNode) return [];
  const skillSets = asNodeArray(skillsNode.SkillSet);
  let skillNodes: XmlNode[];
  if (skillSets.length > 0) {
    const activeSkillSetId = getAttr(skillsNode, "activeSkillSet");
    const activeSet =
      skillSets.find((set) => getAttr(set, "id") === activeSkillSetId) ?? skillSets[0];
    skillNodes = asNodeArray(activeSet?.Skill);
  } else {
    skillNodes = asNodeArray(skillsNode.Skill);
  }

  return skillNodes.map((skillNode) => {
    const gems: Pob2Gem[] = asNodeArray(skillNode.Gem).map((gemNode) => ({
      nameSpec: getAttr(gemNode, "nameSpec"),
      skillId: getAttr(gemNode, "skillId"),
      gemId: getAttr(gemNode, "gemId"),
      level: parseNum(getAttr(gemNode, "level"), 1),
      quality: parseNum(getAttr(gemNode, "quality"), 0),
      enabled: parseBoolAttr(gemNode, "enabled", true)
    }));

    return {
      slot: getAttr(skillNode, "slot"),
      label: getAttr(skillNode, "label"),
      enabled: parseBoolAttr(skillNode, "enabled", true),
      mainActiveSkill: parseNum(getAttr(skillNode, "mainActiveSkill"), 1),
      gems
    };
  });
}

function parseTreeAndJewels(
  treeNode: XmlNode | undefined,
  catalog: Map<number, { rarity: string; name: string; baseType: string; rawText: string }>
): { passiveTree: Pob2PassiveTree; jewels: Pob2Jewel[] } {
  const specs = asNodeArray(treeNode?.Spec);
  const requestedSpec = parseNum(getAttr(treeNode, "activeSpec"), 1);
  const activeIndex =
    requestedSpec >= 1 && requestedSpec <= specs.length ? requestedSpec : specs.length > 0 ? 1 : 0;
  const spec = activeIndex > 0 ? specs[activeIndex - 1] : undefined;

  if (!spec) {
    return {
      passiveTree: {
        activeSpec: 1,
        title: "",
        treeVersion: "",
        classId: 0,
        ascendClassId: 0,
        nodes: []
      },
      jewels: []
    };
  }

  const nodesRaw = getAttr(spec, "nodes");
  const nodes = nodesRaw
    ? nodesRaw
        .split(",")
        .map((part) => Number(part.trim()))
        .filter((num) => Number.isFinite(num) && num > 0)
    : [];

  const socketsNode = asNode(spec.Sockets);
  const jewels: Pob2Jewel[] = [];
  for (const socketNode of asNodeArray(socketsNode?.Socket)) {
    const nodeId = parseNum(getAttr(socketNode, "nodeId"), 0);
    const itemId = parseNum(getAttr(socketNode, "itemId"), 0);
    if (nodeId <= 0 || itemId <= 0) continue;
    const entry = catalog.get(itemId);
    if (!entry) continue;
    jewels.push({ nodeId, itemId, ...entry });
  }

  return {
    passiveTree: {
      activeSpec: activeIndex,
      title: getAttr(spec, "title"),
      treeVersion: getAttr(spec, "treeVersion"),
      classId: parseNum(getAttr(spec, "classId"), 0),
      ascendClassId: parseNum(getAttr(spec, "ascendClassId"), 0),
      nodes
    },
    jewels
  };
}

function parseVitals(buildNode: XmlNode): Pob2Vitals {
  const stats = new Map<string, number>();
  for (const statNode of asNodeArray(buildNode.PlayerStat)) {
    const stat = getAttr(statNode, "stat");
    if (stat) {
      stats.set(stat, parseNum(getAttr(statNode, "value")));
    }
  }

  const pickPositive = (keys: string[]): number => {
    for (const key of keys) {
      const value = stats.get(key);
      if (value !== undefined && value > 0) return value;
    }
    return 0;
  };

  const resistances: Pob2Resistances = {
    fire: stats.get("FireResist") ?? 0,
    cold: stats.get("ColdResist") ?? 0,
    lightning: stats.get("LightningResist") ?? 0,
    chaos: stats.get("ChaosResist") ?? 0
  };
  if (stats.has("FireResistOverCap")) resistances.fireOverCap = stats.get("FireResistOverCap");
  if (stats.has("ColdResistOverCap")) resistances.coldOverCap = stats.get("ColdResistOverCap");
  if (stats.has("LightningResistOverCap")) resistances.lightningOverCap = stats.get("LightningResistOverCap");
  if (stats.has("ChaosResistOverCap")) resistances.chaosOverCap = stats.get("ChaosResistOverCap");

  const spiritTotal = stats.get("Spirit") ?? 0;
  const spiritUnreserved = stats.get("SpiritUnreserved") ?? spiritTotal;

  return {
    dps: pickPositive(["FullDPS", "CombinedDPS", "TotalDPS", "WithDotDPS"]),
    ehp: stats.get("TotalEHP") ?? 0,
    life: stats.get("Life") ?? 0,
    energyShield: stats.get("EnergyShield") ?? 0,
    resistances,
    attributes: {
      str: stats.get("Str") ?? 0,
      dex: stats.get("Dex") ?? 0,
      int: stats.get("Int") ?? 0,
      strReq: stats.get("ReqStr") ?? 0,
      dexReq: stats.get("ReqDex") ?? 0,
      intReq: stats.get("ReqInt") ?? 0
    },
    spirit: {
      total: spiritTotal,
      unreserved: spiritUnreserved,
      reserved: spiritTotal - spiritUnreserved
    }
  };
}

const MAX_DECOMPRESSED_BYTES = 10 * 1024 * 1024;

export function encodePob2ShareCode(xml: string): string {
  const compressed = deflateSync(Buffer.from(xml.trim(), "utf8"));
  return compressed
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}

function decodeShareCodeToXml(raw: string): string | null {
  const compact = raw.replace(/\s+/g, "");
  if (!compact || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) {
    return null;
  }
  const normalized = compact.replaceAll("-", "+").replaceAll("_", "/");
  const remainder = normalized.length % 4;
  if (remainder === 1) {
    return null;
  }
  const padded = remainder === 0 ? normalized : normalized.padEnd(normalized.length + (4 - remainder), "=");
  const buffer = Buffer.from(padded, "base64");
  if (buffer.length === 0) {
    return null;
  }
  try {
    return inflateSync(buffer, { maxOutputLength: MAX_DECOMPRESSED_BYTES }).toString("utf8");
  } catch {
    try {
      return inflateRawSync(buffer, { maxOutputLength: MAX_DECOMPRESSED_BYTES }).toString("utf8");
    } catch {
      return null;
    }
  }
}

export function decodePob2Input(input: string): Pob2DecodeResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: {
        code: "EMPTY_INPUT",
        message: "Paste a PoB2 share code or raw <PathOfBuilding2> XML before importing."
      }
    };
  }
  const decodedXml = trimmed.startsWith("<") ? trimmed : decodeShareCodeToXml(trimmed);
  if (decodedXml === null) {
    return {
      ok: false,
      error: {
        code: "INVALID_SHARE_CODE",
        message: "Could not decode PoB2 share code. Paste a valid URL-safe Base64 + zlib share code or raw <PathOfBuilding2> XML."
      }
    };
  }
  const rawXml = decodedXml.trim();
  const validation = XMLValidator.validate(rawXml);
  if (validation !== true) {
    return {
      ok: false,
      error: {
        code: "INVALID_XML",
        message: `Invalid PoB2 XML: ${validation.err.msg}`
      }
    };
  }
  const parsed = parser.parse(rawXml) as XmlNode;
  const root = asNode(parsed.PathOfBuilding2);
  if (!root) {
    return {
      ok: false,
      error: {
        code: "UNSUPPORTED_ROOT",
        message: "Expected a Path of Building 2 (<PathOfBuilding2>) export. PoB1 or non-PoB2 XML is not supported."
      }
    };
  }
  const buildNode = asNode(root.Build);
  if (!buildNode) {
    return {
      ok: false,
      error: {
        code: "MISSING_BUILD_DATA",
        message: "PoB2 XML is missing the required <Build> section."
      }
    };
  }

  const itemsNode = asNode(root?.Items);
  const catalog = parseItemCatalog(itemsNode);
  const { passiveTree, jewels } = parseTreeAndJewels(asNode(root?.Tree), catalog);

  const data: ParsedPob2Build = {
    rawXml,
    build: {
      level: parseNum(getAttr(buildNode, "level"), 1),
      className: getAttr(buildNode, "className"),
      ascendClassName: getAttr(buildNode, "ascendClassName"),
      mainSocketGroup: parseNum(getAttr(buildNode, "mainSocketGroup"), 1)
    },
    vitals: parseVitals(buildNode),
    items: parseEquippedItems(itemsNode, catalog),
    skills: parseSkills(asNode(root?.Skills)),
    jewels,
    passiveTree,
    notes: extractText(root?.Notes).trim()
  };

  return { ok: true, data };
}
