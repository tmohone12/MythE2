import { createHash } from "node:crypto";
import { isOpenRouterUrl, OPENROUTER_BASE_URL } from "./provider-choice";

export const EMBEDDING_MODEL = "openai/text-embedding-3-small";
export const EMBEDDING_DIMS = 256;

export interface EmbeddingRecord {
  id: string;
  model: string;
  hash: string;
  vector: number[];
}

export interface NarratorEmbeddingConfig {
  provider?: string;
  baseUrl?: string;
  keys?: {
    openrouter?: string;
    compatible?: string;
  };
}

export function embeddingKey(storedOpenRouter = "", narrator?: NarratorEmbeddingConfig): string {
  const envOpenRouter = process.env.OPENROUTER_API_KEY?.trim() ?? "";
  if (envOpenRouter) return envOpenRouter;
  const stored = storedOpenRouter.trim();
  if (stored) return stored;
  const provider = (narrator?.provider || process.env.NARRATOR_PROVIDER || "").trim();
  const baseUrl = (narrator?.baseUrl || process.env.NARRATOR_BASE_URL || "").trim();
  const narratorKey = process.env.NARRATOR_API_KEY?.trim() ?? "";
  const compatible = narrator?.keys?.compatible?.trim() ?? "";
  const openrouter = narrator?.keys?.openrouter?.trim() ?? "";
  if (openrouter) return openrouter;
  const usesOpenRouter = provider === "openrouter" || isOpenRouterUrl(baseUrl);
  if (usesOpenRouter) return compatible || narratorKey;
  return "";
}

export function textHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export function cosine(left: number[], right: number[]): number {
  const size = Math.min(left.length, right.length);
  if (!size) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < size; index += 1) {
    dot += left[index] * right[index];
    leftNorm += left[index] * left[index];
    rightNorm += right[index] * right[index];
  }
  if (!leftNorm || !rightNorm) return 0;
  return dot / Math.sqrt(leftNorm * rightNorm);
}

/** Deterministic stand-in used only in tests. Live play uses OpenRouter when a key is set. */
export function hashEmbedding(text: string, dimensions = EMBEDDING_DIMS): number[] {
  const tokens = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const vector = new Array<number>(dimensions).fill(0);
  for (const token of tokens) {
    const digest = createHash("sha256").update(token).digest();
    const index = digest.readUInt32BE(0) % dimensions;
    vector[index] += digest[4] & 1 ? 1 : -1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
}

export function encodeVector(vector: number[]): string {
  const packed = new Float32Array(vector.length);
  for (let index = 0; index < vector.length; index += 1) packed[index] = vector[index];
  return Buffer.from(packed.buffer).toString("base64");
}

export function decodeVector(value: unknown): number[] {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "number");
  if (typeof value !== "string" || !value) return [];
  try {
    const buffer = Buffer.from(value, "base64");
    if (buffer.byteLength < 4 || buffer.byteLength % 4 !== 0) return [];
    return Array.from(new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4));
  } catch {
    return [];
  }
}

export async function embedTexts(texts: string[], key: string): Promise<number[][]> {
  if (!texts.length) return [];
  if (!key) throw new Error("No embedding key.");
  const response = await fetch(`${OPENROUTER_BASE_URL}/embeddings`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      dimensions: EMBEDDING_DIMS,
      input: texts.length === 1 ? texts[0] : texts,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("Embedding request failed.");
  const payload = await response.json() as { data?: { embedding?: number[] }[] };
  const vectors = payload.data?.map((row) => row.embedding ?? []) ?? [];
  if (vectors.length !== texts.length || vectors.some((vector) => !vector.length)) {
    throw new Error("Embedding response was incomplete.");
  }
  return vectors.map((vector) => vector.slice(0, EMBEDDING_DIMS));
}
