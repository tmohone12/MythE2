import { createMemoryEngineRepository } from "@/engine/memory";
import { emptyRecord } from "@/engine/record";
import { createSampleEngine, engineFromWorld, projectWorld } from "@/engine/migrate";
import { mergeWorldIntoSnapshot } from "@/engine/world-sync";
import { newId } from "@/world/ids";
import { createSampleWorld } from "@/world/seed";
import type { World } from "@/world/types";
import { EMPTY_KEYS, type AppStore, type NarratorSave, type StoryMessage, type StoryRecord } from "./types";

export function createMemoryStore(seed: World = createSampleWorld()): AppStore {
  const repo = createMemoryEngineRepository(emptyRecord(engineFromWorld(seed)));
  const stories = new Map<string, StoryRecord>();
  const messages = new Map<string, StoryMessage[]>();
  let narrator: NarratorSave = { provider: "auto", keys: { ...EMPTY_KEYS } };

  return {
    async loadWorld() {
      return projectWorld((await repo.load()).snapshot);
    },
    async saveWorld(next) {
      const record = await repo.load();
      record.snapshot = mergeWorldIntoSnapshot(record.snapshot, next);
      record.events.push({
        id: newId("evt"),
        turnId: "turn-world-save",
        campaignId: record.snapshot.campaigns[0]?.id ?? "campaign",
        idempotencyKey: `world-save-${record.events.length}`,
        kind: "world_saved",
        payload: { worldId: next.id },
        createdAt: new Date().toISOString(),
      });
      await repo.save(record);
    },
    async resetSample() {
      await repo.save(emptyRecord(createSampleEngine()));
      return createSampleWorld();
    },
    async commitTurn(proposal) {
      return repo.commitTurn(proposal);
    },
    async listStories() {
      return [...stories.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 20);
    },
    async getStory(id) {
      const story = stories.get(id);
      return story ? structuredClone(story) : null;
    },
    async listMessages(storyId) {
      return structuredClone(messages.get(storyId) ?? []);
    },
    async saveStory(story) {
      stories.set(story.id, structuredClone(story));
    },
    async saveMessages(storyId, next) {
      messages.set(storyId, structuredClone(next));
    },
    async loadNarrator() {
      return structuredClone(narrator);
    },
    async saveNarrator(settings) {
      narrator = structuredClone(settings);
    },
  };
}
