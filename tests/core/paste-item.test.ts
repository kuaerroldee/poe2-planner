import { describe, expect, it } from "vitest";
import { parsePastedItem } from "../../src/core/pob";
import { extractStatContribution } from "../../src/core/pob/diff/stats";

const RARE_RING_BLOCK = `Item Class: Rings
Rarity: Rare
Viper Band
Ruby Ring
--------
Requirements:
Level: 64
--------
Item Level: 81
--------
+24% to Fire Resistance (implicit)
--------
+16 to Strength
+62 to maximum Life
+48 to maximum Energy Shield
+14% to Cold Resistance`;

const SOCKETED_BODY_ARMOUR = `Item Class: Body Armours
Rarity: Rare
Mirage Shroud
Sleek Jacket
--------
Evasion Rating: 1180 (augmented)
Energy Shield: 340 (augmented)
Spirit: 52
--------
Requirements:
Level: 78
Dex: 114
Int: 114
--------
Sockets: S S
--------
Item Level: 81
--------
+12% to Fire Resistance (rune)
--------
+52 to Spirit
+24% to Fire Resistance
+78 to maximum Life`;

const NORMAL_AMULET = `Item Class: Amulets
Rarity: Normal
Solar Amulet
--------
Requirements:
Level: 30
--------
Item Level: 75
--------
+15 to Spirit (implicit)
--------
Allocates Subterfuge Mask (enchant)`;

const RARE_JEWEL = `Item Class: Jewels
Rarity: Rare
Gale Prism
Emerald
--------
Item Level: 80
--------
8% of Damage taken Recouped as Life
6% increased Attack Speed
14% increased Critical Hit Chance
+8% to Chaos Resistance`;

const RARE_DAGGER = `Item Class: Daggers
Rarity: Rare
Tempest Edge
Honed Dagger
--------
Physical Damage: 85-160 (augmented)
--------
Item Level: 82
--------
Sockets: S S
--------
+18% to Critical Hit Chance
Corrupted`;

const UNIQUE_BUCKLER = `Item Class: Bucklers
Rarity: Unique
Dunkelhalt
Leather Buckler
--------
Item Level: 70
--------
+10% to all Elemental Resistances`;

const UNIDENTIFIED_RING = `Item Class: Rings
Rarity: Rare
Ruby Ring
--------
Item Level: 78
--------
Unidentified`;

