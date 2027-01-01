import { afterEach, describe, expect, it, vi } from "vitest";
import { chosenProvider, envKeys, liveTarget, mergeKeys, resolveProvider, streamProviderReply } from "./providers";
import { emptyKeys } from "./provider-choice";

const empty = emptyKeys();

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("narrator provider choice", () => {
  it("uses the stand-in when no key is configured", () => {
    expect(resolveProvider("auto", empty)).toBe("standin");
  });

  it("prefers a stored key over an empty environment key", () => {
    const keys = mergeKeys(
      { ...empty, openai: "stored-openai" },
      { ...empty, xai: "env-xai" },
    );
    expect(keys.openai).toBe("stored-openai");
    expect(keys.xai).toBe("env-xai");
    expect(resolveProvider("auto", keys)).toBe("openai");
    expect(resolveProvider("xai", keys)).toBe("xai");
  });

  it("selects the OpenAI-compatible provider when that key is present", () => {
    expect(resolveProvider("auto", { ...empty, compatible: "compat-key" })).toBe("compatible");
    expect(resolveProvider("compatible", { ...empty, compatible: "compat-key" })).toBe("compatible");
  });

  it("treats a compatible OpenRouter server as OpenRouter and reuses NARRATOR_API_KEY", () => {
    vi.stubEnv("NARRATOR_PROVIDER", "compatible");
    vi.stubEnv("NARRATOR_BASE_URL", "https://openrouter.ai/api/v1");
    vi.stubEnv("NARRATOR_API_KEY", "or-live-key");
    vi.stubEnv("NARRATOR_MODEL", "z-ai/glm-5.3-flash");
    expect(chosenProvider("auto")).toBe("openrouter");
    expect(envKeys().openrouter).toBe("or-live-key");
    expect(envKeys().compatible).toBe("");
    const target = liveTarget("openrouter", mergeKeys(empty));
    expect(target).toMatchObject({
      provider: "openrouter",
      key: "or-live-key",
      model: "z-ai/glm-5.3-flash",
      baseUrl: "https://openrouter.ai/api/v1",
    });
  });

  it("uses NanoGPT's documented OpenAI-compatible base URL", () => {
    vi.stubEnv("NANOGPT_API_KEY", "nano-key");
    vi.stubEnv("NARRATOR_MODEL", "openai/gpt-4o-mini");
    const target = liveTarget("nanogpt", mergeKeys({ ...empty, nanogpt: "nano-key" }));
    expect(target.baseUrl).toBe("https://api.nano-gpt.com/api/v1");
    expect(target.model).toBe("openai/gpt-4o-mini");
  });

  it("lets a saved model override the server model without a restart", () => {
    vi.stubEnv("NARRATOR_MODEL", "z-ai/glm-5.3-flash");
    const target = liveTarget("openrouter", { ...empty, openrouter: "or-key" }, { model: "z-ai/glm-4.7" });
    expect(target.model).toBe("z-ai/glm-4.7");
  });
});

it("rejects partial narration when the provider disconnects mid-turn", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(
    'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n',
  ));
  try {
    const reply = streamProviderReply("openai", "test", []);
    expect((await reply.next()).value).toBe("partial");
    await expect(reply.next()).rejects.toThrow();
  } finally { fetcher.mockRestore(); }
});

it("streams OpenAI-compatible chunks and stops at DONE", async () => {
  const body = [
    'data: {"choices":[{"delta":{"content":"The hall "}}]}',
    'data: {"choices":[{"delta":{"content":"is quiet."},"finish_reason":null}]}',
    'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
    "data: [DONE]",
    "",
  ].join("\n");
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body));
  try {
    let full = "";
    for await (const chunk of streamProviderReply("compatible", "test", [], {
      model: "glm-4.7",
      baseUrl: "https://example.test/v1",
    })) full += chunk;
    expect(full).toBe("The hall is quiet.");
    expect(fetcher).toHaveBeenCalledWith(
      "https://example.test/v1/chat/completions",
      expect.objectContaining({ method: "POST" }),
    );
  } finally { fetcher.mockRestore(); }
});

it("streams OpenRouter through the OpenRouter base URL", async () => {
  const body = [
    'data: {"choices":[{"delta":{"content":"Open."},"finish_reason":"stop"}]}',
    "data: [DONE]",
    "",
  ].join("\n");
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body));
  try {
    let full = "";
    for await (const chunk of streamProviderReply("openrouter", "or-key", [], { model: "z-ai/glm-4.7" })) full += chunk;
    expect(full).toBe("Open.");
    expect(fetcher).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/chat/completions",
      expect.objectContaining({ method: "POST" }),
    );
  } finally { fetcher.mockRestore(); }
});
