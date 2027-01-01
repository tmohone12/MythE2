import {
  explanationOf,
  getFile,
  getType,
  playerHref,
  textValue,
} from "./lookup";

import type {
  CharacterPageModel,
  FieldDef,
  FilePageModel,
  InlineDefinition,
  LinkedFiles,
  ResolvedRef,
  World,
  WorldFile,
} from "./types";
import { referencesTo } from "./validate";

function resolveOne(world: World, fileId: string): ResolvedRef | null {
  const file = getFile(world, fileId);
  if (!file) return null;
  const type = getType(world, file.typeId);
  return {
    id: file.id,
    slug: file.slug,
    name: file.name,
    typeId: file.typeId,
    typeName: type?.name ?? "File",
    explanation: explanationOf(file),
    href: playerHref(world, file),
  };
}

function idsForField(file: WorldFile, field: FieldDef): string[] {
  const value = file.values[field.key];
  if (field.kind === "reference" && typeof value === "string" && value) return [value];
  if (field.kind === "referenceList" && Array.isArray(value)) return value;
  return [];
}

function isDefinitionTarget(world: World, field: FieldDef): boolean {
  if (!field.targetTypeId) return false;
  const target = getType(world, field.targetTypeId);
  if (!target) return false;
  if (target.designation === "definition") return true;
  return target.fields.some((item) => item.role === "explanation" || item.key === "explanation");
}

function collectRefs(world: World, file: WorldFile): {
  definitions: InlineDefinition[];
  links: LinkedFiles[];
} {
  const type = getType(world, file.typeId);
  const definitions: InlineDefinition[] = [];
  const links: LinkedFiles[] = [];
  if (!type) return { definitions, links };

  for (const field of type.fields) {
    if (field.kind !== "reference" && field.kind !== "referenceList") continue;
    const files = idsForField(file, field)
      .map((id) => resolveOne(world, id))
      .filter((item): item is ResolvedRef => item !== null);
    if (files.length === 0) continue;
    const group = { fieldKey: field.key, fieldLabel: field.label, files };
    if (isDefinitionTarget(world, field)) definitions.push(group);
    else links.push(group);
  }
  return { definitions, links };
}

function fieldByRole(world: World, file: WorldFile, role: FieldDef["role"], fallbackKey: string): string {
  const type = getType(world, file.typeId);
  const field = type?.fields.find((item) => item.role === role) ?? type?.fields.find((item) => item.key === fallbackKey);
  if (!field) return textValue(file, fallbackKey);
  return textValue(file, field.key);
}

export function characterPage(world: World, file: WorldFile): CharacterPageModel {
  const { definitions, links } = collectRefs(world, file);
  return {
    id: file.id,
    slug: file.slug,
    name: file.name,
    bio: fieldByRole(world, file, "bio", "bio"),
    appearance: fieldByRole(world, file, "appearance", "appearance"),
    definitions,
    links,
  };
}

export function filePage(world: World, file: WorldFile): FilePageModel {
  const type = getType(world, file.typeId);
  const { definitions, links } = collectRefs(world, file);
  const body: { label: string; text: string }[] = [];
  if (type) {
    for (const field of type.fields) {
      if (field.kind === "reference" || field.kind === "referenceList") continue;
      if (field.role === "explanation" || field.key === "explanation") continue;
      const value = file.values[field.key];
      if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) continue;
      body.push({ label: field.label, text: String(value) });
    }
  }
  return {
    id: file.id,
    slug: file.slug,
    name: file.name,
    typeName: type?.name ?? "File",
    designation: type?.designation ?? null,
    explanation: explanationOf(file) || fieldByRole(world, file, "explanation", "explanation"),
    body,
    definitions,
    links,
    referencedBy: referencesTo(world, file.id).map((holder) => {
      const holderType = getType(world, holder.typeId);
      return {
        slug: holder.slug,
        name: holder.name,
        typeName: holderType?.name ?? "File",
        href: playerHref(world, holder),
      };
    }),
  };
}

export function charactersIn(world: World): WorldFile[] {
  const typeIds = new Set(
    world.types.filter((type) => type.designation === "character").map((type) => type.id),
  );
  return world.files
    .filter((file) => typeIds.has(file.typeId))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function placesIn(world: World): WorldFile[] {
  const typeIds = new Set(
    world.types.filter((type) => type.designation === "place").map((type) => type.id),
  );
  return world.files
    .filter((file) => typeIds.has(file.typeId))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
}
