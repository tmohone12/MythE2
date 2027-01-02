import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as store } from "@/app/api/store/route";
import { POST as play } from "@/app/api/narrate/route";
import { GET } from "@/app/api/storage/route";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mythe2-play-"));
  vi.stubEnv("MYTHE2_DATA_DIR", dir);
  for (const key of ["GOOGLE", "GEMINI", "OPENAI", "XAI", "ANTHROPIC", "OPENROUTER", "NANOGPT"]) vi.stubEnv(`${key}_API_KEY`, "");
  vi.stubEnv("NARRATOR_API_KEY", "");
  vi.stubEnv("NARRATOR_BASE_URL", "");
  vi.stubEnv("NARRATOR_MODEL", "");
  vi.stubEnv("NARRATOR_PROVIDER", "");
});
afterEach(async () => { vi.unstubAllEnvs(); await rm(dir, {recursive:true, force:true}); });
const request = (body:object) => new Request("http://localhost/api", {method:"POST",body:JSON.stringify(body)});
const start = () => store(request({op:"start",id:"demo",characterId:"char-aurion"}));
const action = (text:string, revision:number, requestId:string) => play(request({ kind:"turn", storyId:"demo", mode:"do", requestId, revision, text }));

it("accepts only intent and commits once, even if the client misses the response", async () => {
  expect(await (await GET()).json()).toEqual({ mode:"files" });
  expect((await start()).status).toBe(200);
  expect((await play(request({kind:"open",storyId:"demo",requestId:"opening",revision:1}))).status).toBe(200);
  const pay = () => action("pay 2 marks to Lysara Vael",2,"payment");
  const saved = await (await pay()).json();
  expect(saved).toMatchObject({revision:3,latest:{receipt:{marks:8}}});
  expect(await (await pay()).json()).toEqual(saved);
  expect((await action("wait 1 day",2,"other")).status).toBe(409);
  expect((await action("pay 999 marks to Lysara Vael",3,"bad")).status).toBe(400);
  expect((await store(request({op:"saveScene",story:{id:"demo"},messages:[],expectedLastId:null}))).status).toBe(400);
  const log = await readFile(join(dir,"stories/demo/turns.jsonl"),"utf8");
  expect(log.trim().split("\n")).toHaveLength(3);
  expect(log).not.toContain("OPENAI_API_KEY");
  expect((await action("wait 1 day",3,"wait")).status).toBe(200);
});
import { writeFile } from "node:fs/promises";
import { playTurn } from "@/server/turn";

it("archives a promise on departure and drops the closed chapter on undo", async () => {
  await start();
  const send = (revision:number, kind:string, text?:string) => playTurn({
    storyId:"demo", requestId:`r${revision}`, revision, kind, mode:"do", text,
  }, async () => revision === 2 ? "Lysara pledges the amber key." : "The sky darkens.");
  await send(1,"open");
  await send(2,"continue");
  const traveled = await send(3,"turn","go to The Glass Harbor");
  const memory = (file:string) => readFile(join(dir,`stories/demo/memory/${file}.md`),"utf8").catch(()=>"");
  expect(await memory("chapters")).toContain("amber key");
  expect(await memory("chapters")).toContain("Chapter 1");
  expect(await memory("arcs")).toContain("amber key");
  await send(traveled.revision,"undo");
  expect(await memory("chapters")).not.toContain("amber key");
  expect(await memory("arcs")).not.toContain("amber key");
  await send(traveled.revision + 1,"undo");
  const scene = await send(traveled.revision + 2,"turn","go to The Glass Harbor");
  expect(scene.messages.map(m=>m.content).join(" ")).not.toContain("amber key");
  expect(await memory("chapters")).not.toContain("amber key");
});

