import { describe, expect, it } from "vitest";
import { decodePob2Input } from "../../src/core/pob";
import { createSamplePob2Xml, encodePob2ShareCode } from "../fixtures/pob2-xml";

describe("decodePob2Input", () => {
  it("extracts build metadata and PlayerStat vitals from raw PathOfBuilding2 XML", () => {
    const xml = createSamplePob2Xml();
    const result = decodePob2Input(xml);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.rawXml).toBe(xml.trim());
    expect(result.data.build).toEqual({
      level: 88,
      className: "Shadow",
      ascendClassName: "Infiltrator",
      mainSocketGroup: 1
    });
    expect(result.data.vitals).toEqual({
      dps: 142800,
      ehp: 28500,
      life: 1920,
      energyShield: 2450,
      resistances: {
        fire: 64,
        cold: 75,
        lightning: 75,
        chaos: 25,
        fireOverCap: 0,
        coldOverCap: 12,
        lightningOverCap: 8,
        chaosOverCap: 0
      },
      attributes: {
        str: 94,
        dex: 185,
        int: 142,
        strReq: 96,
        dexReq: 170,
        intReq: 140
      },
      spirit: {
        total: 130,
        unreserved: 30,
        reserved: 100
      }
    });
  });

  it("falls back through CombinedDPS, TotalDPS, and WithDotDPS when FullDPS is absent or zero", () => {
    const combined = decodePob2Input(
      createSamplePob2Xml({
        stats: { FullDPS: 0, CombinedDPS: 68200, TotalDPS: 62000, TotalEHP: 19400 }
      })
    );
    expect(combined.ok && combined.data.vitals.dps).toBe(68200);

    const total = decodePob2Input(
      createSamplePob2Xml({ stats: { TotalDPS: 51000, TotalEHP: 15000 } })
    );
    expect(total.ok && total.data.vitals.dps).toBe(51000);

    const withDot = decodePob2Input(
      createSamplePob2Xml({ stats: { WithDotDPS: 44100, TotalEHP: 15000 } })
    );
    expect(withDot.ok && withDot.data.vitals.dps).toBe(44100);
  });

  it("defaults unreserved Spirit to total Spirit when SpiritUnreserved is omitted", () => {
    const result = decodePob2Input(
      createSamplePob2Xml({ stats: { TotalDPS: 10000, TotalEHP: 5000, Spirit: 100 } })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.vitals.spirit).toEqual({
      total: 100,
      unreserved: 100,
      reserved: 0
    });
  });

  it("decodes URL-safe Base64 + zlib PoB2 share codes including whitespace and stripped padding", () => {
    const xml = createSamplePob2Xml();
    const rawResult = decodePob2Input(xml);
    const shareCode = encodePob2ShareCode(xml);
    const unpaddedWithWhitespace = `${shareCode.replace(/=+$/, "").slice(0, 40)}\n  ${shareCode.replace(/=+$/, "").slice(40)}`;

    const shareResult = decodePob2Input(unpaddedWithWhitespace);

    expect(rawResult.ok).toBe(true);
    expect(shareResult.ok).toBe(true);
    if (!rawResult.ok || !shareResult.ok) return;
    expect(shareResult.data).toEqual(rawResult.data);
  });

  it("extracts equipped items (including MAGIC baseType), skills with socket counts, jewels, passive nodes, and notes", () => {
    const result = decodePob2Input(
      createSamplePob2Xml({ activeItemSet: 1, activeSkillSet: 1, activeSpec: 1 })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.items).toHaveLength(3);
    expect(result.data.items[0]).toMatchObject({
      id: 1,
      slot: "Weapon 1",
      rarity: "RARE",
      name: "Tempest Edge",
      baseType: "Piercing Dagger"
    });
    expect(result.data.items[2]).toMatchObject({
      id: 3,
      slot: "Flask 1",
      rarity: "MAGIC",
      name: "Seething Life Flask",
      baseType: "Ultimate Life Flask"
    });
    expect(result.data.items[0]?.rawText).toContain("+42% increased Physical Damage");
    expect(result.data.items[0]?.rawText).toContain("+14% increased Attack Speed");
    expect(result.data.items.map((item) => item.slot)).toEqual(["Weapon 1", "Ring 1", "Flask 1"]);

    expect(result.data.skills).toEqual([
      {
        slot: "Weapon 1",
        label: "Main Attack",
        enabled: true,
        mainActiveSkill: 1,
        socketCount: 3,
        gems: [
          {
            nameSpec: "Whirling Blades",
            skillId: "WhirlingBlades",
            gemId: "Metadata/Items/Gems/SkillGemWhirlingBlades",
            level: 19,
            quality: 20,
            enabled: true
          },
          {
            nameSpec: "Martial Tempo",
            skillId: "MartialTempo",
            gemId: "Metadata/Items/Gems/SkillGemMartialTempo",
            level: 1,
            quality: 0,
            enabled: true
          },
          {
            nameSpec: "Concentrated Effect",
            skillId: "ConcentratedEffect",
            gemId: "Metadata/Items/Gems/SkillGemConcentratedEffect",
            level: 1,
            quality: 0,
            enabled: false
          }
        ]
      },
      {
        slot: "Helmet",
        label: "Spirit Aura",
        enabled: true,
        mainActiveSkill: 1,
        socketCount: 1,
        gems: [
          {
            nameSpec: "Ghost Dance",
            skillId: "GhostDance",
            gemId: "Metadata/Items/Gems/SkillGemGhostDance",
            level: 18,
            quality: 10,
            enabled: true
          }
        ]
      }
    ]);

    expect(result.data.jewels).toHaveLength(1);
    expect(result.data.jewels[0]).toMatchObject({
      nodeId: 26725,
      itemId: 10,
      rarity: "RARE",
      name: "Viper Heart",
      baseType: "Emerald"
    });

    expect(result.data.passiveTree).toEqual({
      activeSpec: 1,
      title: "Infiltrator Tree",
      treeVersion: "0_1",
      classId: 6,
      ascendClassId: 2,
      nodes: [1234, 5678, 9012, 26725]
    });

    expect(result.data.notes).toBe("Follow Immortal Defensive Swap once Spirit reaches 160.");
  });

  it("handles Item Class headers, single-line rare items, direct Slot elements, gem count, whitespace level, and missing Spec", () => {
    const xml = `<PathOfBuilding2>
      <Build level="   " className="Shadow" ascendClassName="" mainSocketGroup="1"/>
      <Items>
        <Item id="1">
Item Class: Rings
Rarity: RARE
Solo Band
+24% to Fire Resistance
        </Item>
        <Slot name="Ring 1" itemId="1"/>
      </Items>
      <Skills>
        <Skill enabled="true" slot="Ring 1" label="Test" mainActiveSkill="1">
          <Gem nameSpec="Spark" skillId="Spark" gemId="SparkGem" level="20" quality="0" enabled="true" count="3"/>
        </Skill>
      </Skills>
    </PathOfBuilding2>`;

    const result = decodePob2Input(xml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.build.level).toBe(1);
    expect(result.data.items).toHaveLength(1);
    expect(result.data.items[0]).toMatchObject({
      rarity: "RARE",
      name: "Solo Band",
      baseType: "Solo Band"
    });
    expect(result.data.skills[0]?.socketCount).toBe(1);
    expect(result.data.skills[0]?.gems[0]?.count).toBe(3);
    expect(result.data.passiveTree.activeSpec).toBe(0);
  });

  it("respects non-default activeItemSet, activeSkillSet, and activeSpec selections", () => {
    const result = decodePob2Input(
      createSamplePob2Xml({ activeItemSet: 2, activeSkillSet: 2, activeSpec: 2 })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.items.map((item) => item.id)).toEqual([2]);
    expect(result.data.skills.map((group) => group.label)).toEqual(["Starter"]);
    expect(result.data.passiveTree.title).toBe("Leveling Tree");
    expect(result.data.passiveTree.nodes).toEqual([100, 101]);
    expect(result.data.jewels).toEqual([]);
  });

  it("parses direct Skill elements when Skills has no SkillSet wrapper", () => {
    const result = decodePob2Input(createSamplePob2Xml({ includeDirectSkillsWithoutSkillSet: true }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.skills).toHaveLength(1);
    expect(result.data.skills[0]?.socketCount).toBe(2);
    expect(result.data.skills[0]?.gems.map((g) => g.nameSpec)).toEqual([
      "Whirling Blades",
      "Martial Tempo"
    ]);
  });

  it("rejects empty or whitespace-only input", () => {
    const result = decodePob2Input("   \n\t  ");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("EMPTY_INPUT");
  });

  it("rejects invalid Base64 or non-zlib garbage share codes", () => {
    const garbage = decodePob2Input("not!valid@share#code");
    expect(garbage.ok).toBe(false);
    if (!garbage.ok) expect(garbage.error.code).toBe("INVALID_SHARE_CODE");

    const plainBase64 = decodePob2Input(Buffer.from("hello world not zlib").toString("base64"));
    expect(plainBase64.ok).toBe(false);
    if (!plainBase64.ok) expect(plainBase64.error.code).toBe("INVALID_SHARE_CODE");
  });

  it("rejects malformed XML and DOCTYPE entity declarations", () => {
    const malformed = decodePob2Input('<PathOfBuilding2><Build level="88"></PathOfBuilding2>');
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.error.code).toBe("INVALID_XML");

    const doctype = decodePob2Input(
      '<!DOCTYPE PathOfBuilding2 [<!ENTITY x "boom">]><PathOfBuilding2><Build level="88"/></PathOfBuilding2>'
    );
    expect(doctype.ok).toBe(false);
    if (!doctype.ok) {
      expect(doctype.error.code).toBe("INVALID_XML");
      expect(doctype.error.message).toMatch(/DOCTYPE/i);
    }
  });

  it("rejects PoB1 PathOfBuilding and non-PoB2 root elements", () => {
    const pob1 = decodePob2Input('<PathOfBuilding><Build level="90"/></PathOfBuilding>');
    expect(pob1.ok).toBe(false);
    if (!pob1.ok) {
      expect(pob1.error.code).toBe("UNSUPPORTED_ROOT");
      expect(pob1.error.message).toContain("PathOfBuilding2");
    }

    const other = decodePob2Input("<Foo><Bar/></Foo>");
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.error.code).toBe("UNSUPPORTED_ROOT");
  });

  it("rejects PathOfBuilding2 XML missing the Build section", () => {
    const result = decodePob2Input("<PathOfBuilding2><Notes>Hi</Notes></PathOfBuilding2>");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("MISSING_BUILD_DATA");
  });
});
