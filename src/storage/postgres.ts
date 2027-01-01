import { createSampleWorld, SAMPLE_WORLD_ID } from "@/world/seed";
import type { World } from "@/world/types";
import { databaseConfigured, sql } from "@/server/db";
import { POSTGRES_SCHEMA } from "./schema";
import { type AppStore, type NarratorSave, type StoryMessage, type StoryRecord } from "./types";
import type { NarratorProviderId } from "@/story/provider-choice";

let ready: Promise<void> | null = null;

async function ensureSchema(): Promise<void> {
  ready ??= (async () => {
    for (const statement of POSTGRES_SCHEMA) await sql(statement);
  })().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  await ready;
}

function parseWorld(document: unknown): World {
  if (typeof document === "string") return JSON.parse(document) as World;
  return document as World;
}

function stamp(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function asStory(row: StoryRecord): StoryRecord {
  return { ...row, updated_at: stamp(row.updated_at) };
}

export function createPostgresStore(): AppStore {
  return {
    async loadWorld() {
      await ensureSchema();
      const rows = await sql<{ document: unknown }>("select document from worlds where id = $1", [SAMPLE_WORLD_ID]);
      if (rows[0]) return parseWorld(rows[0].document);
      const world = createSampleWorld();
      await sql("insert into worlds (id, document) values ($1, $2::jsonb) on conflict (id) do nothing", [
        SAMPLE_WORLD_ID,
        JSON.stringify(world),
      ]);
      return world;
    },
    async saveWorld(world) {
      await ensureSchema();
      await sql(
        `insert into worlds (id, document, updated_at)
         values ($1, $2::jsonb, now())
         on conflict (id) do update set document = excluded.document, updated_at = now()`,
        [world.id, JSON.stringify(world)],
      );
    },
    async listStories() {
      await ensureSchema();
      const rows = await sql<StoryRecord>(
        `select id, character_id, character_slug, character_name, place_id, updated_at
         from stories order by updated_at desc limit 20`,
      );
      return rows.map(asStory);
    },
    async getStory(id) {
      await ensureSchema();
      const rows = await sql<StoryRecord>(
        `select id, character_id, character_slug, character_name, place_id, updated_at
         from stories where id = $1`,
        [id],
      );
      return rows[0] ? asStory(rows[0]) : null;
    },
    async listMessages(storyId) {
      await ensureSchema();
      return sql<StoryMessage>(
        `select id, role, content, action_mode from story_messages where story_id = $1 order by created_at asc`,
        [storyId],
      );
    },
    async saveStory(story) {
      await ensureSchema();
      await sql(
        `insert into stories (id, character_id, character_slug, character_name, place_id, updated_at)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (id) do update set
           character_name = excluded.character_name,
           place_id = excluded.place_id,
           updated_at = excluded.updated_at`,
        [story.id, story.character_id, story.character_slug, story.character_name, story.place_id, story.updated_at],
      );
    },
    async saveMessages(storyId, messages) {
      await ensureSchema();
      await sql("delete from story_messages where story_id = $1", [storyId]);
      for (const message of messages) {
        await sql(
          `insert into story_messages (id, story_id, role, content, action_mode) values ($1, $2, $3, $4, $5)`,
          [message.id, storyId, message.role, message.content, message.action_mode],
        );
      }
      await sql("update stories set updated_at = now() where id = $1", [storyId]);
    },
    async loadNarrator() {
      await ensureSchema();
      const rows = await sql<{
        provider: string;
        openai_key: string | null;
        xai_key: string | null;
        anthropic_key: string | null;
        google_key: string | null;
      }>("select provider, openai_key, xai_key, anthropic_key, google_key from narrator_settings where id = $1", [
        "default",
      ]);
      const row = rows[0];
      return {
        provider: (row?.provider as NarratorProviderId) || "auto",
        keys: {
          openai: row?.openai_key ?? "",
          xai: row?.xai_key ?? "",
          anthropic: row?.anthropic_key ?? "",
          google: row?.google_key ?? "",
        },
      };
    },
    async saveNarrator(settings: NarratorSave) {
      await ensureSchema();
      await sql(
        `insert into narrator_settings (id, provider, openai_key, xai_key, anthropic_key, google_key, updated_at)
         values ($1, $2, $3, $4, $5, $6, now())
         on conflict (id) do update set
           provider = excluded.provider,
           openai_key = excluded.openai_key,
           xai_key = excluded.xai_key,
           anthropic_key = excluded.anthropic_key,
           google_key = excluded.google_key,
           updated_at = now()`,
        [
          "default",
          settings.provider,
          settings.keys.openai || null,
          settings.keys.xai || null,
          settings.keys.anthropic || null,
          settings.keys.google || null,
        ],
      );
    },
  };
}

export { databaseConfigured };
