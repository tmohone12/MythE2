import { it, expect } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { startScene, stageChanges } from "@/story/journal";
import { readScene, saveSceneFiles } from "./story-files";
import type { StoryMessage } from "./types";

function fixture() {
  const files = new Map<string,string>();
  const tx = {
    async read(key:string) { return files.get(key) ?? null; },
    write(key:string, text:string) { files.set(key,text); },
    append(key:string, entry:unknown) { files.set(key,(files.get(key) ?? "") + JSON.stringify(entry) + "\n"); },
  };
  const world = createSampleWorld();
  const actor = "char-aurion";
  const first = startScene(world, "demo", actor, "place-emberhold");
  const { entry } = stageChanges(first, "n1", actor, [
    {kind:"transfer",fromId:actor,toId:"char-lysara",amount:2,resource:"marks"},
  ]);
  const story = { id:"demo", character_id:actor, character_name:"Aurion", character_slug:"aurion",
    updated_at:new Date().toISOString(), place_id:"place-emberhold", journal:[entry] };
  const messages: StoryMessage[] = [
    {id:"p1", role:"player", content:"You pay 2 marks to Lysara Vael.", action_mode:"do"},
    {id:"n1", role:"narrator", content:"Lysara nods.", action_mode:null},
  ];
  return { files, tx, world, story, messages, entry };
}

it("persists chapter prose as Markdown, structured state in JSON and one transaction per JSONL line", async () => {
  const { files, tx, world, story, messages } = fixture();
  await saveSceneFiles(tx,world,story,messages,null);
  await saveSceneFiles(tx,world,story,messages,null);
  expect(await readScene(tx,"demo")).toEqual({story,messages});
  expect(files.get("stories/demo/chapters/n1.md")).toBe("Lysara nods.");
  const state = JSON.parse(files.get("stories/demo/state.json")!);
  expect(state.campaign.resources["char-aurion"].marks).toBe(8);
  expect(state.campaign.calendarDay).toBe(1);
  expect(state.campaign.locations["char-aurion"]).toBe("place-emberhold");
  expect(files.get("stories/demo/turns.jsonl")!.trim().split("\n")).toHaveLength(1);
});
it("retry changes the reply without appending a second transfer, undo keeps all prior bytes", async () => {
  const { files, tx, world, story, messages, entry } = fixture();
  const path = "stories/demo/turns.jsonl";
  await saveSceneFiles(tx,world,story,messages,null);
  const initial = files.get(path)!;
  const retry = { ...story, journal: [{ ...entry, replyId: "n2" }] };
  const updated = [messages[0], { ...messages[1], id: "n2", content: "Lysara accepts." }];
  await saveSceneFiles(tx,world,retry,updated,"n1");
  expect(files.get(path)!.startsWith(initial)).toBe(true);
  expect(files.get(path)!.slice(initial.length)).not.toContain(entry.events[0].id);
  expect((await readScene(tx,"demo"))?.story.journal).toEqual(retry.journal);
  await saveSceneFiles(tx,world,{...story,journal:[]},[],"n2");
  expect(files.get(path)!.trim().split("\n")).toHaveLength(3);
  expect(JSON.parse(files.get("stories/demo/state.json")!).campaign.resources["char-aurion"].marks).toBe(10);
  expect((await readScene(tx,"demo"))?.messages).toEqual([]);
});
it("rejects changes not authorized by the action and malformed slot IDs", async () => {
  const { tx, world, story, messages } = fixture();
  await expect(saveSceneFiles(tx,world,{...story,id:"../other"},messages,null)).rejects.toThrow();
  messages[0].content = "You pay 1 mark to Lysara Vael.";
  await expect(saveSceneFiles(tx,world,story,messages,null)).rejects.toThrow();
});
