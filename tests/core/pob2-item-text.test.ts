import { expect, it } from "vitest";
import { formatTradeItemForPob2 } from "../../src/core/trade/pob2-item-text";

it("preserves named gear and PoB2 mod classes, quality, sockets, and corruption", () => {
  expect(formatTradeItemForPob2({
    frameType: 2, name: "Hollow Ward", typeLine: "Sleek Jacket", baseType: "Sleek Jacket", ilvl: 78,
    properties: [
      { name: "Body Armour", values: [], displayMode: 0 },
      { name: "[Quality]", values: [["+20%", 1]], displayMode: 0, type: 6 },
      { name: "[Evasion|Evasion Rating]", values: [["437", 1]], displayMode: 0, type: 17 },
      { name: "[Spirit]", values: [["45", 0]], displayMode: 0 },
      { name: "[Block] chance", values: [["26%", 0]], displayMode: 0 },
      { name: "[Quality] ([Fire] Modifiers)", values: [["+12%", 1]], displayMode: 0 }
    ],
    sockets: [{ group: 0, type: "rune" }, { group: 1, type: "jewel" }],
    socketedItems: [{ socket: 0, baseType: "Desert Rune" }, { socket: 1, baseType: "Emerald" }],
    grantedSkills: [{ name: "Grants Skill", values: [["Level 11 Firebolt", 25]], displayMode: 0 }],
    implicitMods: ["+12 to [Dexterity|Dexterity]"],
    runeMods: ["+12% to Fire Resistance"],
    enchantMods: ["Allocates Quickstep"],
    fracturedMods: ["+30 to Spirit"],
    explicitMods: ["+78 to maximum Life", { description: "+9 to Strength", flags: { desecrated: true } }],
    corrupted: true
  })).toBe([
    "Rarity: RARE", "Hollow Ward", "Sleek Jacket", "Item Level: 78", "Quality: 20",
    "Evasion: 437", "Spirit: 45", "Quality (Fire Modifiers): +12%", "Sockets: S J", "Rune: Desert Rune",
    "Implicits: 4", "{enchant}Allocates Quickstep", "{enchant}{rune}+12% to Fire Resistance",
    "+12 to [Dexterity|Dexterity]", "Grants Skill: Level 11 Firebolt",
    "+78 to maximum Life", "{desecrated}+9 to Strength", "{fractured}+30 to Spirit", "Corrupted"
  ].join("\n"));
});

it("uses the full magic name and refuses data without a recognized rarity", () => {
  expect(formatTradeItemForPob2({ rarity: "Magic", typeLine: "Serrated Parrying Dagger of Zeal", baseType: "Parrying Dagger" }))
    .toBe("Rarity: MAGIC\nSerrated Parrying Dagger of Zeal\nImplicits: 0");
  expect(formatTradeItemForPob2({ name: "Mystery Item" })).toBeNull();
});
