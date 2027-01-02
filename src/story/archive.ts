import type { StoryMessage } from "@/storage/types";
import type { JournalEntry } from "./journal";
import { buildLayeredMemory, CHAPTER_TURN_LIMIT, type LayeredMemory } from "./summaries";

const chapterBudget = 12_000;
const arcSize = 4;

function excerpt(message: StoryMessage, limit: number) {
  const text = message.content.replace(/\s+/g, " ").trim();
  return { id: message.id, role: message.role, text: text.length > limit ? text.slice(0, limit - 1) + "…" : text };
}

function narratorTurns(chapter: StoryMessage[]): number {
  return chapter.filter((message) => message.role === "narrator").length;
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
    const closedTurns = narratorTurns(history.slice(start, turnStart));
    if (turnStart > start && (
      size + cost > chapterBudget
      || closedTurns >= CHAPTER_TURN_LIMIT
      || entry.events.some(e => e.kind === "move" && e.payload.entityId === actor)
    )) {
      chapters.push(history.slice(start, turnStart));
      start = turnStart;
      size = 0;
    }
    size += cost;
    turnStart = index + 1;
  }
  const layered: LayeredMemory = buildLayeredMemory(chapters);
  const summaries = layered.chapters.map((chapter) =>
    `## Chapter ${chapter.number}: ${chapter.title}\n${chapter.synopsis}\n${chapter.summary}`,
  );
  const arcs = [];
  for (let i = 0; i < chapters.length; i += arcSize) {
    const endings = chapters.slice(i, i + arcSize).map(c => excerpt(c.at(-1)!, 110));
    arcs.push({ number: arcs.length + 1, endings });
  }
  return {
    archived: history.slice(0, start), current: history.slice(start), arcs,
    chaptersMarkdown: summaries.join("\n\n") + (summaries.length ? "\n" : ""),
    arcsMarkdown: layered.arcsMarkdown || (arcs.map(a => `## Arc ${a.number}\n${a.endings.map(e => JSON.stringify(e)).join("\n")}`).join("\n\n") + "\n"),
    layered,
  };
}
