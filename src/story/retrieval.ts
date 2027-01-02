import type { StoryMessage } from "@/storage/types";
import { searchArchive } from "./archive-search";
import { cosine } from "./embeddings";
import { completeSentences } from "./text";

export const MAX_RETRIEVED = 6;
export const MAX_RETRIEVED_CHARS = 1600;

export interface MemoryItem {
  id: string;
  text: string;
  recency: number;
  importance: number;
  names: string[];
}

export interface RankedMemory {
  id: string;
  text: string;
  score: number;
}

function tokens(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []));
}

function overlap(query: Set<string>, text: string): number {
  const hay = tokens(text);
  let score = 0;
  for (const token of query) if (hay.has(token)) score += 1;
  return score;
}

export function itemsFromMessages(messages: readonly StoryMessage[]): MemoryItem[] {
  return messages.map((message, index) => ({
    id: message.id,
    text: completeSentences(message.content.replace(/\s+/g, " ").trim(), 240),
    recency: index,
    importance: /\b(?:promis\w*|oath|secret|vow|debt|agree)\b/i.test(message.content) ? 3 : 1,
    names: [],
  }));
}

export function rankMemories(
  items: MemoryItem[],
  query: string,
  relatedNames: readonly string[] = [],
  vectors?: ReadonlyMap<string, number[]>,
  queryVector?: number[],
): RankedMemory[] {
  const queryTokens = tokens(`${query} ${relatedNames.join(" ")}`);
  const ranked = items.map((item) => {
    const lexical = overlap(queryTokens, `${item.text} ${item.names.join(" ")}`);
    const semantic = vectors && queryVector && vectors.get(item.id)
      ? cosine(queryVector, vectors.get(item.id)!)
      : 0;
    const nameBoost = relatedNames.some((name) => name.length >= 3 && item.text.toLowerCase().includes(name.toLowerCase())) ? 2 : 0;
    const recency = items.length ? item.recency / items.length : 0;
    const score = lexical * 4 + semantic * 6 + nameBoost + item.importance + recency;
    return { id: item.id, text: item.text, score };
  });
  ranked.sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));
  const selected: RankedMemory[] = [];
  let used = 0;
  for (const item of ranked) {
    if (item.score <= 0) continue;
    if (selected.length >= MAX_RETRIEVED) break;
    if (used + item.text.length > MAX_RETRIEVED_CHARS) continue;
    selected.push(item);
    used += item.text.length;
  }
  return selected;
}

export function retrieveMemories(input: {
  archived: readonly StoryMessage[];
  query: string;
  relatedNames?: readonly string[];
  extra?: MemoryItem[];
  vectors?: ReadonlyMap<string, number[]>;
  queryVector?: number[];
}): { id: string; text: string }[] {
  const keyword = searchArchive(input.archived, input.query, input.relatedNames ?? []);
  const ranked = rankMemories(
    [...itemsFromMessages(input.archived), ...(input.extra ?? [])],
    input.query,
    input.relatedNames ?? [],
    input.vectors,
    input.queryVector,
  );
  const seen = new Set<string>();
  const merged: { id: string; text: string }[] = [];
  for (const hit of [...ranked, ...keyword]) {
    if (seen.has(hit.id) || !hit.text.trim()) continue;
    seen.add(hit.id);
    merged.push({ id: hit.id, text: hit.text });
    if (merged.length >= MAX_RETRIEVED) break;
  }
  return merged;
}
