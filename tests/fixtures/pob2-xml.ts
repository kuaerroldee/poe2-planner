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

export interface DiffFixtureOverrides {
  spirit?: number;
  spiritUnreserved?: number;
  fireResist?: number;
  coldResist?: number;
  lightningResist?: number;
  chaosResist?: number;
  str?: number;
  reqStr?: number;
  dex?: number;
  reqDex?: number;
  int?: number;
  reqInt?: number;
  treeVersion?: string;
}

export function createDiffSnapshotPob2Xml(overrides: DiffFixtureOverrides = {}): string {
  const {
    spirit = 130,
    spiritUnreserved = 30,
    fireResist = 64,
    coldResist = 75,
    lightningResist = 75,
    chaosResist = 25,
    str = 94,
    reqStr = 96,
    dex = 185,
    reqDex = 170,
    int = 142,
    reqInt = 140,
    treeVersion = "0_1"
  } = overrides;

  return `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="88" className="Shadow" ascendClassName="Infiltrator" mainSocketGroup="1">
    <PlayerStat stat="FullDPS" value="142800"/>
    <PlayerStat stat="TotalEHP" value="28500"/>
    <PlayerStat stat="Life" value="1920"/>
    <PlayerStat stat="EnergyShield" value="2450"/>
    <PlayerStat stat="FireResist" value="${fireResist}"/>
    <PlayerStat stat="ColdResist" value="${coldResist}"/>
    <PlayerStat stat="LightningResist" value="${lightningResist}"/>
    <PlayerStat stat="ChaosResist" value="${chaosResist}"/>
    <PlayerStat stat="Str" value="${str}"/>
    <PlayerStat stat="ReqStr" value="${reqStr}"/>
    <PlayerStat stat="Dex" value="${dex}"/>
    <PlayerStat stat="ReqDex" value="${reqDex}"/>
    <PlayerStat stat="Int" value="${int}"/>
    <PlayerStat stat="ReqInt" value="${reqInt}"/>
    <PlayerStat stat="Spirit" value="${spirit}"/>
    <PlayerStat stat="SpiritUnreserved" value="${spiritUnreserved}"/>
  </Build>
  <Items activeItemSet="1">
    <Item id="1">
Rarity: RARE
Tempest Edge
Piercing Dagger
Sockets: S S
Implicits: 1
+20% to Critical Strike Chance
+42% increased Physical Damage
+10% increased Attack Speed
{rune}Desert Rune: +12% to Fire Resistance
    </Item>
    <Item id="2">
Rarity: RARE
Basic Coat
Sleek Jacket
Implicits: 0
+50 to maximum Life
+120 to Evasion Rating
    </Item>
    <Item id="3">
Rarity: RARE
Plain Chain
Jade Amulet
Implicits: 1
+15 to Dexterity
{enchant}Allocates Quickstep
+40 to maximum Life
+10 to Strength
    </Item>
    <Item id="4">
Rarity: RARE
Ember Coil
Ruby Ring
Implicits: 1
+20% to Fire Resistance
+45 to maximum Life
    </Item>
    <Item id="5">
Rarity: MAGIC
Seething Life Flask
Ultimate Life Flask
Implicits: 0
Instant Recovery
    </Item>
    <Item id="6">
Rarity: MAGIC
Thawing Charm
Thawing Charm
Implicits: 0
Used when you become Frozen
    </Item>
    <Item id="10">
Rarity: RARE
Starter Shard
Emerald
Implicits: 0
+6% increased Attack Speed
    </Item>
    <ItemSet id="1" title="Current Gear">
      <Slot name="Weapon 1" itemId="1"/>
      <Slot name="Body Armour" itemId="2"/>
      <Slot name="Amulet" itemId="3"/>
      <Slot name="Ring 1" itemId="4"/>
      <Slot name="Flask 1" itemId="5"/>
      <Slot name="Charm 1" itemId="6"/>
    </ItemSet>
  </Items>
  <Skills activeSkillSet="1">
    <SkillSet id="1" title="Endgame">
      <Skill enabled="true" slot="Weapon 1" label="Main Attack" mainActiveSkill="1">
        <Gem nameSpec="Whirling Blades" skillId="WhirlingBlades" gemId="Metadata/Items/Gems/SkillGemWhirlingBlades" level="18" quality="10" enabled="true"/>
        <Gem nameSpec="Martial Tempo" skillId="MartialTempo" gemId="Metadata/Items/Gems/SkillGemMartialTempo" level="1" quality="0" enabled="true"/>
        <Gem nameSpec="Close Combat" skillId="CloseCombat" gemId="Metadata/Items/Gems/SkillGemCloseCombat" level="1" quality="0" enabled="true"/>
      </Skill>
      <Skill enabled="true" slot="Helmet" label="Spirit Aura" mainActiveSkill="1">
        <Gem nameSpec="Ghost Dance" skillId="GhostDance" gemId="Metadata/Items/Gems/SkillGemGhostDance" level="18" quality="10" enabled="true"/>
      </Skill>
    </SkillSet>
  </Skills>
  <Tree activeSpec="1">
    <Spec title="Infiltrator Current" treeVersion="${treeVersion}" classId="6" ascendClassId="2" nodes="1001,1002,1003,26725">
      <Sockets>
        <Socket nodeId="26725" itemId="10"/>
      </Sockets>
    </Spec>
  </Tree>
  <Notes>Current character baseline.</Notes>
</PathOfBuilding2>`;
}

