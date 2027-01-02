import { embedTexts, embeddingKey, textHash, EMBEDDING_MODEL, type EmbeddingRecord } from "./embeddings";
import type { StoryMessage } from "@/storage/types";

export async function loadEmbeddingCache(raw: string | null): Promise<EmbeddingRecord[]> {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { records?: EmbeddingRecord[] };
    return Array.isArray(parsed.records) ? parsed.records.filter((item) => item?.id && Array.isArray(item.vector)) : [];
  } catch {
    return [];
  }
}

export async function refreshEmbeddings(
  messages: readonly StoryMessage[],
  cached: EmbeddingRecord[],
  storedOpenRouter = "",
): Promise<{ records: EmbeddingRecord[]; vectors: Map<string, number[]>; queryVector?: number[]; query?: string }> {
  const key = embeddingKey(storedOpenRouter);
  const byId = new Map(cached.map((item) => [item.id, item]));
  const missing = messages.filter((message) => {
    const current = byId.get(message.id);
    return !current || current.hash !== textHash(message.content) || current.model !== EMBEDDING_MODEL;
  });
  if (key && missing.length) {
    try {
      const vectors = await embedTexts(missing.map((message) => message.content.slice(0, 2000)), key);
      missing.forEach((message, index) => {
        byId.set(message.id, {
          id: message.id,
          model: EMBEDDING_MODEL,
          hash: textHash(message.content),
          vector: vectors[index],
        });
      });
    } catch {
      // Keyword ranking still runs when embeddings fail.
    }
  }
  const records = Array.from(byId.values());
  return {
    records,
    vectors: new Map(records.map((item) => [item.id, item.vector])),
  };
}

export async function embedQuery(query: string, storedOpenRouter = ""): Promise<number[] | undefined> {
  const key = embeddingKey(storedOpenRouter);
  if (!key || !query.trim()) return undefined;
  try {
    const [vector] = await embedTexts([query.slice(0, 2000)], key);
    return vector;
  } catch {
    return undefined;
  }
}
