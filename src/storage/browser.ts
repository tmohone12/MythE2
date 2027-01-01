import { createMemoryEngineRepository } from "@/engine/memory";
import { emptyRecord } from "@/engine/record";
import { createSampleEngine, engineFromWorld, projectWorld } from "@/engine/migrate";
import type { EngineRecord, TurnProposal } from "@/engine/types";
import { mergeWorldIntoSnapshot, recordFromUnknown, worldFromRecord } from "@/engine/world-sync";
import { newId } from "@/world/ids";
import { createSampleWorld, SAMPLE_WORLD_ID } from "@/world/seed";
import type { World } from "@/world/types";
import { EMPTY_KEYS, type AppStore, type NarratorSave, type StoryMessage, type StoryRecord } from "./types";

const DB_NAME = "mythengine";
const DB_VERSION = 2;

interface BrowserData {
  engine: EngineRecord | null;
  world: World | null;
  stories: StoryRecord[];
  messages: Record<string, StoryMessage[]>;
  narrator: NarratorSave;
}

function emptyData(): BrowserData {
  return {
    engine: null,
    world: null,
    stories: [],
    messages: {},
    narrator: { provider: "auto", keys: { ...EMPTY_KEYS } },
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("data")) db.createObjectStore("data");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The browser could not open saved stories."));
  });
}

async function readData(): Promise<BrowserData> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("data", "readonly");
    const request = tx.objectStore("data").get("app");
    request.onsuccess = () => resolve((request.result as BrowserData | undefined) ?? emptyData());
    request.onerror = () => reject(request.error ?? new Error("Saved stories could not be read."));
  });
}

async function writeData(data: BrowserData): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("data", "readwrite");
    tx.objectStore("data").put(data, "app");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Saved stories could not be written."));
  });
}

function engineOf(data: BrowserData): EngineRecord {
  const saved = recordFromUnknown(data.engine);
  if (saved) return saved;
  if (data.world) return emptyRecord(engineFromWorld(data.world));
  return emptyRecord(createSampleEngine());
}

async function withEngine<T>(fn: (record: EngineRecord, data: BrowserData) => Promise<T> | T): Promise<T> {
  const data = await readData();
  const record = engineOf(data);
  const result = await fn(record, data);
  data.engine = record;
  data.world = worldFromRecord(record);
  await writeData(data);
  return result;
}

export function createBrowserStore(): AppStore {
  return {
    async loadWorld() {
      const data = await readData();
      const record = engineOf(data);
      if (!data.engine) {
        data.engine = record;
        data.world = worldFromRecord(record);
        await writeData(data);
      }
      return projectWorld(record.snapshot);
    },
    async saveWorld(world) {
      await withEngine(async (record) => {
        record.snapshot = mergeWorldIntoSnapshot(record.snapshot, world);
        record.events.push({
          id: newId("evt"),
          turnId: "turn-world-save",
          campaignId: record.snapshot.campaigns[0]?.id ?? "campaign",
          idempotencyKey: `world-save-${record.events.length}`,
          kind: "world_saved",
          payload: { worldId: world.id },
          createdAt: new Date().toISOString(),
        });
      });
    },
    async resetSample() {
      const data = await readData();
      const record = emptyRecord(createSampleEngine());
      data.engine = record;
      data.world = createSampleWorld();
      await writeData(data);
      return createSampleWorld();
    },
    async commitTurn(proposal: TurnProposal) {
      const data = await readData();
      const repo = createMemoryEngineRepository(engineOf(data));
      const result = await repo.commitTurn(proposal);
      const record = await repo.load();
      data.engine = record;
      data.world = worldFromRecord(record);
      await writeData(data);
      return result;
    },
    async listStories() {
      const data = await readData();
      return data.stories.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 20);
    },
    async getStory(id) {
      const data = await readData();
      return data.stories.find((story) => story.id === id) ?? null;
    },
    async listMessages(storyId) {
      const data = await readData();
      return data.messages[storyId] ?? [];
    },
    async saveStory(story) {
      const data = await readData();
      data.stories = [story, ...data.stories.filter((item) => item.id !== story.id)];
      if (!data.engine) data.engine = engineOf(data);
      await writeData(data);
    },
    async saveMessages(storyId, messages) {
      const data = await readData();
      data.messages[storyId] = messages;
      const story = data.stories.find((item) => item.id === storyId);
      if (story) story.updated_at = new Date().toISOString();
      if (!data.engine) data.engine = engineOf(data);
      await writeData(data);
    },
    async loadNarrator() {
      const data = await readData();
      return data.narrator ?? { provider: "auto", keys: { ...EMPTY_KEYS } };
    },
    async saveNarrator(settings) {
      const data = await readData();
      data.narrator = settings;
      if (!data.engine) data.engine = engineOf(data);
      await writeData(data);
    },
  };
}

export { SAMPLE_WORLD_ID };
