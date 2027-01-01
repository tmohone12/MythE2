import type { StoryMessage } from "@/storage/types";

export function undoLastTurn(messages: StoryMessage[]): StoryMessage[] {
  if (messages.length <= 1) return messages;
  const last = messages.at(-1);
  if (!last) return messages;
  const next = messages.slice(0, -1);
  if (last.role === "narrator" && next.at(-1)?.role === "player") {
    return next.slice(0, -1);
  }
  return next;
}

export function withoutLastNarrator(messages: StoryMessage[]): StoryMessage[] {
  if (messages.at(-1)?.role !== "narrator") return messages;
  return messages.slice(0, -1);
}
