import { fieldKeyFromLabel, newId, uniqueSlug } from "./ids";
import { getFile, getType, requireFile, requireType } from "./lookup";
import type { Designation, FieldDef, FieldValues, FileType, World, WorldFile } from "./types";
import {
  normalizeValues,
  referencesTo,
  validateFileValues,
  validateTypeDraft,
  WorldError,
} from "./validate";

function cloneWorld(world: World): World {
  return structuredClone(world);
}

export function createFile(
  world: World,
  input: { typeId: string; name: string; values: FieldValues },
): { world: World; file: WorldFile } {
  const next = cloneWorld(world);
  const type = requireType(next, input.typeId);
  const name = input.name.trim();
  if (!name) throw new WorldError("A file needs a name.");
  const values = normalizeValues(type, input.values);
  validateFileValues(next, type, values);
  const file: WorldFile = {
    id: newId("file"),
    slug: uniqueSlug(
      name,
      next.files.map((item) => item.slug),
    ),
    typeId: type.id,
    name,
    values,
  };
  next.files.push(file);
  return { world: next, file };
}

export function updateFile(
  world: World,
  fileId: string,
  input: { name: string; values: FieldValues },
): { world: World; file: WorldFile } {
  const next = cloneWorld(world);
  const file = requireFile(next, fileId);
  const type = requireType(next, file.typeId);
  const name = input.name.trim();
  if (!name) throw new WorldError("A file needs a name.");
  const values = normalizeValues(type, input.values);
  validateFileValues(next, type, values, file.id);
  file.name = name;
  file.values = values;
  // Keep the slug stable on rename so links already in the world stay put.
  return { world: next, file };
}

export function deleteFile(world: World, fileId: string): World {
  const next = cloneWorld(world);
  requireFile(next, fileId);
  const holders = referencesTo(next, fileId);
  if (holders.length > 0) {
    const names = holders.map((file) => file.name).join(", ");
    throw new WorldError(`Cannot delete this file while ${names} still point at it.`);
  }
  next.files = next.files.filter((file) => file.id !== fileId);
  return next;
}

export interface TypeFieldInput {
  key?: string;
  label: string;
  kind: FieldDef["kind"];
  required?: boolean;
  targetTypeId?: string;
  role?: FieldDef["role"];
}

function fieldsFromInput(inputs: TypeFieldInput[]): FieldDef[] {
  const used = new Set<string>();
  return inputs.map((input) => {
    const keyBase = input.key?.trim() || fieldKeyFromLabel(input.label);
    let key = keyBase;
    let n = 2;
    while (used.has(key)) {
      key = `${keyBase}_${n}`;
      n += 1;
    }
    used.add(key);
    const field: FieldDef = {
      key,
      label: input.label.trim(),
      kind: input.kind,
      required: Boolean(input.required),
    };
    if (input.kind === "reference" || input.kind === "referenceList") {
      field.targetTypeId = input.targetTypeId;
    }
    if (input.role) field.role = input.role;
    return field;
  });
}

export function createType(
  world: World,
  input: {
    name: string;
    designation?: Designation | null;
    fields: TypeFieldInput[];
  },
): { world: World; type: FileType } {
  const next = cloneWorld(world);
  const name = input.name.trim();
  const type: FileType = {
    id: newId("type"),
    slug: uniqueSlug(
      name,
      next.types.map((item) => item.slug),
    ),
    name,
    builtIn: false,
    designation: input.designation ?? null,
    fields: fieldsFromInput(input.fields),
  };
  validateTypeDraft(next, type);
  next.types.push(type);
  return { world: next, type };
}

export function updateType(
  world: World,
  typeId: string,
  input: {
    name: string;
    designation?: Designation | null;
    fields: TypeFieldInput[];
  },
): { world: World; type: FileType } {
  const next = cloneWorld(world);
  const type = requireType(next, typeId);
  if (type.builtIn) {
    throw new WorldError("Built-in file types stay as they are. Make a custom type instead.");
  }
  type.name = input.name.trim();
  type.designation = input.designation ?? null;
  type.fields = fieldsFromInput(input.fields);
  validateTypeDraft(next, type, type.id);
  for (const file of next.files.filter((item) => item.typeId === type.id)) {
    file.values = normalizeValues(type, file.values);
  }
  return { world: next, type };
}

export function deleteType(world: World, typeId: string): World {
  const next = cloneWorld(world);
  const type = requireType(next, typeId);
  if (type.builtIn) throw new WorldError("Built-in file types cannot be deleted.");
  if (next.files.some((file) => file.typeId === type.id)) {
    throw new WorldError("Delete the files of this type before deleting the type.");
  }
  const usedBy = next.types.filter((other) =>
    other.fields.some((field) => field.targetTypeId === type.id),
  );
  if (usedBy.length > 0) {
    throw new WorldError(
      `Cannot delete this type while ${usedBy.map((item) => item.name).join(", ")} still point at it.`,
    );
  }
  next.types = next.types.filter((item) => item.id !== type.id);
  return next;
}

export function filesPointingAtType(world: World, typeId: string): FileType[] {
  return world.types.filter((type) =>
    type.fields.some((field) => field.targetTypeId === typeId),
  );
}

export function findFile(world: World, fileId: string): WorldFile | undefined {
  return getFile(world, fileId);
}

export function findType(world: World, typeId: string): FileType | undefined {
  return getType(world, typeId);
}
