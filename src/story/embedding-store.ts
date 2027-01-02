import { decodeVector, embedTexts, embeddingKey, encodeVector, textHash, EMBEDDING_MODEL, type EmbeddingRecord, type NarratorEmbeddingConfig } from "./embeddings";
import type { StoryMessage } from "@/storage/types";

export const MAX_EMBEDDING_RECORDS = 1500;

interface StoredEmbedding {
  id: string;
  model: string;
  hash: string;
  vector: string | number[];
}

function asRecord(raw: unknown): EmbeddingRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as StoredEmbedding;
  if (!item.id || !item.hash) return null;
  const vector = decodeVector(item.vector);
  if (!vector.length) return null;
  return { id: item.id, model: item.model || EMBEDDING_MODEL, hash: item.hash, vector };
}

export async function loadEmbeddingCache(raw: string | null): Promise<EmbeddingRecord[]> {
  if (!raw) return [];
  const records: EmbeddingRecord[] = [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("{") && trimmed.includes("\"records\"")) {
    try {
      const parsed = JSON.parse(trimmed) as { records?: unknown[] };
      for (const item of parsed.records ?? []) {
        const record = asRecord(item);
        if (record) records.push(record);
      }
      return records;
    } catch {
      return [];
    }
  }
  const byId = new Map<string, EmbeddingRecord>();
  for (const line of trimmed.split("\n")) {
    if (!line.trim()) continue;
    try {
      const record = asRecord(JSON.parse(line));
      if (record) byId.set(record.id, record);
    } catch {
      // Skip a damaged line and keep the rest of the append-only cache.
    }
  }
  return Array.from(byId.values());
}

export function serializeEmbeddingCache(records: EmbeddingRecord[]): string {
  return records.map((item) => JSON.stringify({
    id: item.id,
    model: item.model,
    hash: item.hash,
    vector: encodeVector(item.vector),
  })).join("\n") + (records.length ? "\n" : "");
}

export function pruneEmbeddings(
  records: EmbeddingRecord[],
  liveIds: ReadonlySet<string>,
  cap = MAX_EMBEDDING_RECORDS,
): EmbeddingRecord[] {
  const kept = records.filter((item) => liveIds.has(item.id));
  return kept.length > cap ? kept.slice(kept.length - cap) : kept;
}

export async function refreshEmbeddings(
  messages: readonly StoryMessage[],
  cached: EmbeddingRecord[],
  storedOpenRouter = "",
  narrator?: NarratorEmbeddingConfig,
): Promise<{ records: EmbeddingRecord[]; vectors: Map<string, number[]>; appended: EmbeddingRecord[] }> {
  const key = embeddingKey(storedOpenRouter, narrator);
  const liveIds = new Set(messages.map((message) => message.id));
  const byId = new Map(pruneEmbeddings(cached, liveIds).map((item) => [item.id, item]));
  const missing = messages.filter((message) => {
    const current = byId.get(message.id);
    return !current || current.hash !== textHash(message.content) || current.model !== EMBEDDING_MODEL;
  });
  const appended: EmbeddingRecord[] = [];
  if (key && missing.length) {
    try {
      const vectors = await embedTexts(missing.map((message) => message.content.slice(0, 2000)), key);
      missing.forEach((message, index) => {
        const record = {
          id: message.id,
          model: EMBEDDING_MODEL,
          hash: textHash(message.content),
          vector: vectors[index],
        };
        byId.set(message.id, record);
        appended.push(record);
      });
    } catch {
      // Keyword ranking still runs when embeddings fail.
    }
  }
  const records = pruneEmbeddings(Array.from(byId.values()), liveIds);
  return {
    records,
    vectors: new Map(records.map((item) => [item.id, item.vector])),
    appended,
  };
}

export async function embedQuery(query: string, storedOpenRouter = "", narrator?: NarratorEmbeddingConfig): Promise<number[] | undefined> {
  const key = embeddingKey(storedOpenRouter, narrator);
  if (!key || !query.trim()) return undefined;
  try {
    const [vector] = await embedTexts([query.slice(0, 2000)], key);
    return vector;
  } catch {
    return undefined;
  }
}
