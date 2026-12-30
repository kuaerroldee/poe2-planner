import { deflateSync } from "node:zlib";

export function encodePob2ShareCode(xml: string): string {
  return deflateSync(Buffer.from(xml.trim(), "utf8"))
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}

export interface SampleBuildOptions {
  level?: number;
  className?: string;
  ascendClassName?: string;
  mainSocketGroup?: number;
  stats?: Record<string, number>;
  activeItemSet?: number;
  activeSkillSet?: number;
  activeSpec?: number;
  nodes?: number[];
  notes?: string;
  includeDirectSkillsWithoutSkillSet?: boolean;
}

const DEFAULT_STATS: Record<string, number> = {
  FullDPS: 142800,
  CombinedDPS: 138400,
  TotalDPS: 121500,
  TotalEHP: 28500,
  Life: 1920,
  EnergyShield: 2450,
  FireResist: 64,
  FireResistOverCap: 0,
  ColdResist: 75,
  ColdResistOverCap: 12,
  LightningResist: 75,
  LightningResistOverCap: 8,
  ChaosResist: 25,
  ChaosResistOverCap: 0,
  Str: 94,
  ReqStr: 96,
  Dex: 185,
  ReqDex: 170,
  Int: 142,
  ReqInt: 140,
  Spirit: 130,
  SpiritUnreserved: 30
};

export function createSamplePob2Xml(options: SampleBuildOptions = {}): string {
  const {
    level = 88,
    className = "Shadow",
    ascendClassName = "Infiltrator",
    mainSocketGroup = 1,
    stats = DEFAULT_STATS,
    activeItemSet = 1,
    activeSkillSet = 1,
    activeSpec = 1,
    nodes = [1234, 5678, 9012, 26725],
    notes = "Follow Immortal Defensive Swap once Spirit reaches 160.",
    includeDirectSkillsWithoutSkillSet = false
  } = options;

  const statLines = Object.entries(stats)
    .map(([stat, value]) => `    <PlayerStat stat="${stat}" value="${value}"/>`)
    .join("\n");

  const skillsXml = includeDirectSkillsWithoutSkillSet
    ? `  <Skills>
    <Skill enabled="true" slot="Body Armour" label="Main Attack" mainActiveSkill="1">
      <Gem nameSpec="Whirling Blades" skillId="WhirlingBlades" gemId="Metadata/Items/Gems/SkillGemWhirlingBlades" level="19" quality="20" enabled="true"/>
      <Gem nameSpec="Martial Tempo" skillId="MartialTempo" gemId="Metadata/Items/Gems/SkillGemMartialTempo" level="1" quality="0" enabled="true"/>
    </Skill>
  </Skills>`
    : `  <Skills activeSkillSet="${activeSkillSet}">
    <SkillSet id="1" title="Endgame">
      <Skill enabled="true" slot="Weapon 1" label="Main Attack" mainActiveSkill="1">
        <Gem nameSpec="Whirling Blades" skillId="WhirlingBlades" gemId="Metadata/Items/Gems/SkillGemWhirlingBlades" level="19" quality="20" enabled="true"/>
        <Gem nameSpec="Martial Tempo" skillId="MartialTempo" gemId="Metadata/Items/Gems/SkillGemMartialTempo" level="1" quality="0" enabled="true"/>
        <Gem nameSpec="Concentrated Effect" skillId="ConcentratedEffect" gemId="Metadata/Items/Gems/SkillGemConcentratedEffect" level="1" quality="0" enabled="false"/>
      </Skill>
      <Skill enabled="true" slot="Helmet" label="Spirit Aura" mainActiveSkill="1">
        <Gem nameSpec="Ghost Dance" skillId="GhostDance" gemId="Metadata/Items/Gems/SkillGemGhostDance" level="18" quality="10" enabled="true"/>
      </Skill>
    </SkillSet>
    <SkillSet id="2" title="Leveling">
      <Skill enabled="true" slot="" label="Starter" mainActiveSkill="1">
        <Gem nameSpec="Slash" skillId="Slash" gemId="Metadata/Items/Gems/SkillGemSlash" level="5" quality="0" enabled="true"/>
      </Skill>
    </SkillSet>
  </Skills>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="${level}" className="${className}" ascendClassName="${ascendClassName}" mainSocketGroup="${mainSocketGroup}">
${statLines}
  </Build>
  <Items activeItemSet="${activeItemSet}">
    <Item id="1">
Rarity: RARE
Tempest Edge
Piercing Dagger
Sockets: R R
Implicits: 1
+20% to Critical Strike Chance
+42% increased Physical Damage
+14% increased Attack Speed
      <ModRange id="1" range="0.5"/>
    </Item>
    <Item id="2">
Rarity: RARE
Ember Coil
Ruby Ring
Implicits: 1
+24% to Fire Resistance
+58 to maximum Life
+16 to Strength
    </Item>
    <Item id="3">
Rarity: MAGIC
Seething Life Flask
Ultimate Life Flask
Implicits: 0
Instant Recovery
    </Item>
    <Item id="10">
Rarity: RARE
Viper Heart
Emerald
Implicits: 0
+8% increased Attack Speed
+12% increased Critical Hit Chance
    </Item>
    <ItemSet id="1" title="Current Gear">
      <Slot name="Weapon 1" itemId="1"/>
      <Slot name="Weapon 2" itemId="0"/>
      <Slot name="Ring 1" itemId="2"/>
      <Slot name="Flask 1" itemId="3"/>
    </ItemSet>
    <ItemSet id="2" title="Backup Gear">
      <Slot name="Weapon 1" itemId="2"/>
    </ItemSet>
  </Items>
${skillsXml}
  <Tree activeSpec="${activeSpec}">
    <Spec title="Infiltrator Tree" treeVersion="0_1" classId="6" ascendClassId="2" nodes="${nodes.join(",")}">
      <Sockets>
        <Socket nodeId="26725" itemId="10"/>
        <Socket nodeId="99999" itemId="0"/>
      </Sockets>
    </Spec>
    <Spec title="Leveling Tree" treeVersion="0_1" classId="6" ascendClassId="0" nodes="100,101">
      <Sockets/>
    </Spec>
  </Tree>
  <Notes>${notes}</Notes>
</PathOfBuilding2>`;
}

export function createAltProfilePob2Xml(): string {
  return createSamplePob2Xml({
    level: 76,
    className: "Monk",
    ascendClassName: "Invoker",
    stats: {
      CombinedDPS: 68200,
      TotalDPS: 62000,
      TotalEHP: 19400,
      Life: 1410,
      EnergyShield: 980,
      FireResist: 75,
      ColdResist: 61,
      LightningResist: 72,
      ChaosResist: 10,
      Str: 78,
      ReqStr: 74,
      Dex: 164,
      ReqDex: 160,
      Int: 132,
      ReqInt: 135,
      Spirit: 100,
      SpiritUnreserved: -5
    },
    nodes: [200, 201, 202],
    notes: "Invoker leveling snapshot."
  });
}
