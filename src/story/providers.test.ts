import { describe, expect, it, vi } from "vitest";
import { mergeKeys, resolveProvider, streamProviderReply } from "./providers";

const empty = { openai: "", xai: "", compatible: "", anthropic: "", google: "" };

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
