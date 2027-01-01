import { createSampleWorld } from "@/world/seed";
import type { World } from "@/world/types";
import { EMPTY_KEYS, type AppStore, type NarratorSave, type StoryMessage, type StoryRecord } from "./types";

export function createMemoryStore(seed: World = createSampleWorld()): AppStore {
  let world = structuredClone(seed);
  const stories = new Map<string, StoryRecord>();
  const messages = new Map<string, StoryMessage[]>();
  let narrator: NarratorSave = { provider: "auto", keys: { ...EMPTY_KEYS } };

  return {
    async loadWorld() {
      return structuredClone(world);
    },
    async saveWorld(next) {
      world = structuredClone(next);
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
