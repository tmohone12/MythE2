import { afterEach, describe, expect, it, vi } from "vitest";
import { generateImage, resolveImageProvider } from "./providers";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("image provider adapter", () => {
  it("uses the stand-in when no image key is set", async () => {
    vi.stubEnv("IMAGE_PROVIDER", "auto");
    vi.stubEnv("IMAGE_API_KEY", "");
    vi.stubEnv("NARRATOR_API_KEY", "");
    vi.stubEnv("XAI_API_KEY", "");
    expect(resolveImageProvider()).toBe("standin");
    const image = await generateImage("Painted classic portrait", { title: "Aurion" });
    expect(image.provider).toBe("standin");
    expect(image.mime).toBe("image/svg+xml");
    expect(image.bytes.toString("utf8")).toContain("Aurion");
  });

  it("calls a mocked OpenRouter image endpoint and reuses the narrator key", async () => {
    vi.stubEnv("IMAGE_PROVIDER", "openrouter");
    vi.stubEnv("NARRATOR_API_KEY", "or-test-key");
    vi.stubEnv("IMAGE_MODEL", "google/gemini-2.5-flash-image");
    const png = Buffer.alloc(64, 9).toString("base64");
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      expect(String(url)).toMatch(/\/images|\/chat\/completions/);
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe("Bearer or-test-key");
      return new Response(JSON.stringify({ data: [{ b64_json: png, media_type: "image/png" }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const image = await generateImage("Painted classic. Aurion.");
    expect(image.provider).toBe("openrouter");
    expect(image.mime).toBe("image/png");
    expect(image.bytes.length).toBeGreaterThan(8);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("calls a mocked xAI image endpoint", async () => {
    vi.stubEnv("IMAGE_PROVIDER", "xai");
    vi.stubEnv("XAI_API_KEY", "xai-test-key");
    vi.stubEnv("IMAGE_MODEL", "grok-imagine-image");
    const png = Buffer.alloc(64, 7).toString("base64");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        expect(String(url)).toContain("/images/generations");
        return new Response(JSON.stringify({ data: [{ b64_json: png }] }), { status: 200 });
      }),
    );
    const image = await generateImage("Painted classic. Aurion.");
    expect(image.provider).toBe("xai");
    expect(image.bytes.length).toBe(64);
  });

  it("surfaces a provider failure instead of writing a broken image", async () => {
    vi.stubEnv("IMAGE_PROVIDER", "xai");
    vi.stubEnv("XAI_API_KEY", "xai-test-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    await expect(generateImage("Painted classic.")).rejects.toThrow(/could not be painted|image/i);
  });
});