describe("parsePastedItem", () => {
  it("parses a Rare ring Ctrl+C block, infers both ring slots, and produces PoB2-compatible rawText", () => {
    const result = parsePastedItem(RARE_RING_BLOCK);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.item.itemClass).toBe("Rings");
    expect(result.item.rarity).toBe("Rare");
    expect(result.item.name).toBe("Viper Band");
    expect(result.item.baseType).toBe("Ruby Ring");
    expect(result.item.itemLevel).toBe(81);
    expect(result.item.corrupted).toBe(false);
    expect(result.item.totalSockets).toBe(0);
    expect(result.item.openSockets).toBe(0);
    expect(result.item.implicits).toEqual(["+24% to Fire Resistance"]);
    expect(result.item.explicits).toEqual([
      "+16 to Strength",
      "+62 to maximum Life",
      "+48 to maximum Energy Shield",
      "+14% to Cold Resistance"
    ]);
    expect(result.item.inferredSlots).toEqual(["Ring 1", "Ring 2"]);
    expect(result.item.isJewel).toBe(false);

    const stats = extractStatContribution(result.item.rawText);
    expect(stats.fireResist).toBe(24);
    expect(stats.coldResist).toBe(14);
    expect(stats.str).toBe(16);
  });

  it("counts PoE 2 rune sockets, subtracts socketed runes for openSockets, and preserves Spirit", () => {
    const result = parsePastedItem(SOCKETED_BODY_ARMOUR);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.item.inferredSlots).toEqual(["Body Armour"]);
    expect(result.item.totalSockets).toBe(2);
    expect(result.item.openSockets).toBe(1);
    expect(result.item.runeLines).toEqual(["+12% to Fire Resistance (rune)"]);
    expect(result.item.rawText).toContain("+52 to Spirit");
    expect(result.item.rawText).toContain("Spirit: 52");
  });

  it("parses Normal/Magic single-line names, enchant anoints, and rejects unidentified or non-item blocks", () => {
    const amulet = parsePastedItem(NORMAL_AMULET);
    expect(amulet.ok).toBe(true);
    if (amulet.ok) {
      expect(amulet.item.name).toBe("Solar Amulet");
      expect(amulet.item.baseType).toBe("Solar Amulet");
      expect(amulet.item.inferredSlots).toEqual(["Amulet"]);
      expect(amulet.item.enchantLines).toEqual(["Allocates Subterfuge Mask"]);
    }

    const jewel = parsePastedItem(RARE_JEWEL);
    expect(jewel.ok).toBe(true);
    if (jewel.ok) {
      expect(jewel.item.isJewel).toBe(true);
      expect(jewel.item.inferredSlots).toEqual([]);
      expect(jewel.item.name).toBe("Gale Prism");
      expect(jewel.item.baseType).toBe("Emerald");
    }

    const dagger = parsePastedItem(RARE_DAGGER);
    expect(dagger.ok).toBe(true);
    if (dagger.ok) {
      expect(dagger.item.inferredSlots).toEqual(["Weapon 1", "Weapon 2"]);
      expect(dagger.item.corrupted).toBe(true);
      expect(dagger.item.totalSockets).toBe(2);
      expect(dagger.item.openSockets).toBe(2);
    }

    const buckler = parsePastedItem(UNIQUE_BUCKLER);
    expect(buckler.ok).toBe(true);
    if (buckler.ok) {
      expect(buckler.item.inferredSlots).toEqual(["Weapon 2"]);
      expect(buckler.item.rarity).toBe("Unique");
    }

    expect(parsePastedItem("   ")).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "EMPTY_INPUT" })
    });
    expect(parsePastedItem("just some random clipboard text")).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "UNRECOGNIZED_ITEM" })
    });
    expect(parsePastedItem(UNIDENTIFIED_RING)).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "UNIDENTIFIED_ITEM" })
    });
  });

  it("handles Magic items with prefixed/suffixed names and CRLF line endings", () => {
    const magic = [
      "Item Class: Helmets",
      "Rarity: Magic",
      "Sturdy Iron Crown of the Volcano",
      "--------",
      "Item Level: 45",
      "--------",
      "+22% to Fire Resistance"
    ].join("\r\n");

    const result = parsePastedItem(magic);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.item.rarity).toBe("Magic");
    expect(result.item.name).toBe("Sturdy Iron Crown of the Volcano");
    expect(result.item.baseType).toBe("Sturdy Iron Crown of the Volcano");
    expect(result.item.inferredSlots).toEqual(["Helmet"]);
  });

  it("maps PoE 2 flasks and charms to their slots and accepts PoB2-style item text without Item Class", () => {
    const flask = parsePastedItem(`Item Class: Life Flasks
Rarity: Magic
Ultimate Life Flask of Alleviation
--------
Item Level: 70
--------
Recovers 1200 Life over 3 Seconds`);
    expect(flask.ok).toBe(true);
    if (flask.ok) expect(flask.item.inferredSlots).toEqual(["Flask 1", "Flask 2"]);

    const charm = parsePastedItem(`Item Class: Charms
Rarity: Magic
Thawing Charm
--------
Item Level: 70`);
    expect(charm.ok).toBe(true);
    if (charm.ok) expect(charm.item.inferredSlots).toEqual(["Charm 1", "Charm 2", "Charm 3"]);

    const pobStyle = parsePastedItem(`Rarity: RARE
Dusk Loop
Prismatic Ring
--------
Item Level: 82
--------
+10% to all Elemental Resistances (implicit)
--------
+54 to maximum Energy Shield`);
    expect(pobStyle.ok).toBe(true);
    if (pobStyle.ok) {
      expect(pobStyle.item.rarity).toBe("Rare");
      expect(pobStyle.item.inferredSlots).toEqual(["Ring 1", "Ring 2"]);
    }
  });
});
