import type { FieldDef, FieldValues, FileType, World, WorldFile } from "./types";
import type { FactionProjectRuntime, FactionRuntime } from "@/engine/types";

const TYPE_CHARACTER = "type-character";
const TYPE_PLACE = "type-place";

/** Built-in faction type. Authoring tools should reuse this schema rather than inventing fields. */
export const TYPE_FACTION = "type-faction";

export const FACTION_AGENDA_FIELDS: FieldDef[] = [
  { key: "strength", label: "Strength", kind: "number" },
  { key: "attitudePlayer", label: "Attitude toward the player", kind: "number" },
  { key: "attitudes", label: "Attitudes toward other factions", kind: "longtext" },
  { key: "projects", label: "Projects", kind: "longtext" },
];

export const CHARACTER_OFFSCREEN_FIELDS: FieldDef[] = [
  { key: "offscreenGoal", label: "Off-screen goal", kind: "text" },
];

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
    ...FACTION_AGENDA_FIELDS,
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

export interface FactionProjectSeed {
  id: string;
  title: string;
  goal: string;
  progress: number;
  placeId: string | null;
  visible: boolean;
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
  strength: number;
  attitudePlayer: number;
  attitudes: Record<string, number>;
  projects: FactionProjectSeed[];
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

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function parseJsonArray(raw: string): unknown[] {
  if (!raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function defaultFactionProject(factionId: string, goals: string, placeId: string | null): FactionProjectSeed {
  const title = goals.trim().split(/[.!?]/)[0]?.trim() || "Pursue standing goals";
  return {
    id: `proj-${factionId}-goals`,
    title: title.slice(0, 80),
    goal: goals.trim() || title,
    progress: 0,
    placeId,
    visible: true,
  };
}

export function parseFactionProjects(raw: string, factionId: string, goals: string, placeId: string | null): FactionProjectSeed[] {
  const items = parseJsonArray(raw);
  const projects: FactionProjectSeed[] = [];
  for (const [index, item] of items.entries()) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" && row.id.trim() ? row.id.trim() : `proj-${factionId}-${index + 1}`;
    const title = typeof row.title === "string" && row.title.trim() ? row.title.trim() : "";
    if (!title) continue;
    projects.push({
      id,
      title: title.slice(0, 80),
      goal: typeof row.goal === "string" && row.goal.trim() ? row.goal.trim() : title,
      progress: clamp(typeof row.progress === "number" ? row.progress : 0, 0, 100),
      placeId: typeof row.placeId === "string" && row.placeId.trim() ? row.placeId.trim() : placeId,
      visible: row.visible !== false,
    });
  }
  return projects.length ? projects.slice(0, 6) : [defaultFactionProject(factionId, goals, placeId)];
}

export function parseFactionAttitudes(
  raw: string,
  rivals: string[],
  allies: string[],
): Record<string, number> {
  const attitudes: Record<string, number> = {};
  for (const id of rivals) attitudes[id] = -40;
  for (const id of allies) attitudes[id] = 40;
  const parsed = parseJsonObject(raw);
  if (!parsed) return attitudes;
  for (const [id, value] of Object.entries(parsed)) {
    if (typeof value === "number" && Number.isFinite(value)) attitudes[id] = clamp(value, -100, 100);
  }
  return attitudes;
}

export function isFactionFile(file: WorldFile): boolean {
  return file.typeId === TYPE_FACTION;
}

export function parseFaction(file: WorldFile): FactionRecord {
  if (!isFactionFile(file)) {
    throw new Error(`${file.name} is not a faction record.`);
  }
  const threshold = Math.max(1, Math.trunc(num(file.values, "pressure_threshold", 3)));
  const level = Math.max(0, Math.trunc(num(file.values, "pressure_level", 0)));
  const kind = text(file.values, "pressure_kind") || "pressure";
  const goals = text(file.values, "goals");
  const holdings = list(file.values, "holdings");
  const rivals = list(file.values, "rivals");
  const allies = list(file.values, "allies");
  const stock = Math.max(0, Math.trunc(num(file.values, "stock", 0)));
  return {
    id: file.id,
    slug: file.slug,
    name: file.name,
    lore: text(file.values, "explanation"),
    goals,
    holdings,
    members: list(file.values, "members"),
    rivals,
    allies,
    resource: text(file.values, "resource") || "influence",
    stock,
    pressure: {
      kind,
      level,
      threshold,
      note: text(file.values, "pressure_note"),
    },
    strength: clamp(num(file.values, "strength", Math.max(1, stock || 10)), 1, 100),
    attitudePlayer: clamp(num(file.values, "attitudePlayer", 0), -100, 100),
    attitudes: parseFactionAttitudes(text(file.values, "attitudes"), rivals, allies),
    projects: parseFactionProjects(text(file.values, "projects"), file.id, goals, holdings[0] ?? null),
  };
}

export function listFactions(world: World): FactionRecord[] {
  return world.files.filter(isFactionFile).map(parseFaction).sort((left, right) => left.id.localeCompare(right.id));
}

export function runtimeFromFaction(faction: FactionRecord): FactionRuntime {
  return {
    id: faction.id,
    stock: faction.stock,
    pressureLevel: faction.pressure.level,
    pressureThreshold: faction.pressure.threshold,
    pressureKind: faction.pressure.kind,
    fired: false,
    strength: faction.strength,
    attitudeToPlayer: faction.attitudePlayer,
    attitudes: { ...faction.attitudes },
    projects: faction.projects.map((project) => ({
      ...project,
      status: "active" as const,
    })),
  };
}

export function upgradeFactionRuntime(runtime: FactionRuntime, faction?: FactionRecord | null): FactionRuntime {
  const fallback = faction ? runtimeFromFaction(faction) : null;
  return {
    ...runtime,
    strength: runtime.strength ?? fallback?.strength ?? Math.max(1, runtime.stock || 10),
    attitudeToPlayer: runtime.attitudeToPlayer ?? fallback?.attitudeToPlayer ?? 0,
    attitudes: runtime.attitudes ?? fallback?.attitudes ?? {},
    projects: runtime.projects?.length ? runtime.projects : fallback?.projects ?? [],
  };
}

export function factionRuntimeFromWorld(world: World): Record<string, FactionRuntime> {
  const runtime: Record<string, FactionRuntime> = {};
  for (const faction of listFactions(world)) {
    runtime[faction.id] = runtimeFromFaction(faction);
  }
  return runtime;
}

export function projectsFromRuntime(runtime: FactionRuntime): FactionProjectRuntime[] {
  return (runtime.projects ?? []).map((project) => ({ ...project }));
}

function insertMissing(fields: FieldDef[], extras: FieldDef[]): FieldDef[] {
  const missing = extras.filter((field) => !fields.some((item) => item.key === field.key));
  return missing.length ? [...fields, ...missing.map((field) => ({ ...field }))] : fields;
}

/** Add optional agenda and off-screen fields. Older worlds still load. */
export function ensureFactionFields(world: World): World {
  let changed = false;
  const types = world.types.map((type) => {
    if (type.id === TYPE_FACTION) {
      const fields = insertMissing(type.fields, FACTION_AGENDA_FIELDS);
      if (fields !== type.fields) {
        changed = true;
        return { ...type, fields };
      }
    }
    if (type.id === TYPE_CHARACTER || type.designation === "character") {
      const fields = insertMissing(type.fields, CHARACTER_OFFSCREEN_FIELDS);
      if (fields !== type.fields) {
        changed = true;
        return { ...type, fields };
      }
    }
    return type;
  });
  if (!types.some((type) => type.id === TYPE_FACTION)) {
    changed = true;
    types.push(structuredClone(FACTION_TYPE));
  }
  return changed ? { ...world, types } : world;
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
    for (const project of faction.projects) {
      if (project.placeId && !places.has(project.placeId)) {
        throw new Error(`${faction.name} has a project at a missing place.`);
      }
    }
  }
}

export function attitudeLabel(value: number): string {
  if (value <= -60) return "Hostile";
  if (value <= -20) return "Cold";
  if (value < 20) return "Neutral";
  if (value < 60) return "Warm";
  return "Allied";
}

export function attitudeMeter(value: number): number {
  return clamp(((value + 100) / 200) * 100, 0, 100);
}
