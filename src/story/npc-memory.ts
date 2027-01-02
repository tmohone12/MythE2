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

/** Compact per-NPC memory of key moments with the player, derived from the journal. */
export function npcMemories(
  snapshot: EngineSnapshot,
  journal: readonly JournalEntry[],
  messages: readonly StoryMessage[],
  actorId: string,
): Map<string, string> {
  const byReply = new Map(messages.filter((message) => message.role === "narrator").map((message) => [message.id, message]));
  const moments = new Map<string, NpcMoment[]>();
  for (const entry of journal) {
    const narration = byReply.get(entry.replyId)?.content ?? "";
    if (!narration.trim()) continue;
    const present = new Set<string>();
    for (const event of entry.events) {
      const payload = event.payload;
      for (const key of ["entityId", "fromId", "toId", "holderId", "characterId"]) {
        const id = payload[key];
        if (typeof id === "string") present.add(id);
      }
    }
    for (const entity of snapshot.entities) {
      if (entity.id === actorId) continue;
      if (snapshot.types.find((type) => type.id === entity.typeId)?.designation !== "character") continue;
      if (!present.has(entity.id) && !mentions(narration, entity.name)) continue;
      const line = completeSentences(narration.replace(/\s+/g, " ").trim(), 140);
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
