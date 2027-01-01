import { MAX_WORLD_FILES, MAX_WORLD_TYPES } from "./limits";
import type { World } from "./types";

export function isWorld(value: unknown): value is World {
  if (!value || typeof value !== "object") return false;
  const world = value as World;
  return (
    typeof world.id === "string" &&
    typeof world.name === "string" &&
    typeof world.summary === "string" &&
    Array.isArray(world.types) &&
    Array.isArray(world.files) &&
    world.types.length <= MAX_WORLD_TYPES &&
    world.files.length <= MAX_WORLD_FILES
  );
}
