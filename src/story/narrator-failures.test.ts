import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as store } from "@/app/api/store/route";
import { POST as play } from "@/app/api/narrate/route";
import { playTurn } from "@/server/turn";
import { collectProviderTurn, narratorDiagnostic } from "./providers";
import { askGM } from "./tool-round";

let dir: string;
const secret = "test-secret-narrator-key";
const playerText = "After i finish with them, i go to find my dragon";
const target = { model: "deepseek/deepseek-v4-pro-0813" };

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mythe2-hotfix-"));
  vi.stubEnv("MYTHE2_DATA_DIR", dir);
  for (const key of ["GOOGLE", "GEMINI", "OPENAI", "XAI", "ANTHROPIC", "OPENROUTER", "NANOGPT"]) vi.stubEnv(key + "_API_KEY", "");
  vi.stubEnv("NARRATOR_PROVIDER", "openrouter");
  vi.stubEnv("NARRATOR_BASE_URL", "");
  vi.stubEnv("NARRATOR_API_KEY", secret);
  vi.stubEnv("NARRATOR_MODEL", target.model);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

function event(value: unknown): string {
  return "data: " + JSON.stringify(value) + "\n\n";
}
function prose(content = "You climb the stairs and find the dragon waiting."): Response {
  return new Response(event({ choices: [{ delta: { content }, finish_reason: "stop" }] }) + "data: [DONE]\n\n");
}
function tool(name: string, args: object, index: number): Response {
  return new Response(event({ choices: [{
    delta: { tool_calls: [{ index: 0, id: "call-" + index, function: { name, arguments: JSON.stringify(args) } }] },
    finish_reason: "tool_calls",
  }] }) + "data: [DONE]\n\n");
}
function sequence(index: number): Response {
  if (index === 1) return tool("find", { query: "harbor" }, index);
  if (index === 2 || index === 3) return tool("read", { id: "place-harbor", fields: index === 2 ? ["name"] : ["name", "description"] }, index);
  return tool("move_character", { character: "char-aurion", place: "place-harbor" }, index);
}
async function snapshot(path = dir): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) Object.assign(files, await snapshot(full));
    else files[full.slice(dir.length)] = await readFile(full, "utf8");
  }
  return files;
}
async function openStory(fetchMock: ReturnType<typeof vi.spyOn>) {
  const request = new Request("http://localhost/api", { method: "POST", body: JSON.stringify({ op: "start", id: "demo", characterId: "char-aurion" }) });
  expect((await store(request)).status).toBe(200);
  fetchMock.mockImplementationOnce(async () => prose("The gate is open."));
  return playTurn({ kind: "open", storyId: "demo", requestId: "opening", revision: 1 });
}
function submit(revision: number, requestId: string, stream = false) {
  return play(new Request("http://localhost/api/narrate", {
    method: "POST",
    headers: stream ? { accept: "application/x-ndjson" } : {},
    body: JSON.stringify({ kind: "turn", storyId: "demo", mode: "story", text: playerText, revision, requestId }),
  }));
}

it("keeps a story change made in a fourth tool round and saves the final narration", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const opened = await openStory(fetchMock);
  let round = 0;
  const prompts: string[] = [];
  fetchMock.mockImplementation(async (_input, init) => {
    round++;
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
    prompts.push(body.messages.at(-1)?.content ?? "");
    return round <= 4 ? sequence(round) : prose();
  });
  const response = await submit(opened.revision, "dragon");
  const saved = await response.json();
  expect(response.status, JSON.stringify(saved)).toBe(200);
  expect(round).toBe(5);
  expect(prompts[3]).toContain("Narrate the player's action");
  expect(prompts[4]).toContain("No more tools are available");
  expect(saved.revision).toBeGreaterThanOrEqual(opened.revision + 1);
  expect(saved.latest?.receipt?.tools).toContain("move_character");
  expect(JSON.stringify(saved.latest)).toContain("place-harbor");
  expect(saved.story.place_id).toBe("place-harbor");
  expect(saved.messages.at(-1)?.content).toContain("find the dragon");
});

it("logs a failed second round without secrets and saves nothing, allowing the same input to be resent", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const fetchMock = vi.spyOn(globalThis, "fetch");
  const opened = await openStory(fetchMock);
  const before = await snapshot(join(dir, "stories"));

  let round = 0;
  fetchMock.mockImplementation(async () => {
    round++;
    if (round === 1) return tool("move_character", { character: "char-aurion", place: "place-harbor" }, round);
    return new Response("provider detail " + secret + " " + playerText, { status: 503 });
  });
  const failed = await submit(opened.revision, "failed");
  expect(failed.status).toBe(400);
  expect((await failed.json()).error).toContain("The narrator service returned an error");
  expect(await snapshot(join(dir, "stories"))).toEqual(before);
  expect(log).toHaveBeenCalledTimes(1);
  const logged = JSON.parse(String(log.mock.calls[0][1]));
  expect(logged).toMatchObject({ cause: "http_error", status: 503, model: target.model, toolRound: 2 });
  expect(typeof logged.elapsedMs).toBe("number");
  expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
  expect(JSON.stringify(log.mock.calls)).not.toContain(playerText);
  expect(JSON.stringify(log.mock.calls)).not.toContain("provider detail");

  round = 0;
  fetchMock.mockImplementation(async () => {
    round++;
    return tool("find", { query: "query-" + round }, round);
  });
  const endless = await submit(opened.revision, "endless", true);
  const events = (await endless.text()).trim().split("\n").map(line => JSON.parse(line));
  expect(events.at(-1)).toMatchObject({ event: "error", status: 400 });
  expect(events.at(-1).error).toContain("Your turn was not saved");
  expect(await snapshot(join(dir, "stories"))).toEqual(before);
  expect(JSON.parse(String(log.mock.calls[1][1]))).toMatchObject({ cause: "tool_round_limit", toolRound: 5 });

  round = 0;
  fetchMock.mockImplementation(async () => {
    round++;
    if (round === 1) return tool("move_character", { character: "char-aurion", place: "place-harbor" }, round);
    return new Response(event({ choices: [{ delta: { content: "Partial" } }] }));
  });
  const interrupted = await submit(opened.revision, "interrupted", true);
  const interruptedEvents = (await interrupted.text()).trim().split("\n").map(line => JSON.parse(line));
  expect(interruptedEvents.at(-1)).toMatchObject({ event: "error", status: 400 });
  expect(interruptedEvents.at(-1).error).toContain("The narrator service returned an error");
  expect(await snapshot(join(dir, "stories"))).toEqual(before);
  expect(JSON.parse(String(log.mock.calls[2][1]))).toMatchObject({ cause: "stream_missing_finish", status: 200, toolRound: 2 });

  fetchMock.mockImplementation(async () => prose());
  const resent = await submit(opened.revision, "resent");
  expect(resent.status).toBe(200);
  expect((await resent.json()).revision).toBe(opened.revision + 1);
});

