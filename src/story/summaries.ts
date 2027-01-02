import type { StoryMessage } from "@/storage/types";
import { completeSentences } from "./text";

export const CHAPTER_TURN_LIMIT = 8;
export const ARC_CHAPTER_LIMIT = 4;
export const MAX_CHAPTER_SUMMARY_CHARS = 700;
export const MAX_ARC_SUMMARY_CHARS = 800;

export interface ChapterSummary {
  number: number;
  title: string;
  synopsis: string;
  summary: string;
  startId: string;
  endId: string;
  messageIds: string[];
}

export interface ArcSummary {
  number: number;
  summary: string;
  chapterNumbers: number[];
}

export interface LayeredMemory {
  chapters: ChapterSummary[];
  arcs: ArcSummary[];
  arcSummary: string;
  chaptersMarkdown: string;
  arcsMarkdown: string;
}

function speaker(message: StoryMessage): string {
  return message.role === "player" ? "Player" : "Narrator";
}

function excerpt(text: string, limit: number): string {
  return completeSentences(text.replace(/\s+/g, " ").trim(), limit);
}

/** Code-triggered extractive summary. No extra model call. */
export function summarizeChapter(messages: StoryMessage[], number: number): ChapterSummary {
  const first = messages[0];
  const last = messages.at(-1) ?? first;
  const notable = messages.filter((message) =>
    /\b(?:promis\w*|oath|pledg\w*|debt|vow\w*|quest|thread|agree\w*)\b/i.test(message.content),
  );
  const picks = [...new Set([first, ...notable.slice(-2), last].filter(Boolean))];
  const titleSource = messages.find((message) => message.role === "narrator") ?? first;
  const title = excerpt(titleSource?.content ?? `Chapter ${number}`, 60) || `Chapter ${number}`;
  const synopsis = excerpt(last?.content ?? title, 160);
  const lines = picks.map((message) => `- ${speaker(message)}: ${excerpt(message.content, 180)}`);
  const summary = lines.join("\n").slice(0, MAX_CHAPTER_SUMMARY_CHARS);
  return {
    number,
    title,
    synopsis,
    summary,
    startId: first?.id ?? "",
    endId: last?.id ?? "",
    messageIds: messages.map((message) => message.id),
  };
}

export function summarizeArc(chapters: ChapterSummary[], number: number): ArcSummary {
  const lines = chapters.map((chapter) => `- Chapter ${chapter.number}: ${chapter.synopsis}`);
  return {
    number,
    summary: lines.join("\n").slice(0, MAX_ARC_SUMMARY_CHARS),
    chapterNumbers: chapters.map((chapter) => chapter.number),
  };
}

export function buildLayeredMemory(closedChapters: StoryMessage[][]): LayeredMemory {
  const chapters = closedChapters.map((chapter, index) => summarizeChapter(chapter, index + 1));
  const arcs: ArcSummary[] = [];
  for (let index = 0; index < chapters.length; index += ARC_CHAPTER_LIMIT) {
    arcs.push(summarizeArc(chapters.slice(index, index + ARC_CHAPTER_LIMIT), arcs.length + 1));
  }
  const recentChapters = chapters.slice(-3);
  const olderArc = arcs.length > 1 ? arcs.slice(0, -1).map((arc) => arc.summary).join("\n") : arcs[0]?.summary ?? "";
  const arcSummary = excerpt(
    [olderArc, chapters.length > 3 ? `Latest chapters: ${recentChapters.map((chapter) => chapter.synopsis).join(" ")}` : ""]
      .filter(Boolean)
      .join("\n"),
    MAX_ARC_SUMMARY_CHARS,
  );
  return {
    chapters,
    arcs,
    arcSummary,
    chaptersMarkdown: chapters.map((chapter) =>
      `## Chapter ${chapter.number}: ${chapter.title}\n${chapter.synopsis}\n${chapter.summary}`,
    ).join("\n\n") + (chapters.length ? "\n" : ""),
    arcsMarkdown: `${arcSummary ? `## Arc summary\n${arcSummary}\n\n` : ""}${arcs.map((arc) =>
      `## Arc ${arc.number}\n${arc.summary}`,
    ).join("\n\n")}${arcs.length ? "\n" : ""}`,
  };
}

export function formatStorySoFar(memory: LayeredMemory): string {
  const parts: string[] = [];
  if (memory.arcSummary) parts.push(`Arc summary:\n${memory.arcSummary}`);
  for (const chapter of memory.chapters.slice(-3)) {
    parts.push(`Chapter ${chapter.number}: ${chapter.synopsis}\n${chapter.summary}`);
  }
  return parts.join("\n\n");
}
