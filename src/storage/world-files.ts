import {
  DESIGNATIONS,
  FIELD_KINDS,
  type Designation,
  type FieldDef,
  type FieldKind,
  type FieldValue,
  type FieldValues,
  type FileType,
  type World,
  type WorldFile,
} from "@/world/types";
import { isPlaceKind } from "@/world/places";

export interface WorldIO {
  read(path: string): Promise<string | null>;
  write(path: string, text: string): void;
}

export class WorldFilesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorldFilesError";
  }
}

const MANIFEST_PATH = "world/world.json";
const SUMMARY_PATH = "world/summary.md";
const FILE_ROOT = "world/files";
const FORMAT = "mythe-world-files";
const VERSION = 1;
const SAFE_SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const MAX_SEGMENT_LENGTH = 128;

interface ManifestFile {
  id: string;
  slug: string;
  typeId: string;
  name: string;
  values: FieldValues;
  markdown: Record<string, string>;
}

interface TypeInfo {
  type: FileType;
  fieldByKey: Map<string, FieldDef>;
}

function fail(message: string): never {
  throw new WorldFilesError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertString(value: unknown, label: string, allowEmpty = true): asserts value is string {
  if (typeof value !== "string") fail(`${label} must be a string.`);
  if (!allowEmpty && value.trim() === "") fail(`${label} cannot be empty.`);
}

function assertSegment(value: unknown, label: string): asserts value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_SEGMENT_LENGTH ||
    !SAFE_SEGMENT.test(value)
  ) {
    fail(`${label} is not a safe path segment.`);
  }
}

function fieldPath(fileId: string, fieldKey: string): string {
  return `${FILE_ROOT}/${fileId}/${fieldKey}.md`;
}

function validateTypes(raw: unknown): Map<string, TypeInfo> {
  if (!Array.isArray(raw)) fail("World types must be an array.");
  const types = new Map<string, TypeInfo>();
  for (const candidate of raw) {
    if (!isRecord(candidate)) fail("Every file type must be an object.");
    const id = candidate.id;
    assertSegment(id, "File type id");
    if (types.has(id)) fail(`Duplicate file type id "${id}".`);
    assertString(candidate.slug, "File type slug", false);
    assertString(candidate.name, "File type name", false);
    if (typeof candidate.builtIn !== "boolean") {
      fail(`File type "${id}" needs a boolean builtIn flag.`);
    }
    if (
      candidate.designation !== null &&
      !DESIGNATIONS.includes(candidate.designation as Designation)
    ) {
      fail(`File type "${id}" has an unknown designation.`);
    }
    if (!Array.isArray(candidate.fields)) {
      fail(`File type "${id}" must have a fields array.`);
    }
    const fieldByKey = new Map<string, FieldDef>();
    for (const rawField of candidate.fields) {
      if (!isRecord(rawField)) fail(`Every field in file type "${id}" must be an object.`);
      const key = rawField.key;
      assertSegment(key, "Field key");
      if (fieldByKey.has(key)) {
        fail(`Duplicate field key "${key}" in file type "${id}".`);
      }
      assertString(rawField.label, "Field label", false);
      if (
        typeof rawField.kind !== "string" ||
        !FIELD_KINDS.includes(rawField.kind as FieldKind)
      ) {
        fail(`Field "${key}" in file type "${id}" has an unknown kind.`);
      }
      if ("required" in rawField && typeof rawField.required !== "boolean") {
        fail(`Field "${key}" in file type "${id}" has an invalid required flag.`);
      }
      if (
        "role" in rawField &&
        rawField.role !== undefined &&
        rawField.role !== null &&
        rawField.role !== "bio" &&
        rawField.role !== "appearance" &&
        rawField.role !== "explanation"
      ) {
        fail(`Field "${key}" in file type "${id}" has an unknown role.`);
      }
      if ("targetTypeId" in rawField && rawField.targetTypeId !== undefined) {
        assertString(rawField.targetTypeId, "Field target type", false);
      }
      const field = rawField as unknown as FieldDef;
      fieldByKey.set(key, field);
    }
    const type = candidate as unknown as FileType;
    types.set(id, { type, fieldByKey });
  }

  for (const { type, fieldByKey } of types.values()) {
    for (const field of fieldByKey.values()) {
      if (field.kind !== "reference" && field.kind !== "referenceList") continue;
      if (!field.targetTypeId) {
        fail(`Field "${field.label}" in file type "${type.id}" needs a target type.`);
      }
      if (!types.has(field.targetTypeId)) {
        fail(
          `Field "${field.label}" in file type "${type.id}" points at a missing target type.`,
        );
      }
    }
  }
  return types;
}

function assertReference(
  field: FieldDef,
  fileId: string,
  targetId: string,
  fileTypes: Map<string, string>,
): void {
  if (targetId.trim() === "") fail(`${field.label} must point at a file.`);
  const targetTypeId = fileTypes.get(targetId);
  if (!targetTypeId) {
    fail(`${field.label} points at a file that does not exist: "${targetId}".`);
  }
  if (targetTypeId !== field.targetTypeId) {
    fail(`${field.label} must point at a file of type "${field.targetTypeId}".`);
  }
  if (targetId === fileId) {
    fail(`${field.label} cannot point at the same file.`);
  }
}

