import { expect, it } from "vitest";
import { formatTradeItemForPob2 } from "../../src/core/trade/pob2-item-text";

it("preserves named gear and PoB2 mod classes, quality, sockets, and corruption", () => {
  expect(formatTradeItemForPob2({
    frameType: 2, name: "Hollow Ward", typeLine: "Sleek Jacket", baseType: "Sleek Jacket", ilvl: 78,
    properties: [
      { name: "Quality", values: [["+20%", 1]] },
      { name: "Evasion Rating", values: [["437", 1]] },
      { name: "Spirit", values: [["45", 0]] },
      { name: "Quality (Fire Modifiers)", values: [["+12%", 1]] }
    ],
    sockets: [{ sColour: "S" }, { sColour: "S" }],
    implicitMods: ["+12 to Dexterity"],
    runeMods: ["+12% to Fire Resistance"],
    enchantMods: ["Allocates Quickstep"],
    fracturedMods: ["+30 to Spirit"],
    explicitMods: ["+78 to maximum Life"],
    corrupted: true
  })).toBe([
    "Rarity: RARE", "Hollow Ward", "Sleek Jacket", "Item Level: 78", "Quality: 20",
    "Evasion: 437", "Spirit: 45", "Quality (Fire Modifiers): +12%", "Sockets: S S",
    "Implicits: 3", "{enchant}Allocates Quickstep", "{enchant}{rune}+12% to Fire Resistance", "+12 to Dexterity",
    "+78 to maximum Life", "{fractured}+30 to Spirit", "Corrupted"
  ].join("\n"));
});

it("uses the full magic name and refuses data without a recognized rarity", () => {
  expect(formatTradeItemForPob2({ rarity: "Magic", typeLine: "Serrated Parrying Dagger of Zeal", baseType: "Parrying Dagger" }))
    .toBe("Rarity: MAGIC\nSerrated Parrying Dagger of Zeal\nImplicits: 0");
  expect(formatTradeItemForPob2({ name: "Mystery Item" })).toBeNull();
});
