export type Pob2DecodeErrorCode =
  | "EMPTY_INPUT"
  | "INVALID_SHARE_CODE"
  | "INVALID_XML"
  | "UNSUPPORTED_ROOT"
  | "MISSING_BUILD_DATA";

export interface Pob2DecodeError {
  code: Pob2DecodeErrorCode;
  message: string;
}

export interface Pob2BuildMetadata {
  level: number;
  className: string;
  ascendClassName: string;
  mainSocketGroup: number;
}

export interface Pob2Resistances {
  fire: number;
  cold: number;
  lightning: number;
  chaos: number;
  fireOverCap?: number;
  coldOverCap?: number;
  lightningOverCap?: number;
  chaosOverCap?: number;
}

export interface Pob2Attributes {
  str: number;
  dex: number;
  int: number;
  strReq: number;
  dexReq: number;
  intReq: number;
}

export interface Pob2Spirit {
  total: number;
  unreserved: number;
  reserved: number;
}

export interface Pob2Vitals {
  dps: number;
  ehp: number;
  life: number;
  energyShield: number;
  resistances: Pob2Resistances;
  attributes: Pob2Attributes;
  spirit: Pob2Spirit;
}

export interface Pob2Item {
  id: number;
  slot: string;
  rarity: string;
  name: string;
  baseType: string;
  rawText: string;
}

export interface Pob2Gem {
  nameSpec: string;
  skillId: string;
  gemId: string;
  level: number;
  quality: number;
  enabled: boolean;
  count?: number;
}

export interface Pob2SkillGroup {
  slot: string;
  label: string;
  enabled: boolean;
  mainActiveSkill: number;
  socketCount: number;
  gems: Pob2Gem[];
}

export interface Pob2Jewel {
  nodeId: number;
  itemId: number;
  rarity: string;
  name: string;
  baseType: string;
  rawText: string;
}

export interface Pob2PassiveTree {
  activeSpec: number;
  title: string;
  treeVersion: string;
  classId: number;
  ascendClassId: number;
  nodes: number[];
}

export interface ParsedPob2Build {
  rawXml: string;
  build: Pob2BuildMetadata;
  vitals: Pob2Vitals;
  items: Pob2Item[];
  skills: Pob2SkillGroup[];
  jewels: Pob2Jewel[];
  passiveTree: Pob2PassiveTree;
  notes: string;
}

export type Pob2DecodeResult =
  | { ok: true; data: ParsedPob2Build }
  | { ok: false; error: Pob2DecodeError };
