import type { EngineSnapshot } from "@/engine/types";
import type { StoryMessage } from "@/storage/types";
import type { JournalEntry } from "./journal";
import { completeSentences } from "./text";

export const MAX_NPC_MOMENTS = 4;
export const MAX_NPC_MEMORY_CHARS = 280;

export interface NpcMoment {
  characterId: string;
  turnId: string;
  text: string;
}

function mentions(text: string, name: string): boolean {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return (name.length >= 3 && text.toLowerCase().includes(name.toLowerCase()))
    || (first.length >= 3 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text));
}

function sentences(text: string): string[] {
  return text.replace(/\s+/g, " ").trim().split(/(?<=[.!?]"?)\s+/).filter(Boolean);
}

function interactionSentence(narration: string, playerText: string, npcName: string): string {
  const spoken = /"[^"]{3,}"/.test(narration) || /"[^"]{3,}"/.test(playerText);
  const directed = mentions(playerText, npcName) || /\b(you say|ask|tell|promise|give|take|walk with)\b/i.test(playerText);
  const lines = sentences(narration);
  const hit = lines.find((line) => mentions(line, npcName) && (spoken || /"[^"]+"/.test(line) || directed));
  if (hit) return completeSentences(hit, 140);
  if (directed && mentions(narration, npcName)) {
    const named = lines.find((line) => mentions(line, npcName));
    return named ? completeSentences(named, 140) : "";
  }
  return "";
}

/** Compact per-NPC memory of key moments with the player, derived from the journal. */
export function npcMemories(
  snapshot: EngineSnapshot,
  journal: readonly JournalEntry[],
  messages: readonly StoryMessage[],
  actorId: string,
): Map<string, string> {
  const byReply = new Map(messages.filter((message) => message.role === "narrator").map((message) => [message.id, message]));
  const playerBefore = new Map<string, string>();
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (message.role !== "narrator") continue;
    const previous = messages[index - 1];
    if (previous?.role === "player") playerBefore.set(message.id, previous.content);
  }
  const moments = new Map<string, NpcMoment[]>();
  for (const entry of journal) {
    const narration = byReply.get(entry.replyId)?.content ?? "";
    if (!narration.trim()) continue;
    const playerText = playerBefore.get(entry.replyId) ?? "";
    const involved = new Set<string>();
    for (const event of entry.events) {
      const payload = event.payload;
      for (const key of ["entityId", "fromId", "toId", "holderId", "characterId"]) {
        const id = payload[key];
        if (typeof id === "string") involved.add(id);
      }
    }
    for (const entity of snapshot.entities) {
      if (entity.id === actorId) continue;
      if (snapshot.types.find((type) => type.id === entity.typeId)?.designation !== "character") continue;
      const interacted = involved.has(entity.id) || mentions(playerText, entity.name);
      if (!interacted) continue;
      const line = interactionSentence(narration, playerText, entity.name);
      if (!line) continue;
      const list = moments.get(entity.id) ?? [];
      list.push({ characterId: entity.id, turnId: entry.turn.id, text: line });
      moments.set(entity.id, list.slice(-MAX_NPC_MOMENTS));
    }
  }
  const result = new Map<string, string>();
  for (const [id, list] of moments) {
    const text = list.map((item) => `- ${item.text}`).join("\n").slice(0, MAX_NPC_MEMORY_CHARS);
    if (text) result.set(id, text);
  }
  return result;
}

export function formatNpcMemory(memory: string | undefined): string {
  return memory ? `Remembered moments with you:\n${memory}` : "";
}