export function createTargetBuildPob2Xml(treeVersion = "0_1"): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="95" className="Shadow" ascendClassName="Infiltrator" mainSocketGroup="1">
    <PlayerStat stat="FullDPS" value="320000"/>
    <PlayerStat stat="TotalEHP" value="62000"/>
    <PlayerStat stat="Life" value="2400"/>
    <PlayerStat stat="EnergyShield" value="4800"/>
    <PlayerStat stat="FireResist" value="75"/>
    <PlayerStat stat="ColdResist" value="75"/>
    <PlayerStat stat="LightningResist" value="75"/>
    <PlayerStat stat="ChaosResist" value="50"/>
    <PlayerStat stat="Str" value="120"/>
    <PlayerStat stat="ReqStr" value="114"/>
    <PlayerStat stat="Dex" value="210"/>
    <PlayerStat stat="ReqDex" value="180"/>
    <PlayerStat stat="Int" value="160"/>
    <PlayerStat stat="ReqInt" value="150"/>
    <PlayerStat stat="Spirit" value="160"/>
    <PlayerStat stat="SpiritUnreserved" value="15"/>
  </Build>
  <Items activeItemSet="1">
    <Item id="1">
Rarity: RARE
Nightfall Fang
Piercing Dagger
Sockets: S S
Implicits: 1
+25% to Critical Strike Chance
+95% increased Physical Damage
+22% increased Attack Speed
{rune}Iron Rune: +20% increased Physical Damage
{rune}Desert Rune: +12% to Fire Resistance
    </Item>
    <Item id="2">
Rarity: RARE
Immortal Shroud
Sleek Jacket
Implicits: 0
+48 to Spirit
+95 to maximum Life
+350 to Evasion Rating
+180 to Energy Shield
    </Item>
    <Item id="3">
Rarity: RARE
Solar Pendant
Solar Amulet
Implicits: 1
+15 to Spirit
{enchant}Allocates Subterfuge Mask
+24 to Strength
+32 to Spirit
+70 to maximum Life
    </Item>
    <Item id="4">
Rarity: RARE
Ashen Band
Ruby Ring
Implicits: 1
+28% to Fire Resistance
+36% to Fire Resistance
+28% to Chaos Resistance
+18 to Strength
+72 to maximum Life
    </Item>
    <Item id="5">
Rarity: MAGIC
Seething Life Flask
Ultimate Life Flask
Implicits: 0
Instant Recovery
    </Item>
    <Item id="6">
Rarity: UNIQUE
Stone Charm of Steadfastness
Stone Charm
Implicits: 0
Used when you become Stunned
Immune to Stuns
    </Item>
    <Item id="10">
Rarity: RARE
Immortal Recoup
Emerald
Implicits: 0
12% of Damage Taken Recouped as Life
+10% increased Attack Speed
+14% increased Critical Hit Chance
    </Item>
    <ItemSet id="1" title="Immortal Version">
      <Slot name="Weapon 1" itemId="1"/>
      <Slot name="Body Armour" itemId="2"/>
      <Slot name="Amulet" itemId="3"/>
      <Slot name="Ring 1" itemId="4"/>
      <Slot name="Flask 1" itemId="5"/>
      <Slot name="Charm 1" itemId="6"/>
    </ItemSet>
  </Items>
  <Skills activeSkillSet="1">
    <SkillSet id="1" title="Immortal">
      <Skill enabled="true" slot="Weapon 1" label="Main Attack" mainActiveSkill="1">
        <Gem nameSpec="Whirling Blades" skillId="WhirlingBlades" gemId="Metadata/Items/Gems/SkillGemWhirlingBlades" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Martial Tempo" skillId="MartialTempo" gemId="Metadata/Items/Gems/SkillGemMartialTempo" level="1" quality="0" enabled="true"/>
        <Gem nameSpec="Close Combat" skillId="CloseCombat" gemId="Metadata/Items/Gems/SkillGemCloseCombat" level="1" quality="0" enabled="true"/>
        <Gem nameSpec="Concentrated Effect" skillId="ConcentratedEffect" gemId="Metadata/Items/Gems/SkillGemConcentratedEffect" level="1" quality="0" enabled="true"/>
        <Gem nameSpec="Inevitability" skillId="Inevitability" gemId="Metadata/Items/Gems/SkillGemInevitability" level="1" quality="0" enabled="true"/>
      </Skill>
      <Skill enabled="true" slot="Helmet" label="Spirit Aura" mainActiveSkill="1">
        <Gem nameSpec="Ghost Dance" skillId="GhostDance" gemId="Metadata/Items/Gems/SkillGemGhostDance" level="20" quality="20" enabled="true"/>
      </Skill>
      <Skill enabled="true" slot="Boots" label="Curse" mainActiveSkill="1">
        <Gem nameSpec="Despair" skillId="Despair" gemId="Metadata/Items/Gems/SkillGemDespair" level="19" quality="20" enabled="true"/>
      </Skill>
    </SkillSet>
  </Skills>
  <Tree activeSpec="1">
    <Spec title="Peuget2 Immortal Whirling Blades" treeVersion="${treeVersion}" classId="6" ascendClassId="2" nodes="1001,1002,2001,2002,2003,26725">
      <Sockets>
        <Socket nodeId="26725" itemId="10"/>
      </Sockets>
    </Spec>
  </Tree>
  <Notes>Immortal Defensive Swap requires 160 Spirit before swapping pieces together.</Notes>
</PathOfBuilding2>`;
}

