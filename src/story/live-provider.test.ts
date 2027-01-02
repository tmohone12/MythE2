import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as store } from "@/app/api/store/route";
import { POST as play } from "@/app/api/narrate/route";
import { playTurn } from "@/server/turn";
import { createSampleWorld } from "@/world/seed";
import { runScene } from "./run";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mythe2-live-"));
  vi.stubEnv("MYTHE2_DATA_DIR", dir);
  for (const key of ["GOOGLE", "GEMINI", "OPENAI", "XAI", "ANTHROPIC", "OPENROUTER", "NANOGPT"]) vi.stubEnv(`${key}_API_KEY`, "");
  vi.stubEnv("NARRATOR_API_KEY", "");
  vi.stubEnv("NARRATOR_BASE_URL", "");
  vi.stubEnv("NARRATOR_MODEL", "");
  vi.stubEnv("NARRATOR_PROVIDER", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

function sse(chunks: string[], finish = true): Response {
  const lines = chunks.map((content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}`);
  if (finish) {
    lines.push('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}');
    lines.push("data: [DONE]");
  }
  return new Response(`${lines.join("\n")}\n`);
}

function mockCompatible(handler: (body: { messages: { role: string; content: string }[] }) => Response | Promise<Response>) {
  vi.stubEnv("NARRATOR_PROVIDER", "compatible");
  vi.stubEnv("NARRATOR_BASE_URL", "https://narrator.test/v1");
  vi.stubEnv("NARRATOR_API_KEY", "test-key");
  vi.stubEnv("NARRATOR_MODEL", "glm-4.7");
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    expect(String(input)).toBe("https://narrator.test/v1/chat/completions");
    const body = JSON.parse(String(init?.body ?? "{}")) as { messages: { role: string; content: string }[]; stream?: boolean; tools?: unknown[] };
    expect(body.stream).toBe(true);
    return handler(body);
  });
}

const scene = {
  world: createSampleWorld(),
  characterId: "char-aurion",
  characterSlug: "aurion",
  placeId: "place-emberhold",
  history: [],
  kind: "open" as const,
  storyId: "live-run",
  replyId: "answer1",
  journal: [],
};

it("runs a live compatible turn through the context compiler and streams prose", async () => {
  mockCompatible(() => sse(["Emberhold waits. ", "\"Name yourself,\" Lysara says."]));
  const streamed: string[] = [];
  const result = await runScene(scene, undefined, (chunk) => streamed.push(chunk));
  expect(result.content).toBe('Emberhold waits. "Name yourself," Lysara says.');
  expect(streamed.join("")).toBe(result.content);
  expect(result.entry.receipt?.model).toBe("glm-4.7");
  expect(result.entry.receipt?.calls).toBe(1);
});

it("lets the live narrator take a tool round before narrating", async () => {
  mockCompatible((body) => {
    const last = body.messages.at(-1);
    if (last?.role === "tool" || (last?.content ?? "").includes("Tool result")) return sse(["Lysara keeps the promise to herself."]);
    return sse(['{"tool":"find","query":"Lysara"}']);
  });
  const streamed: string[] = [];
  const result = await runScene({ ...scene, kind: "turn", mode: "say", playerText: "Ask Lysara who is here" }, undefined, (chunk) => streamed.push(chunk));
  expect(result.content).toBe("Lysara keeps the promise to herself.");
  expect(streamed.join("")).toBe(result.content);
  expect(streamed.join("")).not.toContain("tool");
  expect(result.entry.receipt?.calls).toBe(2);
  expect(result.entry.receipt?.tools).toContain("find");
});

it("uses native tool calls for OpenAI-compatible providers and never streams the tool JSON", async () => {
  mockCompatible((body) => {
    expect(Array.isArray((body as { tools?: unknown[] }).tools)).toBe(true);
    expect((body as { tool_choice?: string }).tool_choice).toBe("auto");
    const last = body.messages.at(-1);
    if (last?.role === "tool") return sse(["Lysara keeps the promise to herself."]);
    return new Response([
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-1","function":{"name":"find","arguments":"{\\"query\\":\\"Lysara\\"}"}}]},"finish_reason":"tool_calls"}]}',
      "data: [DONE]",
      "",
    ].join("\n"));
  });
  const streamed: string[] = [];
  const result = await runScene({ ...scene, kind: "turn", mode: "say", playerText: "Ask Lysara who is here" }, undefined, (chunk) => streamed.push(chunk));
  expect(result.content).toBe("Lysara keeps the promise to herself.");
  expect(streamed.join("")).toBe(result.content);
  expect(streamed.join("")).not.toContain("tool");
  expect(result.entry.receipt?.tools).toContain("find");
});

it("saves prose when a live model returns no tool calls", async () => {
  mockCompatible((body) => {
    expect(Array.isArray((body as { tools?: unknown[] }).tools)).toBe(true);
    expect((body as { tool_choice?: string }).tool_choice).toBe("auto");
    return sse(["A stranger waits by the door and says nothing of tools."]);
  });
  const result = await runScene({ ...scene, kind: "turn", mode: "do", playerText: "I look around" });
  expect(result.content).toContain("A stranger waits");
  expect(result.entry.events.filter((event) => event.kind === "create_character")).toEqual([]);
});

it("does not save a failed live turn and does not apply a retry twice", async () => {
  const request = (body: object) => new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
  expect((await store(request({ op: "start", id: "demo", characterId: "char-aurion" }))).status).toBe(200);

  mockCompatible(() => new Response("nope", { status: 500 }));
  await expect(playTurn({ kind: "open", storyId: "demo", requestId: "opening", revision: 1 })).rejects.toThrow();
  expect(await readFile(join(dir, "stories/demo/turns.jsonl"), "utf8").catch(() => "")).not.toContain("opening");

  mockCompatible(() => sse(["The gate is open. ", "\"Come in,\" she says."]));
  const opened = await playTurn({ kind: "open", storyId: "demo", requestId: "opening", revision: 1 });
  expect(opened.revision).toBe(2);
  expect(opened.messages.at(-1)?.content).toContain("Come in");

  const pay = { kind: "turn", storyId: "demo", mode: "do", text: "pay 2 marks to Lysara Vael", requestId: "payment", revision: 2 };
  mockCompatible(() => sse(["Lysara takes the coins."]));
  const first = await playTurn(pay);
  expect(first.latest?.receipt?.marks).toBe(8);
  const replay = await playTurn(pay);
  expect(replay).toEqual(first);
  const log = await readFile(join(dir, "stories/demo/turns.jsonl"), "utf8");
  expect(log.trim().split("\n")).toHaveLength(3);
});

it("uses a saved OpenRouter model on the next turn without changing the server env", async () => {
  const request = (body: object) => new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
  vi.stubEnv("NARRATOR_PROVIDER", "compatible");
  vi.stubEnv("NARRATOR_BASE_URL", "https://openrouter.ai/api/v1");
  vi.stubEnv("NARRATOR_API_KEY", "or-live-key");
  vi.stubEnv("NARRATOR_MODEL", "z-ai/glm-5.3-flash");
  expect((await store(request({
    op: "saveNarrator",
    settings: { provider: "openrouter", model: "z-ai/glm-4.7", keys: { openai: "", xai: "", openrouter: "", nanogpt: "", compatible: "", anthropic: "", google: "" } },
  }))).status).toBe(200);
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    expect(String(input)).toBe("https://openrouter.ai/api/v1/chat/completions");
    const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
    expect(body.model).toBe("z-ai/glm-4.7");
    return sse(["The saved model answered."]);
  });
  try {
    expect((await store(request({ op: "start", id: "demo", characterId: "char-aurion" }))).status).toBe(200);
    const opened = await playTurn({ kind: "open", storyId: "demo", requestId: "opening", revision: 1 });
    expect(opened.latest?.receipt?.model).toBe("z-ai/glm-4.7");
    expect(opened.messages.at(-1)?.content).toContain("saved model");
  } finally {
    fetcher.mockRestore();
  }
});

it("streams a mocked provider turn to the play route and commits only after the reply finishes", async () => {
  const request = (body: object, accept?: string) => new Request("http://localhost/api", {
    method: "POST",
    headers: accept ? { accept } : undefined,
    body: JSON.stringify(body),
  });
  expect((await store(request({ op: "start", id: "demo", characterId: "char-aurion" }))).status).toBe(200);
  mockCompatible(() => sse(["Hall light. ", "\"Speak,\" Lysara says."]));
  const response = await play(request({ kind: "open", storyId: "demo", requestId: "opening", revision: 1 }, "application/x-ndjson"));
  expect(response.headers.get("content-type")).toContain("application/x-ndjson");
  const text = await response.text();
  const events = text.trim().split("\n").map((line) => JSON.parse(line) as { event: string; text?: string; scene?: { revision: number } });
  expect(events.filter((item) => item.event === "delta").map((item) => item.text).join("")).toContain("Lysara");
  expect(events.at(-1)).toMatchObject({ event: "done", scene: { revision: 2 } });
});