function validateFieldValue(
  fileId: string,
  field: FieldDef,
  value: FieldValue,
  fileTypes: Map<string, string>,
): void {
  if (field.kind === "text") {
    if (value !== null && typeof value !== "string") {
      fail(`${field.label} must be text.`);
    }
    return;
  }
  if (field.kind === "longtext") {
    if (typeof value !== "string") fail(`${field.label} must be text.`);
    return;
  }
  if (field.kind === "number") {
    if (value !== null && (typeof value !== "number" || !Number.isFinite(value))) {
      fail(`${field.label} must be a number.`);
    }
    return;
  }
  if (field.kind === "reference") {
    if (value === null) return;
    if (typeof value !== "string") fail(`${field.label} must point at a file.`);
    assertReference(field, fileId, value, fileTypes);
    return;
  }
  if (!Array.isArray(value)) fail(`${field.label} must be a list of files.`);
  for (const item of value) {
    if (typeof item !== "string") fail(`${field.label} must be a list of files.`);
    assertReference(field, fileId, item, fileTypes);
  }
}

function validateValues(
  fileId: string,
  info: TypeInfo,
  values: FieldValues,
  fileTypes: Map<string, string>,
  source: "world" | "manifest",
): void {
  if (!isRecord(values)) fail(`Values for file "${fileId}" must be an object.`);
  for (const [key, value] of Object.entries(values)) {
    const field = info.fieldByKey.get(key);
    if (!field) {
      fail(
        `File "${fileId}" has value "${key}", which is not a field of type "${info.type.name}".`,
      );
    }
    if (source === "manifest" && field.kind === "longtext") {
      fail(
        `File "${fileId}" stores longtext field "${key}" in world.json instead of Markdown.`,
      );
    }
    validateFieldValue(fileId, field, value as FieldValue, fileTypes);
  }
}

function validateWorldForWrite(world: World): Map<string, TypeInfo> {
  if (!isRecord(world)) fail("World must be an object.");
  assertString(world.id, "World id", false);
  assertString(world.name, "World name", false);
  assertString(world.summary, "World summary");
  const types = validateTypes(world.types);
  if (!Array.isArray(world.files)) fail("World files must be an array.");

  const fileTypes = new Map<string, string>();
  for (const rawFile of world.files) {
    if (!isRecord(rawFile)) fail("Every world file must be an object.");
    const id = rawFile.id;
    assertSegment(id, "File id");
    if (fileTypes.has(id)) fail(`Duplicate file id "${id}".`);
    assertString(rawFile.slug, "File slug", false);
    assertString(rawFile.typeId, "File type id", false);
    assertString(rawFile.name, "File name", false);
    const info = types.get(rawFile.typeId);
    if (!info) fail(`File "${id}" uses a missing file type "${rawFile.typeId}".`);
    if (!isRecord(rawFile.values)) fail(`Values for file "${id}" must be an object.`);
    fileTypes.set(id, rawFile.typeId);
  }

  for (const rawFile of world.files) {
    const file = rawFile as WorldFile;
    const info = types.get(file.typeId)!;
    validateValues(file.id, info, file.values, fileTypes, "world");
    if (info.type.designation === "place") {
      const kind = file.values.kind;
      if (typeof kind === "string" && kind.trim() && !isPlaceKind(kind.trim().toLowerCase())) {
        fail(`File "${file.id}" has an unknown place kind.`);
      }
      const parent = typeof file.values.parent === "string" ? file.values.parent : "";
      if (parent) assertNoPlaceCycle(world.files, file.id, parent);
    }
  }
  return types;
}

function assertNoPlaceCycle(files: WorldFile[], placeId: string, parentId: string): void {
  const byId = new Map(files.map((file) => [file.id, file]));
  const seen = new Set<string>([placeId]);
  let current: string | null = parentId;
  while (current) {
    if (seen.has(current)) fail(`Place "${placeId}" cannot sit within itself, even through another place.`);
    seen.add(current);
    const parent = byId.get(current);
    current = parent && typeof parent.values.parent === "string" && parent.values.parent ? parent.values.parent : null;
  }
}

export function writeWorldFiles(tx: WorldIO, world: World): void {
  const types = validateWorldForWrite(world);
  const writes: { path: string; text: string }[] = [
    { path: SUMMARY_PATH, text: world.summary },
  ];
  const manifestFiles: ManifestFile[] = [];

  for (const file of world.files) {
    const info = types.get(file.typeId)!;
    const values: FieldValues = {};
    const markdown: Record<string, string> = {};
    for (const [key, value] of Object.entries(file.values)) {
      const field = info.fieldByKey.get(key)!;
      if (field.kind === "longtext") {
        const path = fieldPath(file.id, field.key);
        markdown[field.key] = path;
        writes.push({ path, text: value as string });
      } else {
        values[key] = value;
      }
    }
    manifestFiles.push({
      id: file.id,
      slug: file.slug,
      typeId: file.typeId,
      name: file.name,
      values,
      markdown,
    });
  }

  const manifest = {
    format: FORMAT,
    version: VERSION,
    id: world.id,
    name: world.name,
    summary: SUMMARY_PATH,
    types: world.types,
    files: manifestFiles,
  };
  writes.push({
    path: MANIFEST_PATH,
    text: `${JSON.stringify(manifest, null, 2)}\n`,
  });

  for (const item of writes) tx.write(item.path, item.text);
}

