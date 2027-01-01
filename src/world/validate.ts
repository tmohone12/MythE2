import { FIELD_KINDS, type FieldDef, type FieldValue, type FieldValues, type FileType, type World } from "./types";
import { getFile, getType } from "./lookup";
import { isPlaceKind, wouldCreatePlaceCycle } from "./places";

export class WorldError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorldError";
  }
}

function isBlank(value: FieldValue): boolean {
  if (value === null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function emptyValues(type: FileType): FieldValues {
  const values: FieldValues = {};
  for (const field of type.fields) {
    if (field.kind === "referenceList") values[field.key] = [];
    else if (field.kind === "number") values[field.key] = null;
    else if (field.kind === "reference") values[field.key] = null;
    else values[field.key] = "";
  }
  return values;
}

export function normalizeValues(type: FileType, raw: FieldValues): FieldValues {
  const values = emptyValues(type);
  for (const field of type.fields) {
    const incoming = raw[field.key];
    if (field.kind === "text" || field.kind === "longtext") {
      values[field.key] = asString(incoming).trim();
    } else if (field.kind === "number") {
      if (incoming === null || incoming === undefined || incoming === "") {
        values[field.key] = null;
      } else {
        const n = typeof incoming === "number" ? incoming : Number(incoming);
        if (!Number.isFinite(n)) {
          throw new WorldError(`${field.label} must be a number.`);
        }
        values[field.key] = n;
      }
    } else if (field.kind === "reference") {
      const id = asString(incoming).trim();
      values[field.key] = id === "" ? null : id;
    } else if (field.kind === "referenceList") {
      const list = Array.isArray(incoming)
        ? incoming
        : typeof incoming === "string" && incoming
          ? [incoming]
          : [];
      values[field.key] = [...new Set(list.map((item) => String(item).trim()).filter(Boolean))];
    }
  }
  return values;
}

function assertReference(
  world: World,
  field: FieldDef,
  fileId: string,
  selfId?: string,
): void {
  if (!field.targetTypeId) {
    throw new WorldError(`${field.label} is missing a target type.`);
  }
  const target = getFile(world, fileId);
  if (!target) {
    throw new WorldError(`${field.label} points at a file that does not exist.`);
  }
  if (target.typeId !== field.targetTypeId) {
    const expected = getType(world, field.targetTypeId);
    throw new WorldError(
      `${field.label} must point at a ${expected?.name ?? "matching"} file.`,
    );
  }
  if (selfId && fileId === selfId && field.targetTypeId === getFile(world, selfId)?.typeId) {
    // A place may sit within another place, but not within itself.
    throw new WorldError(`${field.label} cannot point at the same file.`);
  }
  if (
    selfId &&
    field.key === "parent" &&
    getType(world, field.targetTypeId ?? "")?.designation === "place" &&
    wouldCreatePlaceCycle(world, selfId, fileId)
  ) {
    throw new WorldError("A place cannot sit within itself, even through another place.");
  }
}

export function validateFileValues(
  world: World,
  type: FileType,
  values: FieldValues,
  selfId?: string,
): void {
  for (const field of type.fields) {
    const value = values[field.key] ?? null;
    if (field.required && isBlank(value)) {
      throw new WorldError(`${field.label} is required.`);
    }
    if (field.kind === "reference" && typeof value === "string") {
      assertReference(world, field, value, selfId);
    }
    if (field.kind === "referenceList" && Array.isArray(value)) {
      for (const id of value) assertReference(world, field, id, selfId);
    }
    if (field.key === "kind" && type.designation === "place" && typeof value === "string" && value.trim()) {
      if (!isPlaceKind(value.trim().toLowerCase())) {
        throw new WorldError("Kind must be region, realm, city, district, building, room, wilderness, or other.");
      }
    }
  }

  if (selfId && type.designation === "place") {
    const parent = values.parent;
    if (typeof parent === "string" && parent && wouldCreatePlaceCycle(world, selfId, parent)) {
      throw new WorldError("A place cannot sit within itself, even through another place.");
    }
  }
}

export function validateTypeDraft(world: World, type: FileType, existingId?: string): void {
  if (!type.name.trim()) throw new WorldError("A file type needs a name.");
  const clash = world.types.find(
    (other) => other.slug === type.slug && other.id !== existingId,
  );
  if (clash) throw new WorldError("Another file type already uses that name.");
  if (type.fields.length === 0) {
    throw new WorldError("A file type needs at least one field.");
  }
  const keys = new Set<string>();
  for (const field of type.fields) {
    if (!field.label.trim()) throw new WorldError("Every field needs a label.");
    if (!field.key.trim()) throw new WorldError("Every field needs a key.");
    if (keys.has(field.key)) {
      throw new WorldError(`Two fields cannot share the key "${field.key}".`);
    }
    keys.add(field.key);
    if (!FIELD_KINDS.includes(field.kind)) {
      throw new WorldError(`Unknown field kind on ${field.label}.`);
    }
    if (field.kind === "reference" || field.kind === "referenceList") {
      if (!field.targetTypeId || !getType(world, field.targetTypeId)) {
        throw new WorldError(`${field.label} must point at an existing file type.`);
      }
    }
  }
}

export function referencesTo(world: World, fileId: string): World["files"] {
  return world.files.filter((file) => {
    const type = getType(world, file.typeId);
    if (!type) return false;
    return type.fields.some((field) => {
      const value = file.values[field.key];
      if (field.kind === "reference") return value === fileId;
      if (field.kind === "referenceList" && Array.isArray(value)) {
        return value.includes(fileId);
      }
      return false;
    });
  });
}