it("compacts long scenes, loads only active evidence and ignores altered summary files", async () => {
  await start();
  const cmd = (revision:number, kind:string) => ({storyId:"demo",requestId:`t${revision}`,revision,kind});
  const first = await playTurn(cmd(1,"open"),async()=>"Lysara pledges the amber key. " + "a".repeat(6400));
  await playTurn(cmd(2,"continue"),async()=>"At the gate. " + "b".repeat(6200));
  await writeFile(join(dir,"stories/demo/memory/arcs.md"),"Forged evidence");
  const result = await playTurn(cmd(3,"continue"),async chat=>{
    expect(chat[0].content).toContain("## Story so far");
    expect(chat[0].content).toContain("amber key");
    expect(JSON.stringify(chat)).not.toContain("Forged evidence");
    expect(JSON.stringify(chat)).not.toContain("a".repeat(500));
    return "Dawn.";
  });
  expect(result.latest?.receipt?.sources).toContain(first.latest!.replyId);
  expect(result.latest?.receipt?.historyIds).not.toContain(first.latest!.replyId);
  expect(result.latest?.receipt?.calls).toBe(1);
});

it("recalls a pledge by concept after travel, never the superseded reply", async () => {
  await start();
  const cmd = (revision:number, kind:string) => ({storyId:"demo",requestId:`m${revision}`,revision,kind});
  await playTurn(cmd(1,"open"),async()=>"Lysara made a pledge about the ruby crown.");
  const replacement = await playTurn(cmd(2,"retry"),async()=>"Lysara made a pledge about the amber key.");
  await playTurn(cmd(3,"continue"),async()=>"The gate closed.");
  const traveled = await playTurn({...cmd(4,"turn"),mode:"do",text:"go to The Glass Harbor"},async()=>"At sea.");
  const recalled = await playTurn({...cmd(traveled.revision,"turn"),mode:"say",text:"What was the oath?"},async chat=>{
    expect(chat[0].content.includes("amber key")).toBe(true);
    expect(JSON.stringify(chat)).not.toContain("ruby crown");
    return "A pause.";
  });
  expect(recalled.latest?.receipt?.sources).toContain(replacement.latest!.replyId);
  expect(recalled.latest?.receipt?.calls).toBe(1);
});

it("uses file instructions, structured inventory and initial state, not a fresh sample on every turn", async () => {
  await start();
  const origin = JSON.parse(await readFile(join(dir,"stories/demo/initial.json"),"utf8"));
  expect(origin.campaign.inventory["char-aurion"]).toEqual(["item-blade"]);
  expect(origin.campaign.relationships["char-aurion"].house).toBe("house-vael");
  await writeFile(join(dir,"gm/instructions.md"),"Speak in short sentences.");
  const result = await playTurn({kind:"open",storyId:"demo",requestId:"one",revision:1}, async messages => {
    expect(messages[0].content).toContain("Speak in short sentences.");
    expect(messages[0].content).toContain("Leave player choices to the player.");
    expect(messages[0].content).toContain("Never default to the player's race");
    return "High tide.";
  });
  expect(result.latest?.receipt?.marks).toBe(origin.campaign.resources["char-aurion"].marks);
});

it("rejects one of two concurrent commits and publishes nothing on a failed generation", async () => {
  await start();
  const open = {kind:"open",storyId:"demo",requestId:"one",revision:1};
  await expect(playTurn(open,async () => { throw new Error("offline"); })).rejects.toThrow("offline");
  await playTurn(open,async () => "At the gate.");
  const results = await Promise.all([action("wait 1 day",2,"a"), action("wait 2 days",2,"b")]);
  expect(results.map(item => item.status).sort()).toEqual([200,409]);
  const log = await readFile(join(dir,"stories/demo/turns.jsonl"),"utf8");
  expect(log.trim().split("\n")).toHaveLength(4);
});
it("does not publish a world edit that would break saved inventory or relationships", async () => {
  const world = (await (await store(request({op:"loadWorld"}))).json()).world;
  const actor = world.files.find((f:{id:string})=>f.id === "char-aurion");
  actor.values.inventory = ["item-blade"];
  expect((await store(request({op:"saveWorld",world}))).status).toBe(200);
  await start();
  actor.values.inventory = [];
  world.files = world.files.filter((f:{id:string})=>f.id !== "item-blade");
  expect((await store(request({op:"saveWorld",world}))).status).toBe(409);
});
