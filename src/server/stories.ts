import { newId } from "@/world/ids";
import { getFile, getFileBySlug } from "@/world/lookup";
import { charactersIn } from "@/world/resolve";
import type { World } from "@/world/types";
import type { ActionMode } from "@/story/actions";
import { sql } from "./db";
import { loadWorld } from "./store";

export interface StoryRecord {
  id: string;
  character_id: string;
  character_slug: string;
  character_name: string;
  place_id: string | null;
  updated_at: string;
}

export interface StoryMessage {
  id: string;
  role: "player" | "narrator";
  content: string;
  action_mode: ActionMode | null;
}

export async function listStories(): Promise<StoryRecord[]> {
  return sql<StoryRecord>(
    `select id, character_id, character_slug, character_name, place_id, updated_at
     from stories order by updated_at desc limit 20`,
  );
}

export async function getStory(id: string): Promise<StoryRecord | null> {
  const rows = await sql<StoryRecord>(
    `select id, character_id, character_slug, character_name, place_id, updated_at
     from stories where id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function listMessages(storyId: string): Promise<StoryMessage[]> {
  return sql<StoryMessage>(
    `select id, role, content, action_mode from story_messages where story_id = $1 order by created_at asc`,
    [storyId],
  );
}

export async function createStory(characterSlug: string): Promise<StoryRecord> {
  const world = await loadWorld();
  const character = getFileBySlug(world, characterSlug);
  const allowed = charactersIn(world).some((file) => file.slug === characterSlug);
  if (!character || !allowed) {
    throw new Error("Choose a character from this world.");
  }
  const home = typeof character.values.home === "string" ? character.values.home : null;
  const story: StoryRecord = {
    id: newId("story"),
    character_id: character.id,
    character_slug: character.slug,
    character_name: character.name,
    place_id: home,
    updated_at: new Date().toISOString(),
  };
  await sql(
    `insert into stories (id, character_id, character_slug, character_name, place_id)
     values ($1, $2, $3, $4, $5)`,
    [story.id, story.character_id, story.character_slug, story.character_name, story.place_id],
  );
  return story;
}

export async function addMessage(
  storyId: string,
  role: "player" | "narrator",
  content: string,
  actionMode: ActionMode | null = null,
): Promise<void> {
  await sql(
    `insert into story_messages (id, story_id, role, content, action_mode) values ($1, $2, $3, $4, $5)`,
    [newId("msg"), storyId, role, content, actionMode],
  );
  await sql(`update stories set updated_at = now() where id = $1`, [storyId]);
}

export async function deleteMessage(id: string): Promise<void> {
  await sql(`delete from story_messages where id = $1`, [id]);
}

export async function undoLastTurn(storyId: string): Promise<StoryMessage[]> {
  const messages = await listMessages(storyId);
  if (messages.length <= 1) return messages;
  const last = messages.at(-1);
  if (!last) return messages;
  await deleteMessage(last.id);
  if (last.role === "narrator") {
    const previous = messages.at(-2);
    if (previous?.role === "player") await deleteMessage(previous.id);
  }
  await sql(`update stories set updated_at = now() where id = $1`, [storyId]);
  return listMessages(storyId);
}

export async function removeLastNarrator(storyId: string): Promise<StoryMessage | null> {
  const messages = await listMessages(storyId);
  const last = messages.at(-1);
  if (!last || last.role !== "narrator") return null;
  await deleteMessage(last.id);
  return last;
}

export async function setStoryPlace(storyId: string, placeId: string): Promise<void> {
  await sql(`update stories set place_id = $2, updated_at = now() where id = $1`, [storyId, placeId]);
}

export function characterForStory(world: World, story: StoryRecord) {
  return getFile(world, story.character_id) ?? getFileBySlug(world, story.character_slug);
}