it("does not repeat a duplicate lookup or allow repeated story changes", async () => {
  const invoke = vi.fn(() => ({ found: true }));
  let round = 0;
  const lookup = { id: "a", name: "find", arguments: JSON.stringify({ query: "dragon" }) };
  const reply = await askGM([], async () => ++round <= 2 ? { content: "", toolCalls: [lookup] } : "The dragon waits.", invoke);
  expect(reply.content).toBe("The dragon waits.");
  expect(invoke).toHaveBeenCalledTimes(1);

  const move = { id: "b", name: "move_character", arguments: JSON.stringify({ character: "char-aurion", place: "place-harbor" }) };
  invoke.mockClear();
  await expect(askGM([], async () => ({ content: "", toolCalls: [move] }), invoke)).rejects.toThrow("Repeated tool request");
  expect(invoke).toHaveBeenCalledTimes(1);
});

const call = () => collectProviderTurn("openrouter", secret, [{ role: "user", content: playerText }], target);
async function failureOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return { message: (error as Error).message, ...narratorDiagnostic(error) };
  }
  throw new Error("Expected the narrator request to fail");
}

it("times out when the provider never connects or sends headers without body data", async () => {
  vi.useFakeTimers();
  let signal: AbortSignal | undefined;
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    signal = init?.signal ?? undefined;
    return new Promise<Response>(() => {});
  });
  const first = failureOf(call());
  await vi.advanceTimersByTimeAsync(59_999);
  expect(signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await first).toMatchObject({ cause: "timeout_first_byte", status: null, message: expect.stringContaining("took too long") });
  expect(signal?.aborted).toBe(true);

  fetchMock.mockImplementation(async () => new Response(new ReadableStream()));
  const second = failureOf(call());
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await second).toMatchObject({ cause: "timeout_first_byte", status: 200 });
  expect(vi.getTimerCount()).toBe(0);
});

function controlled() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(body));
  return {
    send(text: string) { controller.enqueue(new TextEncoder().encode(text)); },
  };
}

it("allows an active stream to last longer than 90 seconds and times out after idle chunks", async () => {
  vi.useFakeTimers();
  let stream = controlled();
  const success = call();
  await vi.advanceTimersByTimeAsync(50_000);
  for (let i = 0; i < 4; i++) {
    stream.send(": heartbeat\n\n");
    await vi.advanceTimersByTimeAsync(45_000);
  }
  stream.send(event({ choices: [{ delta: { content: "Still here." }, finish_reason: "stop" }] }) + "data: [DONE]\n\n");
  await expect(success).resolves.toEqual({ content: "Still here.", toolCalls: [] });
  expect(vi.getTimerCount()).toBe(0);

  stream = controlled();
  const idle = failureOf(call());
  stream.send(event({ choices: [{ delta: { reasoning: "thinking" } }] }));
  await vi.advanceTimersByTimeAsync(59_999);
  stream.send(": heartbeat\n\n");
  await vi.advanceTimersByTimeAsync(59_999);
  let settled = false;
  void idle.then(() => { settled = true; });
  await vi.advanceTimersByTimeAsync(0);
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await idle).toMatchObject({ cause: "timeout_idle", status: 200 });
  expect(vi.getTimerCount()).toBe(0);
});

it("stops a continuously active stream at five minutes", async () => {
  vi.useFakeTimers();
  const stream = controlled();
  const result = failureOf(call());
  for (let i = 0; i < 6; i++) {
    stream.send(": heartbeat\n\n");
    await vi.advanceTimersByTimeAsync(i === 5 ? 49_000 : 50_000);
  }
  let settled = false;
  void result.then(() => { settled = true; });
  await vi.advanceTimersByTimeAsync(0);
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(await result).toMatchObject({ cause: "timeout_total" });
  expect(vi.getTimerCount()).toBe(0);
});

it("reports incomplete provider streams separately from timeouts", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(
    event({ choices: [{ delta: { content: "Cut off" }, finish_reason: "length" }] }),
  ));
  expect(await failureOf(call())).toMatchObject({
    cause: "unexpected_finish_reason", status: 200, finishReason: "length",
    message: expect.stringContaining("The narrator service returned an error"),
  });
});