interface ReadEntry {
  raw: Record<string, unknown>;
  id: string;
  info: TypeInfo;
  markdownPaths: Map<string, string>;
}

export async function readWorldFiles(tx: WorldIO): Promise<World | null> {
  const rawManifest = await tx.read(MANIFEST_PATH);
  if (rawManifest === null) return null;
  if (typeof rawManifest !== "string") fail("World manifest could not be read.");

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawManifest);
  } catch {
    fail("World manifest is not valid JSON.");
  }
  if (!isRecord(parsed)) fail("World manifest must be an object.");
  if (parsed.format !== FORMAT) fail("World manifest has an unknown format.");
  if (parsed.version !== VERSION) fail("World manifest has an unsupported version.");
  assertString(parsed.id, "World id", false);
  assertString(parsed.name, "World name", false);
  assertString(parsed.summary, "World summary path", false);
  if (parsed.summary !== SUMMARY_PATH) {
    fail(`World manifest must point at "${SUMMARY_PATH}".`);
  }
  const types = validateTypes(parsed.types);
  if (!Array.isArray(parsed.files)) fail("World manifest files must be an array.");

  const fileTypes = new Map<string, string>();
  for (const candidate of parsed.files) {
    if (!isRecord(candidate)) fail("Every manifest file entry must be an object.");
    const id = candidate.id;
    assertSegment(id, "File id");
    if (fileTypes.has(id)) fail(`Duplicate file id "${id}".`);
    assertString(candidate.slug, "File slug", false);
    assertString(candidate.typeId, "File type id", false);
    assertString(candidate.name, "File name", false);
    if (!types.has(candidate.typeId)) {
      fail(`File "${id}" uses a missing file type "${candidate.typeId}".`);
    }
    if (!isRecord(candidate.values)) fail(`Values for file "${id}" must be an object.`);
    if (!isRecord(candidate.markdown)) {
      fail(`Markdown paths for file "${id}" must be an object.`);
    }
    fileTypes.set(id, candidate.typeId);
  }

  const entries: ReadEntry[] = [];
  for (const candidate of parsed.files) {
    const raw = candidate as Record<string, unknown>;
    const id = raw.id as string;
    const typeId = raw.typeId as string;
    const info = types.get(typeId)!;
    const values = raw.values as FieldValues;
    validateValues(id, info, values, fileTypes, "manifest");

    const markdownPaths = new Map<string, string>();
    for (const [key, path] of Object.entries(raw.markdown as Record<string, unknown>)) {
      const field = info.fieldByKey.get(key);
      if (!field) {
        fail(`File "${id}" has Markdown for unknown field "${key}".`);
      }
      if (field.kind !== "longtext") {
        fail(`File "${id}" has Markdown for non-longtext field "${key}".`);
      }
      assertString(path, "Markdown path", false);
      const expected = fieldPath(id, field.key);
      if (path !== expected) {
        fail(`File "${id}" field "${key}" must be stored at "${expected}".`);
      }
      markdownPaths.set(field.key, path);
    }
    entries.push({ raw, id, info, markdownPaths });
  }

  const summary = await tx.read(SUMMARY_PATH);
  if (summary === null) fail(`Missing world summary file "${SUMMARY_PATH}".`);
  if (typeof summary !== "string") fail("World summary file could not be read.");

  const markdownText = new Map<string, string>();
  for (const entry of entries) {
    for (const path of entry.markdownPaths.values()) {
      if (markdownText.has(path)) continue;
      const text = await tx.read(path);
      if (text === null) fail(`Missing Markdown file "${path}".`);
      if (typeof text !== "string") fail(`Markdown file "${path}" could not be read.`);
      markdownText.set(path, text);
    }
  }

  const files: WorldFile[] = entries.map((entry) => {
    const rawValues = entry.raw.values as FieldValues;
    const values: FieldValues = {};
    for (const field of entry.info.type.fields) {
      if (field.kind === "longtext") {
        const path = entry.markdownPaths.get(field.key);
        if (path !== undefined) values[field.key] = markdownText.get(path)!;
      } else if (Object.prototype.hasOwnProperty.call(rawValues, field.key)) {
        values[field.key] = rawValues[field.key];
      }
    }
    return {
      id: entry.id,
      slug: entry.raw.slug as string,
      typeId: entry.raw.typeId as string,
      name: entry.raw.name as string,
      values,
    };
  });

  return {
    id: parsed.id,
    name: parsed.name,
    summary,
    types: [...types.values()].map((info) => info.type),
    files,
  };
}
