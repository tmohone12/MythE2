import type { StoryMessage } from "@/storage/types";
import type { JournalEntry } from "./journal";

const chapterBudget = 12_000;
const arcSize = 4;

function excerpt(message: StoryMessage, limit: number) {
  const text = message.content.replace(/\s+/g, " ").trim();
  return { id: message.id, role: message.role, text: text.length > limit ? text.slice(0, limit - 1) + "…" : text };
}

// Only completed turns from the active branch are eligible. Never split an action from its reply.
export function buildArchive(storyId: string, actor: string, journal: readonly JournalEntry[], history: readonly StoryMessage[]) {
  const chapters: StoryMessage[][] = [];
  let start = 0, turnStart = 0, size = 0, turn = 0;
  for (const [index, message] of history.entries()) {
    if (message.role !== "narrator") continue;
    const entry = journal[turn++];
    if (!entry || entry.replyId !== message.id || entry.actorId !== actor || entry.turn.campaignId !== `story:${storyId}`) {
      throw new Error("Narrative memory scope mismatch.");
    }
    const cost = history.slice(turnStart, index + 1).reduce((sum, m) => sum + m.content.length, 0);
    if (turnStart > start && (size + cost > chapterBudget || entry.events.some(e => e.kind === "move" && e.payload.entityId === actor))) {
      chapters.push(history.slice(start, turnStart));
      start = turnStart;
      size = 0;
    }
    size += cost;
    turnStart = index + 1;
  }
  const summaries = chapters.map((chapter, i) => {
    const samples = [...new Set([chapter[0], ...chapter.filter(m => /\b(?:promis\w*|oath|pledg\w*|debt|vow\w*)\b/i.test(m.content)).slice(-2), chapter.at(-1)!])];
    return `## Chapter ${i + 1}\n${samples.map(m => JSON.stringify(excerpt(m, 200))).join("\n")}`;
  });
  const arcs = [];
  for (let i = 0; i < chapters.length; i += arcSize) {
    const endings = chapters.slice(i, i + arcSize).map(c => excerpt(c.at(-1)!, 110));
    arcs.push({ number: arcs.length + 1, endings });
  }
  return {
    archived: history.slice(0, start), current: history.slice(start), arcs,
    chaptersMarkdown: summaries.join("\n\n") + "\n",
    arcsMarkdown: arcs.map(a => `## Arc ${a.number}\n${a.endings.map(e => JSON.stringify(e)).join("\n")}`).join("\n\n") + "\n",
  };
}
