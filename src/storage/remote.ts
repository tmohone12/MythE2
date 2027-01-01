import type { TurnProposal, TurnResult } from "@/engine/types";
import type { World } from "@/world/types";
import type { AppStore, NarratorSave, StoryMessage, StoryRecord } from "./types";

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/store", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "The saved world could not be reached.");
  return payload;
}

export function createRemoteStore(): AppStore {
  return {
    loadWorld: () => call<{ world: World }>({ op: "loadWorld" }).then((payload) => payload.world),
    saveWorld: (world) => call({ op: "saveWorld", world }).then(() => undefined),
    resetSample: () => call<{ world: World }>({ op: "resetSample" }).then((payload) => payload.world),
    commitTurn: (proposal: TurnProposal) =>
      call<{ result: TurnResult }>({ op: "commitTurn", proposal }).then((payload) => payload.result),
    listStories: () => call<{ stories: StoryRecord[] }>({ op: "listStories" }).then((payload) => payload.stories),
    getStory: (id) => call<{ story: StoryRecord | null }>({ op: "getStory", id }).then((payload) => payload.story),
    listMessages: (storyId) =>
      call<{ messages: StoryMessage[] }>({ op: "listMessages", storyId }).then((payload) => payload.messages),
    saveStory: (story) => call({ op: "saveStory", story }).then(() => undefined),
    saveMessages: (storyId, messages) => call({ op: "saveMessages", storyId, messages }).then(() => undefined),
    loadNarrator: () => call<{ narrator: NarratorSave }>({ op: "loadNarrator" }).then((payload) => payload.narrator),
    saveNarrator: (settings) => call({ op: "saveNarrator", settings }).then(() => undefined),
  };
}

export async function storageMode(): Promise<"browser" | "database"> {
  const response = await fetch("/api/storage", { cache: "no-store" });
  const payload = (await response.json()) as { mode?: "browser" | "database" };
  return payload.mode === "database" ? "database" : "browser";
}
