import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as listModels } from "@/app/api/narrator/models/route";
import { GET as narratorStatus } from "@/app/api/narrator-status/route";
import { POST as store } from "@/app/api/store/route";
import { EMPTY_KEYS } from "@/storage/types";
import { clearModelCache, listNarratorModels, normalizeModels } from "./narrator-models";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mythe2-models-"));
  vi.stubEnv("MYTHE2_DATA_DIR", dir);
  for (const key of ["GOOGLE", "GEMINI", "OPENAI", "XAI", "ANTHROPIC", "OPENROUTER", "NANOGPT"]) vi.stubEnv(`${key}_API_KEY`, "");
  vi.stubEnv("NARRATOR_API_KEY", "");
  vi.stubEnv("NARRATOR_BASE_URL", "");
  vi.stubEnv("NARRATOR_MODEL", "");
  vi.stubEnv("NARRATOR_PROVIDER", "");
  clearModelCache();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  clearModelCache();
  await rm(dir, { recursive: true, force: true });
});

const request = (body: object) => new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });

it("normalizes OpenRouter prices to dollars per million tokens", () => {
  const models = normalizeModels({
    data: [{
      id: "z-ai/glm-5.3-flash",
      name: "GLM 5.3 Flash",
      context_length: 128000,
      pricing: { prompt: "0.0000003", completion: "0.0000012" },
    }],
  }, "openrouter");
  expect(models).toEqual([{
    id: "z-ai/glm-5.3-flash",
    name: "GLM 5.3 Flash",
    contextLength: 128000,
    promptPrice: 0.3,
    completionPrice: 1.2,
  }]);
});

it("keeps NanoGPT detailed prices as already per million tokens", () => {
  const models = normalizeModels({
    data: [{
      id: "openai/gpt-4o-mini",
      name: "GPT-4o mini",
      context_length: 128000,
      pricing: { prompt: 0.15, completion: 0.6, unit: "per_million_tokens" },
    }],
  }, "nanogpt");
  expect(models[0]).toMatchObject({ promptPrice: 0.15, completionPrice: 0.6, contextLength: 128000 });
});

it("lists OpenRouter models with the stored key and caches the result", async () => {
  vi.stubEnv("NARRATOR_PROVIDER", "compatible");
  vi.stubEnv("NARRATOR_BASE_URL", "https://openrouter.ai/api/v1");
  vi.stubEnv("NARRATOR_API_KEY", "or-live-key");
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe("https://openrouter.ai/api/v1/models");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer or-live-key");
    return new Response(JSON.stringify({
      data: [{ id: "z-ai/glm-5.3-flash", name: "GLM 5.3 Flash", context_length: 128000, pricing: { prompt: "0.0000003", completion: "0.0000012" } }],
    }));
  });
  const saved = { provider: "auto" as const, keys: { ...EMPTY_KEYS } };
  const first = await listNarratorModels(saved, "openrouter", fetcher as unknown as typeof fetch);
  const second = await listNarratorModels(saved, "openrouter", fetcher as unknown as typeof fetch);
  expect(first.provider).toBe("openrouter");
  expect(first.models[0]?.id).toBe("z-ai/glm-5.3-flash");
  expect(second.models).toEqual(first.models);
  expect(fetcher).toHaveBeenCalledOnce();
});

it("asks NanoGPT for the detailed model list", async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    expect(String(input)).toBe("https://api.nano-gpt.com/api/v1/models?detailed=true");
    return new Response(JSON.stringify({ data: [{ id: "openai/gpt-4o-mini", name: "GPT-4o mini" }] }));
  });
  const listed = await listNarratorModels(
    { provider: "nanogpt", keys: { ...EMPTY_KEYS, nanogpt: "nano-key" } },
    "nanogpt",
    fetcher as unknown as typeof fetch,
  );
  expect(listed.models[0]?.id).toBe("openai/gpt-4o-mini");
});

it("reports a missing key and an unreachable provider", async () => {
  await expect(listNarratorModels({ provider: "openrouter", keys: { ...EMPTY_KEYS } }, "openrouter")).rejects.toThrow(/key is missing/);
  const fetcher = vi.fn(async () => {
    throw new Error("offline");
  });
  await expect(listNarratorModels(
    { provider: "openrouter", keys: { ...EMPTY_KEYS, openrouter: "or-key" } },
    "openrouter",
    fetcher as unknown as typeof fetch,
  )).rejects.toThrow(/could not be reached/);
});

it("shows OpenRouter as the active provider for a live compatible OpenRouter server", async () => {
  vi.stubEnv("NARRATOR_PROVIDER", "compatible");
  vi.stubEnv("NARRATOR_BASE_URL", "https://openrouter.ai/api/v1");
  vi.stubEnv("NARRATOR_API_KEY", "or-live-key");
  vi.stubEnv("NARRATOR_MODEL", "z-ai/glm-5.3-flash");
  const status = await (await narratorStatus()).json() as { provider: string; openrouter: boolean; model: string; compatible: boolean };
  expect(status.provider).toBe("openrouter");
  expect(status.openrouter).toBe(true);
  expect(status.compatible).toBe(false);
  expect(status.model).toBe("z-ai/glm-5.3-flash");
  expect(JSON.stringify(status)).not.toContain("or-live-key");
});

it("never returns narrator keys to the browser and keeps a blank key field", async () => {
  expect((await store(request({
    op: "saveNarrator",
    settings: { provider: "openrouter", model: "z-ai/glm-4.7", keys: { ...EMPTY_KEYS, openrouter: "secret-or-key" } },
  }))).status).toBe(200);
  const loaded = await (await store(request({ op: "loadNarrator" }))).json() as { narrator: { keys: { openrouter: string }; saved: { openrouter: boolean }; model: string } };
  expect(loaded.narrator.keys.openrouter).toBe("");
  expect(loaded.narrator.saved.openrouter).toBe(true);
  expect(loaded.narrator.model).toBe("z-ai/glm-4.7");
  expect(JSON.stringify(loaded)).not.toContain("secret-or-key");

  expect((await store(request({
    op: "saveNarrator",
    settings: { provider: "openrouter", model: "z-ai/glm-5.3-flash", keys: { ...EMPTY_KEYS } },
  }))).status).toBe(200);
  const kept = await (await store(request({ op: "loadNarrator" }))).json() as { narrator: { saved: { openrouter: boolean }; model: string } };
  expect(kept.narrator.saved.openrouter).toBe(true);
  expect(kept.narrator.model).toBe("z-ai/glm-5.3-flash");
});

it("serves the models route from a mocked provider and hides the key", async () => {
  vi.stubEnv("NARRATOR_PROVIDER", "compatible");
  vi.stubEnv("NARRATOR_BASE_URL", "https://openrouter.ai/api/v1");
  vi.stubEnv("NARRATOR_API_KEY", "or-live-key");
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
    data: [{ id: "z-ai/glm-5.3-flash", name: "GLM 5.3 Flash", pricing: { prompt: "0.0000003", completion: "0.0000012" } }],
  })));
  const response = await listModels(new Request("http://localhost/api/narrator/models?provider=openrouter"));
  const payload = await response.json() as { provider: string; models: { id: string }[] };
  expect(response.status).toBe(200);
  expect(payload.provider).toBe("openrouter");
  expect(payload.models[0]?.id).toBe("z-ai/glm-5.3-flash");
  expect(JSON.stringify(payload)).not.toContain("or-live-key");
});

it("returns a clear error from the models route when the key is missing", async () => {
  const response = await listModels(new Request("http://localhost/api/narrator/models?provider=nanogpt"));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "The narrator key is missing. Add a key, then try again." });
});
