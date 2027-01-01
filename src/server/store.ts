import { createSampleWorld, SAMPLE_WORLD_ID } from "@/world/seed";
import type { World } from "@/world/types";
import { sql } from "./db";

function parseWorld(document: unknown): World {
  if (typeof document === "string") return JSON.parse(document) as World;
  return document as World;
}

export async function loadWorld(): Promise<World> {
  const rows = await sql<{ document: unknown }>(
    "select document from worlds where id = $1",
    [SAMPLE_WORLD_ID],
  );
  if (rows[0]) return parseWorld(rows[0].document);
  const world = createSampleWorld();
  await sql(
    "insert into worlds (id, document) values ($1, $2::jsonb) on conflict (id) do nothing",
    [SAMPLE_WORLD_ID, JSON.stringify(world)],
  );
  const again = await sql<{ document: unknown }>(
    "select document from worlds where id = $1",
    [SAMPLE_WORLD_ID],
  );
  return again[0] ? parseWorld(again[0].document) : world;
}

export async function saveWorld(world: World): Promise<void> {
  await sql(
    `insert into worlds (id, document, updated_at)
     values ($1, $2::jsonb, now())
     on conflict (id) do update set document = excluded.document, updated_at = now()`,
    [world.id, JSON.stringify(world)],
  );
}

export async function mutateWorld(mutate: (world: World) => World): Promise<World> {
  const current = await loadWorld();
  const next = mutate(current);
  await saveWorld(next);
  return next;
}

export async function restoreSampleWorld(): Promise<World> {
  const world = createSampleWorld();
  await saveWorld(world);
  return world;
}
