import type { World } from "@/world/types";

export function optionsByType(world: World, exceptFileId?: string): Record<string, { id: string; name: string }[]> {
  const options: Record<string, { id: string; name: string }[]> = {};
  for (const type of world.types) {
    options[type.id] = world.files
      .filter((file) => file.typeId === type.id && file.id !== exceptFileId)
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((file) => ({ id: file.id, name: file.name }));
  }
  return options;
}
