import { TYPE_CHARACTER } from "./builtins";
import type { FieldDef, FieldValues, World, WorldFile } from "./types";

/** Structured look fields used by image prompts. All optional so older worlds still load. */
export const APPEARANCE_FIELDS: FieldDef[] = [
  { key: "age", label: "Age", kind: "text" },
  { key: "build", label: "Build", kind: "text" },
  { key: "face", label: "Face", kind: "text" },
  { key: "hair", label: "Hair", kind: "text" },
  { key: "eyes", label: "Eyes", kind: "text" },
  { key: "skin", label: "Skin", kind: "text" },
  { key: "clothing", label: "Clothing", kind: "text" },
  { key: "marks", label: "Distinguishing marks", kind: "text" },
];

export const APPEARANCE_KEYS = APPEARANCE_FIELDS.map((field) => field.key);

export interface AppearanceParts {
  age: string;
  build: string;
  face: string;
  hair: string;
  eyes: string;
  skin: string;
  clothing: string;
  marks: string;
  summary: string;
}

function text(values: FieldValues, key: string): string {
  const value = values[key];
  return typeof value === "string" ? value.trim() : "";
}

export function appearanceOf(file: WorldFile): AppearanceParts {
  return {
    age: text(file.values, "age"),
    build: text(file.values, "build"),
    face: text(file.values, "face"),
    hair: text(file.values, "hair"),
    eyes: text(file.values, "eyes"),
    skin: text(file.values, "skin"),
    clothing: text(file.values, "clothing"),
    marks: text(file.values, "marks"),
    summary: text(file.values, "appearance"),
  };
}

export function appearanceLines(parts: AppearanceParts): string[] {
  const lines: string[] = [];
  if (parts.age) lines.push(`Age: ${parts.age}`);
  if (parts.build) lines.push(`Build: ${parts.build}`);
  if (parts.face) lines.push(`Face: ${parts.face}`);
  if (parts.hair) lines.push(`Hair: ${parts.hair}`);
  if (parts.eyes) lines.push(`Eyes: ${parts.eyes}`);
  if (parts.skin) lines.push(`Skin: ${parts.skin}`);
  if (parts.clothing) lines.push(`Clothing: ${parts.clothing}`);
  if (parts.marks) lines.push(`Distinguishing marks: ${parts.marks}`);
  if (lines.length === 0 && parts.summary) lines.push(parts.summary);
  else if (parts.summary && lines.length > 0) lines.push(`Overall: ${parts.summary}`);
  return lines;
}

export function appearanceSummary(file: WorldFile): string {
  const parts = appearanceOf(file);
  const structured = appearanceLines({ ...parts, summary: "" });
  if (structured.length > 0) {
    return parts.summary ? `${structured.join(". ")}. ${parts.summary}` : structured.join(". ");
  }
  return parts.summary;
}

/** Add missing structured appearance fields to the built-in character type. */
export function ensureAppearanceFields(world: World): World {
  const type = world.types.find((item) => item.id === TYPE_CHARACTER);
  if (!type) return world;
  const missing = APPEARANCE_FIELDS.filter((field) => !type.fields.some((item) => item.key === field.key));
  if (missing.length === 0) return world;
  const next = structuredClone(world);
  const character = next.types.find((item) => item.id === TYPE_CHARACTER)!;
  const appearanceIndex = character.fields.findIndex((field) => field.key === "appearance");
  const insertAt = appearanceIndex >= 0 ? appearanceIndex + 1 : character.fields.length;
  character.fields.splice(insertAt, 0, ...missing.map((field) => ({ ...field })));
  return next;
}
