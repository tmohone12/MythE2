import { standinPortrait, standinScene, type GeneratedImage } from "./standin";

export const IMAGE_PROVIDERS = ["auto", "standin", "openrouter", "xai"] as const;
export type ImageProviderId = (typeof IMAGE_PROVIDERS)[number];

export class ImageError extends Error {
  constructor(message = "The image could not be painted. Try again in a moment.") {
    super(message);
    this.name = "ImageError";
  }
}

export interface ImageTarget {
  provider: Exclude<ImageProviderId, "auto">;
  key: string;
  model: string;
  baseUrl: string;
}

const OPENROUTER_BASE = "https://openrouter.ai/api/v1";
const XAI_BASE = "https://api.x.ai/v1";
const DEFAULT_OPENROUTER_MODEL = "google/gemini-2.5-flash-image";
const DEFAULT_XAI_MODEL = "grok-imagine-image";

export function envImageProvider(): ImageProviderId {
  const value = process.env.IMAGE_PROVIDER?.trim() ?? "auto";
  return IMAGE_PROVIDERS.includes(value as ImageProviderId) ? (value as ImageProviderId) : "auto";
}

export function envImageModel(): string {
  return process.env.IMAGE_MODEL?.trim() ?? "";
}

export function envImageBaseUrl(): string {
  return process.env.IMAGE_BASE_URL?.trim() ?? "";
}

function openRouterKey(): string {
  return process.env.IMAGE_API_KEY?.trim() || process.env.NARRATOR_API_KEY?.trim() || "";
}

function xaiKey(): string {
  return process.env.XAI_API_KEY?.trim() ?? "";
}

export function resolveImageProvider(requested: ImageProviderId = envImageProvider()): Exclude<ImageProviderId, "auto"> {
  if (requested === "standin") return "standin";
  if (requested === "openrouter") return openRouterKey() ? "openrouter" : "standin";
  if (requested === "xai") return xaiKey() ? "xai" : "standin";
  if (openRouterKey()) return "openrouter";
  if (xaiKey()) return "xai";
  return "standin";
}

export function imageTarget(provider: Exclude<ImageProviderId, "auto"> = resolveImageProvider()): ImageTarget | null {
  if (provider === "standin") return null;
  if (provider === "openrouter") {
    const key = openRouterKey();
    if (!key) return null;
    return {
      provider,
      key,
      model: envImageModel() || DEFAULT_OPENROUTER_MODEL,
      baseUrl: envImageBaseUrl() || OPENROUTER_BASE,
    };
  }
  const key = xaiKey();
  if (!key) return null;
  return {
    provider: "xai",
    key,
    model: envImageModel() || DEFAULT_XAI_MODEL,
    baseUrl: envImageBaseUrl() || XAI_BASE,
  };
}

export function imageStatus() {
  const provider = resolveImageProvider();
  const target = imageTarget(provider);
  return {
    provider,
    requested: envImageProvider(),
    model: target?.model ?? "standin",
    openrouter: Boolean(openRouterKey()),
    xai: Boolean(xaiKey()),
    standin: provider === "standin",
  };
}

function decodeBase64Image(raw: string, mimeHint = "image/png"): { mime: string; bytes: Buffer } {
  const trimmed = raw.trim();
  const match = /^data:([^;]+);base64,(.+)$/i.exec(trimmed);
  if (match) {
    return { mime: match[1], bytes: Buffer.from(match[2], "base64") };
  }
  return { mime: mimeHint, bytes: Buffer.from(trimmed, "base64") };
}

async function fetchBytes(url: string): Promise<{ mime: string; bytes: Buffer }> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new ImageError("The painted image could not be downloaded.");
  const mime = response.headers.get("content-type")?.split(";")[0] || "image/png";
  return { mime, bytes: Buffer.from(await response.arrayBuffer()) };
}

async function postJson(url: string, key: string, body: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (error) {
    if (error instanceof ImageError) throw error;
    throw new ImageError("The image service could not be reached. Try again in a moment.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new ImageError("The image key was rejected. Check the key and try again.");
  }
  if (response.status === 429) {
    throw new ImageError("The image service is busy. Try again in a moment.");
  }
  if (!response.ok) throw new ImageError();
  return response.json();
}

function imageFromUnknown(payload: unknown): { mime: string; bytes: Buffer } | { url: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const data = Array.isArray(record.data) ? record.data[0] : null;
  if (data && typeof data === "object") {
    const item = data as Record<string, unknown>;
    if (typeof item.b64_json === "string" && item.b64_json) {
      const mime = typeof item.media_type === "string" ? item.media_type : "image/png";
      return decodeBase64Image(item.b64_json, mime);
    }
    if (typeof item.url === "string" && item.url) return { url: item.url };
  }
  const choices = Array.isArray(record.choices) ? record.choices[0] : null;
  if (choices && typeof choices === "object") {
    const message = (choices as { message?: { images?: unknown } }).message;
    const images = message?.images;
    if (Array.isArray(images) && images[0] && typeof images[0] === "object") {
      const image = images[0] as { image_url?: { url?: string }; url?: string };
      const url = image.image_url?.url || image.url;
      if (url) {
        if (url.startsWith("data:")) return decodeBase64Image(url);
        return { url };
      }
    }
  }
  return null;
}

async function materialize(found: { mime: string; bytes: Buffer } | { url: string }): Promise<{ mime: string; bytes: Buffer }> {
  if ("url" in found) return fetchBytes(found.url);
  if (found.bytes.length < 32) throw new ImageError("The image service returned an empty picture.");
  return found;
}

async function generateOpenRouter(target: ImageTarget, prompt: string): Promise<GeneratedImage> {
  const imagesUrl = `${target.baseUrl.replace(/\/+$/, "")}/images`;
  try {
    const payload = await postJson(imagesUrl, target.key, {
      model: target.model,
      prompt,
      aspect_ratio: "3:4",
    });
    const found = imageFromUnknown(payload);
    if (found) {
      const image = await materialize(found);
      return { ...image, provider: "openrouter", model: target.model };
    }
  } catch (error) {
    if (error instanceof ImageError && /key was rejected|busy|could not be reached/.test(error.message)) throw error;
  }

  const chatUrl = `${target.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const payload = await postJson(chatUrl, target.key, {
    model: target.model,
    messages: [{ role: "user", content: prompt }],
    modalities: ["image", "text"],
  });
  const found = imageFromUnknown(payload);
  if (!found) throw new ImageError("The image service did not return a picture.");
  const image = await materialize(found);
  return { ...image, provider: "openrouter", model: target.model };
}

async function generateXai(target: ImageTarget, prompt: string): Promise<GeneratedImage> {
  const url = `${target.baseUrl.replace(/\/+$/, "")}/images/generations`;
  const payload = await postJson(url, target.key, {
    model: target.model,
    prompt,
    n: 1,
    response_format: "b64_json",
  });
  const found = imageFromUnknown(payload);
  if (!found) throw new ImageError("The image service did not return a picture.");
  const image = await materialize(found);
  return { ...image, provider: "xai", model: target.model };
}

export async function generateImage(
  prompt: string,
  options: { kind?: "portrait" | "scene"; title?: string; generate?: (prompt: string) => Promise<GeneratedImage> } = {},
): Promise<GeneratedImage> {
  if (options.generate) return options.generate(prompt);
  const provider = resolveImageProvider();
  const target = imageTarget(provider);
  if (!target) {
    return options.kind === "scene" ? standinScene(options.title || "Scene") : standinPortrait(options.title || "Portrait");
  }
  if (target.provider === "openrouter") return generateOpenRouter(target, prompt);
  return generateXai(target, prompt);
}
