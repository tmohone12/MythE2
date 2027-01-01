import { TYPE_BLOODLINE, TYPE_CHARACTER, TYPE_CULTURE, TYPE_GOD, TYPE_ITEM, TYPE_PLACE, TYPE_RACE } from "./builtins";
import type { FieldDef, FieldValues, World, WorldFile } from "./types";

/** World-level persona defaults. Optional so older worlds still load. */
export const PERSONA_FIELDS: FieldDef[] = [
  { key: "persona", label: "Persona", kind: "longtext" },
  { key: "voice", label: "Voice and speech", kind: "longtext" },
  { key: "motives", label: "Motives and long-term goals", kind: "longtext" },
  { key: "fears", label: "Fears and flaws", kind: "longtext" },
  { key: "values", label: "Values and lines", kind: "longtext" },
  { key: "secrets", label: "Secrets", kind: "longtext" },
  { key: "mood", label: "Mood", kind: "text" },
  { key: "currentGoal", label: "Current goal", kind: "longtext" },
  { key: "disposition", label: "Disposition", kind: "longtext" },
  { key: "knowledgeBounds", label: "Knowledge boundaries", kind: "longtext" },
];

export const PERSONA_KEYS = PERSONA_FIELDS.map((field) => field.key);

/** Campaign state the GM may change in play through validated update(). */
export const PERSONA_STATE_KEYS = ["mood", "currentGoal", "disposition"] as const;
export type PersonaStateKey = (typeof PERSONA_STATE_KEYS)[number];

export const PERSONA_STATE_LIMITS: Record<PersonaStateKey, number> = {
  mood: 200,
  currentGoal: 400,
  disposition: 800,
};

export const SUMMARY_FIELD: FieldDef = { key: "summary", label: "Summary", kind: "longtext" };

const SUMMARY_TYPE_IDS = new Set([TYPE_RACE, TYPE_BLOODLINE, TYPE_CULTURE, TYPE_GOD, TYPE_PLACE, TYPE_ITEM, "type-house"]);

export interface PersonaParts {
  persona: string;
  voice: string;
  motives: string;
  fears: string;
  values: string;
  secrets: string;
  mood: string;
  currentGoal: string;
  disposition: string;
  knowledgeBounds: string;
}

function text(values: FieldValues, key: string): string {
  const value = values[key];
  return typeof value === "string" ? value.trim() : "";
}

export function personaOf(file: WorldFile): PersonaParts {
  return {
    persona: text(file.values, "persona"),
    voice: text(file.values, "voice"),
    motives: text(file.values, "motives"),
    fears: text(file.values, "fears"),
    values: text(file.values, "values"),
    secrets: text(file.values, "secrets"),
    mood: text(file.values, "mood"),
    currentGoal: text(file.values, "currentGoal"),
    disposition: text(file.values, "disposition"),
    knowledgeBounds: text(file.values, "knowledgeBounds"),
  };
}

export function personaLines(parts: PersonaParts, options?: { includeSecrets?: boolean }): { label: string; text: string }[] {
  const rows: { label: string; text: string }[] = [
    { label: "Persona", text: parts.persona },
    { label: "Voice", text: parts.voice },
    { label: "Motives", text: parts.motives },
    { label: "Fears and flaws", text: parts.fears },
    { label: "Values", text: parts.values },
    { label: "Mood", text: parts.mood },
    { label: "Current goal", text: parts.currentGoal },
    { label: "Disposition", text: parts.disposition },
    { label: "Knowledge", text: parts.knowledgeBounds },
  ];
  if (options?.includeSecrets && parts.secrets) rows.push({ label: "Secrets", text: parts.secrets });
  return rows.filter((row) => row.text);
}

function insertMissing(fields: FieldDef[], extras: FieldDef[], afterKey?: string): FieldDef[] {
  const missing = extras.filter((field) => !fields.some((item) => item.key === field.key));
  if (missing.length === 0) return fields;
  const next = fields.slice();
  const index = afterKey ? next.findIndex((field) => field.key === afterKey) : -1;
  next.splice(index >= 0 ? index + 1 : next.length, 0, ...missing.map((field) => ({ ...field })));
  return next;
}

/** Add missing persona and summary fields to built-in types. */
export function ensurePersonaFields(world: World): World {
  let changed = false;
  const types = world.types.map((type) => {
    if (type.id === TYPE_CHARACTER) {
      const fields = insertMissing(type.fields, PERSONA_FIELDS, "home");
      if (fields !== type.fields) {
        changed = true;
        return { ...type, fields };
      }
    }
    if (SUMMARY_TYPE_IDS.has(type.id) || type.designation === "definition" || type.designation === "place") {
      const fields = insertMissing(type.fields, [SUMMARY_FIELD], "explanation");
      if (fields !== type.fields) {
        changed = true;
        return { ...type, fields };
      }
    }
    return type;
  });
  return changed ? { ...world, types } : world;
}

export function isPersonaStateKey(key: string): key is PersonaStateKey {
  return (PERSONA_STATE_KEYS as readonly string[]).includes(key);
}

const PERSONA_TEXT_KEYS = PERSONA_KEYS.filter((key) => key !== "secrets");
const PRIVATE_HINT = /\b(private|secret|secrets|false belief|wrongly believes|holder-scoped)\b/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentionsName(text: string, name: string): boolean {
  const target = name.trim();
  if (target.length < 3) return false;
  if (new RegExp(`(^|[^a-zA-Z0-9])${escapeRegex(target)}([^a-zA-Z0-9]|$)`, "i").test(text)) return true;
  const first = target.split(/\s+/)[0] ?? "";
  return first.length >= 3 && new RegExp(`(^|[^a-zA-Z0-9])${escapeRegex(first)}([^a-zA-Z0-9]|$)`, "i").test(text);
}

function privateTextsFor(file: WorldFile, knowledge: { holderId: string; statement: string; visibility: string }[]): string[] {
  const texts = [text(file.values, "secrets")];
  for (const record of knowledge) {
    if (record.holderId === file.id && record.visibility === "holder" && record.statement.trim()) {
      texts.push(record.statement.trim());
    }
  }
  return texts.filter(Boolean);
}

/** True when one character's persona text names another character's private belief or secret. */
export function personaLeaksOtherPrivate(
  world: World,
  file: WorldFile,
  knowledge: { holderId: string; statement: string; visibility: string }[] = [],
): string | null {
  const others = world.files.filter((item) => item.id !== file.id && world.types.find((type) => type.id === item.typeId)?.designation === "character");
  for (const key of PERSONA_TEXT_KEYS) {
    const value = text(file.values, key);
    if (!value) continue;
    for (const other of others) {
      for (const secret of privateTextsFor(other, knowledge)) {
        if (secret.length >= 12 && value.toLowerCase().includes(secret.toLowerCase())) {
          return `${file.name}'s ${key} repeats ${other.name}'s private knowledge.`;
        }
      }
      if (mentionsName(value, other.name) && PRIVATE_HINT.test(value)) {
        return `${file.name}'s ${key} refers to ${other.name}'s private knowledge.`;
      }
    }
  }
  return null;
}

export function safePersonaText(
  world: World,
  file: WorldFile,
  key: string,
  knowledge: { holderId: string; statement: string; visibility: string }[] = [],
): string {
  const value = text(file.values, key);
  if (!value || key === "secrets") return value;
  const probe = { ...file, values: { ...file.values, [key]: value } };
  return personaLeaksOtherPrivate(world, probe, knowledge) ? "" : value;
}
