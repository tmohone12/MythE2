import type { World } from "@/world/types";
import type { NarratorSave, SceneView, StoryRecord } from "./types";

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

export async function getClientStore() {
  return {
    loadWorld: () => call<{world:World}>({op:"loadWorld"}).then(r=>r.world),
    saveWorld: (world:World) => call({op:"saveWorld",world}),
    resetSample: () => call<{world:World}>({op:"resetSample"}).then(r=>r.world),
    start: (id:string,characterId:string) => call({op:"start",id,characterId}),
    scene: (id:string) => call<{scene:SceneView|null}>({op:"scene",id}).then(r=>r.scene),
    listStories: () => call<{stories:StoryRecord[]}>({op:"listStories"}).then(r=>r.stories),
    loadNarrator: () => call<{narrator:NarratorSave}>({op:"loadNarrator"}).then(r=>r.narrator),
    saveNarrator: (settings:NarratorSave) => call({op:"saveNarrator",settings}),
    loadStorySettings: () => call<{story: import("@/authoring/types").StoryManifest}>({op:"loadStorySettings"}).then(r=>r.story),
    saveStorySettings: (story: { premise: string; tone: string; genre: string; pov: string; tense: string; contentStyle: string }) =>
      call<{story: import("@/authoring/types").StoryManifest}>({op:"saveStorySettings", ...story}).then(r=>r.story),
    listPlayRecords: () => call<{records: import("./types").PlayRecordView[]}>({op:"listPlayRecords"}).then(r=>r.records),
    savePlayRecord: (storyId: string, recordId: string, edit: { name?: string; values?: Record<string, string | number | string[] | null> }) =>
      call({op:"savePlayRecord", storyId, recordId, ...edit}),
    deletePlayRecord: (storyId: string, recordId: string) => call({op:"deletePlayRecord", storyId, recordId}),
  };
}
