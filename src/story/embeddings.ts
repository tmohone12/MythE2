import { createHash } from "node:crypto";
import { OPENROUTER_BASE_URL } from "./provider-choice";

export const EMBEDDING_MODEL = "openai/text-embedding-3-small";
export const EMBEDDING_DIMS = 256;

export interface EmbeddingRecord {
  id: string;
  model: string;
  hash: string;
  vector: number[];
}

export function embeddingKey(storedOpenRouter = ""): string {
  return process.env.OPENROUTER_API_KEY?.trim() || storedOpenRouter.trim();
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

export async function embedTexts(texts: string[], key: string): Promise<number[][]> {
  if (!texts.length) return [];
  if (!key) throw new Error("No embedding key.");
  const response = await fetch(`${OPENROUTER_BASE_URL}/embeddings`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ model: EMBEDDING_MODEL, input: texts.length === 1 ? texts[0] : texts }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("Embedding request failed.");
  const payload = await response.json() as { data?: { embedding?: number[] }[] };
  const vectors = payload.data?.map((row) => row.embedding ?? []) ?? [];
  if (vectors.length !== texts.length || vectors.some((vector) => !vector.length)) {
    throw new Error("Embedding response was incomplete.");
  }
  return vectors;
}
