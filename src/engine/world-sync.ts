import { isWorld } from "@/world/guard";
import type { World } from "@/world/types";
import { engineFromWorld, entityFromFile, isEngineSnapshot, projectWorld } from "./migrate";
import type { EngineRecord, EngineSnapshot } from "./types";
import { validateSnapshot } from "./validate";

export function mergeWorldIntoSnapshot(snapshot: EngineSnapshot, world: World): EngineSnapshot {
  const previous = new Map(snapshot.entities.map((entity) => [entity.id, entity]));
  const worldEntities = world.files.map((file) => {
    const next = entityFromFile(file, "world");
    const existing = previous.get(file.id);
    if (existing && existing.lore && existing.lore !== next.lore && JSON.stringify(existing.fields) === JSON.stringify(file.values)) {
      next.lore = existing.lore;
    }
    return next;
  });
  const kept = snapshot.entities.filter((entity) => entity.layer !== "world");
  const next: EngineSnapshot = {
    ...structuredClone(snapshot),
    worldId: world.id,
    worldName: world.name,
    worldSummary: world.summary,
    types: structuredClone(world.types),
    entities: [...worldEntities, ...kept],
  };
  const living = new Set(next.entities.map((entity) => entity.id));
  for (const campaign of next.campaigns) {
    for (const entityId of Object.keys(campaign.locations)) {
      if (!living.has(entityId) || !living.has(campaign.locations[entityId] ?? "")) {
        delete campaign.locations[entityId];
      }
    }
    for (const entityId of Object.keys(campaign.resources)) {
      if (!living.has(entityId)) delete campaign.resources[entityId];
    }
  }
  for (const scene of next.scenes) {
    scene.participantIds = scene.participantIds.filter((id) => living.has(id));
    if (!living.has(scene.locationId)) {
      const fallback = next.entities.find((entity) => {
        const type = next.types.find((item) => item.id === entity.typeId);
        return type?.designation === "place";
      });
      if (fallback) scene.locationId = fallback.id;
    }
  }
  next.knowledge = next.knowledge.filter(
    (record) => living.has(record.holderId) && (!record.subjectId || living.has(record.subjectId)),
  );
  validateSnapshot(next);
  return next;
}

export function snapshotFromUnknown(value: unknown): EngineSnapshot {
  if (isEngineSnapshot(value)) {
    validateSnapshot(value);
    return structuredClone(value);
  }
  if (isWorld(value)) {
    const snapshot = engineFromWorld(value);
    validateSnapshot(snapshot);
    return snapshot;
  }
  throw new Error("The saved world could not be read.");
}

export function recordFromUnknown(value: unknown): EngineRecord | null {
  if (!value || typeof value !== "object") return null;
  const record = value as EngineRecord;
  if (!isEngineSnapshot(record.snapshot) || !Array.isArray(record.events) || !Array.isArray(record.turns)) {
    return null;
  }
  return {
    snapshot: structuredClone(record.snapshot),
    events: structuredClone(record.events),
    turns: structuredClone(record.turns),
    checkpoints: Array.isArray(record.checkpoints) ? structuredClone(record.checkpoints) : [],
  };
}

export function worldFromRecord(record: EngineRecord): World {
  return projectWorld(record.snapshot);
}
