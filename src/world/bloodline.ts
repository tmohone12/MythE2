import type { FieldDef, FieldValues, FileType, World, WorldFile } from "./types";

const TYPE_CHARACTER = "type-character";

/** Built-in bloodline type. Authoring tools should reuse this schema rather than inventing fields. */
export const TYPE_BLOODLINE = "type-bloodline";

/** Built-in bloodline type. Keep this schema lean and reuse it rather than inventing fields. */
export const BLOODLINE_TYPE: FileType = {
  id: TYPE_BLOODLINE,
  slug: "bloodline",
  name: "Bloodline",
  builtIn: true,
  designation: "definition",
  fields: [
    {
      key: "explanation",
      label: "Explanation",
      kind: "longtext",
      role: "explanation",
      required: true,
    },
    { key: "summary", label: "Summary", kind: "longtext" },
    { key: "inheritedTraits", label: "Inherited traits", kind: "longtext" },
    { key: "affinities", label: "Magical predispositions and affinities", kind: "longtext" },
    { key: "physicalMarkers", label: "Physical markers", kind: "longtext" },
    { key: "inheritance", label: "Inheritance rules", kind: "longtext" },
    { key: "vulnerabilities", label: "Vulnerabilities", kind: "longtext" },
    { key: "knownLines", label: "Known lines and houses", kind: "longtext" },
  ],
};

/** Optional character links. Older worlds without these fields still load. */
export const CHARACTER_LINEAGE_FIELDS: FieldDef[] = [
  {
    key: "bloodlines",
    label: "Bloodlines",
    kind: "referenceList",
    targetTypeId: TYPE_BLOODLINE,
  },
  { key: "socialRank", label: "Social rank", kind: "text" },
];

export const WORLD_BLOODLINE_RULE =
  "Race determines biology. Bloodline determines inherited potential. Culture shapes worldview. Experience determines individual knowledge and ability. Never assume a character knows their ancestors' customs, magic or lore just because of their blood.";

function text(values: FieldValues, key: string): string {
  const value = values[key];
  return typeof value === "string" ? value.trim() : "";
}

export function bloodlineIdsOf(file: { values: FieldValues }): string[] {
  const list = file.values.bloodlines;
  if (Array.isArray(list)) {
    return [...new Set(list.map((item) => String(item).trim()).filter(Boolean))];
  }
  const single = file.values.bloodline;
  if (typeof single === "string" && single.trim()) return [single.trim()];
  return [];
}

export function socialRankOf(file: { values: FieldValues }): string {
  return text(file.values, "socialRank");
}

export function bloodlineFiles(world: World, file: WorldFile): WorldFile[] {
  const ids = bloodlineIdsOf(file);
  const found: WorldFile[] = [];
  for (const id of ids) {
    const record = world.files.find((item) => item.id === id);
    if (record && !found.some((item) => item.id === record.id)) found.push(record);
  }
  return found;
}

export function visualBloodlineMarkers(world: World, character: WorldFile): string {
  const markers: string[] = [];
  for (const bloodline of bloodlineFiles(world, character)) {
    const value = text(bloodline.values, "physicalMarkers");
    if (value && !markers.includes(value)) markers.push(value);
  }
  return markers.join(" ");
}

function insertMissing(fields: FieldDef[], extras: FieldDef[], afterKey?: string): FieldDef[] {
  const missing = extras.filter((field) => !fields.some((item) => item.key === field.key));
  if (missing.length === 0) return fields;
  const next = fields.slice();
  const index = afterKey ? next.findIndex((field) => field.key === afterKey) : -1;
  next.splice(index >= 0 ? index + 1 : next.length, 0, ...missing.map((field) => ({ ...field })));
  return next;
}

/**
 * Add the built-in bloodline type and optional character fields when they are missing.
 * Does not invent bloodline records or rewrite existing character values.
 */
export function ensureBloodlineType(world: World): World {
  const hasType = world.types.some((type) => type.id === TYPE_BLOODLINE);
  const character = world.types.find((type) => type.id === TYPE_CHARACTER);
  const missingCharacterFields = character
    ? CHARACTER_LINEAGE_FIELDS.filter((field) => !character.fields.some((item) => item.key === field.key))
    : [];
  if (hasType && missingCharacterFields.length === 0) return world;

  const next = structuredClone(world);
  if (!hasType) {
    const raceIndex = next.types.findIndex((type) => type.id === "type-race");
    const bloodline = structuredClone(BLOODLINE_TYPE);
    if (raceIndex >= 0) next.types.splice(raceIndex + 1, 0, bloodline);
    else next.types.push(bloodline);
  }
  const nextCharacter = next.types.find((type) => type.id === TYPE_CHARACTER);
  if (nextCharacter) {
    nextCharacter.fields = insertMissing(nextCharacter.fields, CHARACTER_LINEAGE_FIELDS, "culture");
  }
  return next;
}
