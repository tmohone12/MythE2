import type { FieldValues, FileType, World, WorldFile } from "./types";

const TYPE_CHARACTER = "type-character";
const TYPE_PLACE = "type-place";

/** Built-in faction type. Authoring tools should reuse this schema rather than inventing fields. */
export const TYPE_FACTION = "type-faction";

export const FACTION_TYPE: FileType = {
  id: TYPE_FACTION,
  slug: "faction",
  name: "Faction",
  builtIn: true,
  designation: null,
  fields: [
    {
      key: "explanation",
      label: "Explanation",
      kind: "longtext",
      role: "explanation",
      required: true,
    },
    { key: "goals", label: "Goals", kind: "longtext", required: true },
    {
      key: "holdings",
      label: "Holdings",
      kind: "referenceList",
      targetTypeId: TYPE_PLACE,
    },
    {
      key: "members",
      label: "Members",
      kind: "referenceList",
      targetTypeId: TYPE_CHARACTER,
    },
    {
      key: "rivals",
      label: "Rivals",
      kind: "referenceList",
      targetTypeId: TYPE_FACTION,
    },
    {
      key: "allies",
      label: "Allies",
      kind: "referenceList",
      targetTypeId: TYPE_FACTION,
    },
    { key: "resource", label: "Resource", kind: "text" },
    { key: "stock", label: "Stock", kind: "number" },
    { key: "pressure_kind", label: "Pressure", kind: "text", required: true },
    { key: "pressure_level", label: "Pressure level", kind: "number", required: true },
    { key: "pressure_threshold", label: "Pressure threshold", kind: "number", required: true },
    { key: "pressure_note", label: "Pressure note", kind: "longtext" },
  ],
};

export const PRESSURE_KINDS = ["debt", "rival", "failed_harvest", "levy", "shortage"] as const;

export type PressureKind = (typeof PRESSURE_KINDS)[number] | string;

export interface FactionPressure {
  kind: PressureKind;
  level: number;
  threshold: number;
  note: string;
}

/** Canonical faction facts parsed from a typed vault record. */
export interface FactionRecord {
  id: string;
  slug: string;
  name: string;
  lore: string;
  goals: string;
  holdings: string[];
  members: string[];
  rivals: string[];
  allies: string[];
  resource: string;
  stock: number;
  pressure: FactionPressure;
}

export interface FactionRuntime {
  id: string;
  stock: number;
  pressureLevel: number;
  pressureThreshold: number;
  pressureKind: string;
  fired: boolean;
}

function text(values: FieldValues, key: string): string {
  const value = values[key];
  return typeof value === "string" ? value.trim() : "";
}

function list(values: FieldValues, key: string): string[] {
  const value = values[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "") : [];
}

function num(values: FieldValues, key: string, fallback = 0): number {
  const value = values[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function isFactionFile(file: WorldFile): boolean {
  return file.typeId === TYPE_FACTION;
}

export function parseFaction(file: WorldFile): FactionRecord {
  if (!isFactionFile(file)) {
    throw new Error(`${file.name} is not a faction record.`);
  }
  const threshold = num(file.values, "pressure_threshold", 1);
  const level = num(file.values, "pressure_level", 0);
  if (!Number.isInteger(threshold) || threshold < 1) {
    throw new Error(`${file.name} needs a whole pressure threshold of at least 1.`);
  }
  if (!Number.isInteger(level) || level < 0) {
    throw new Error(`${file.name} needs a whole pressure level of 0 or more.`);
  }
  const kind = text(file.values, "pressure_kind");
  if (!kind) throw new Error(`${file.name} needs a pressure kind.`);
  return {
    id: file.id,
    slug: file.slug,
    name: file.name,
    lore: text(file.values, "explanation"),
    goals: text(file.values, "goals"),
    holdings: list(file.values, "holdings"),
    members: list(file.values, "members"),
    rivals: list(file.values, "rivals"),
    allies: list(file.values, "allies"),
    resource: text(file.values, "resource") || "influence",
    stock: Math.max(0, Math.trunc(num(file.values, "stock", 0))),
    pressure: {
      kind,
      level,
      threshold,
      note: text(file.values, "pressure_note"),
    },
  };
}

export function listFactions(world: World): FactionRecord[] {
  return world.files.filter(isFactionFile).map(parseFaction).sort((left, right) => left.id.localeCompare(right.id));
}

export function factionRuntimeFromWorld(world: World): Record<string, FactionRuntime> {
  const runtime: Record<string, FactionRuntime> = {};
  for (const faction of listFactions(world)) {
    runtime[faction.id] = {
      id: faction.id,
      stock: faction.stock,
      pressureLevel: faction.pressure.level,
      pressureThreshold: faction.pressure.threshold,
      pressureKind: faction.pressure.kind,
      fired: false,
    };
  }
  return runtime;
}

export function validateFactionWorld(world: World): void {
  const factions = listFactions(world);
  const ids = new Set(factions.map((item) => item.id));
  const places = new Set(world.files.filter((file) => file.typeId === TYPE_PLACE).map((file) => file.id));
  const characters = new Set(world.files.filter((file) => file.typeId === TYPE_CHARACTER).map((file) => file.id));
  for (const faction of factions) {
    for (const placeId of faction.holdings) {
      if (!places.has(placeId)) throw new Error(`${faction.name} holds a missing place.`);
    }
    for (const memberId of faction.members) {
      if (!characters.has(memberId)) throw new Error(`${faction.name} lists a missing member.`);
    }
    for (const rivalId of faction.rivals) {
      if (!ids.has(rivalId)) throw new Error(`${faction.name} names a missing rival faction.`);
    }
    for (const allyId of faction.allies) {
      if (!ids.has(allyId)) throw new Error(`${faction.name} names a missing allied faction.`);
    }
  }
}
