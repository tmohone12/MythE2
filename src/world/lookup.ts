import type { FileType, World, WorldFile } from "./types";

export function getType(world: World, typeId: string): FileType | undefined {
  return world.types.find((type) => type.id === typeId);
}

export function getTypeBySlug(world: World, slug: string): FileType | undefined {
  return world.types.find((type) => type.slug === slug);
}

export function getFile(world: World, fileId: string): WorldFile | undefined {
  return world.files.find((file) => file.id === fileId);
}

export function getFileBySlug(world: World, slug: string): WorldFile | undefined {
  return world.files.find((file) => file.slug === slug);
}

export function filesOfType(world: World, typeId: string): WorldFile[] {
  return world.files
    .filter((file) => file.typeId === typeId)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function requireType(world: World, typeId: string): FileType {
  const type = getType(world, typeId);
  if (!type) throw new Error("That file type does not exist.");
  return type;
}

export function requireFile(world: World, fileId: string): WorldFile {
  const file = getFile(world, fileId);
  if (!file) throw new Error("That file does not exist.");
  return file;
}

export function explanationOf(file: WorldFile): string {
  const value = file.values.explanation;
  return typeof value === "string" ? value : "";
}

export function textValue(file: WorldFile, key: string): string {
  const value = file.values[key];
  return typeof value === "string" ? value : "";
}

export function playerHref(world: World, file: WorldFile): string {
  const type = getType(world, file.typeId);
  if (type?.designation === "character") return `/characters/${file.slug}`;
  if (type?.designation === "place") return `/places/${file.slug}`;
  return `/files/${file.slug}`;
}
