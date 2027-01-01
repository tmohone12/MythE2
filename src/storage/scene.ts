import type { JournalEntry } from "@/story/journal";
import type { StoryMessage, StoryRecord } from "./types";

export class SceneConflictError extends Error {
  readonly code = "SCENE_CONFLICT";

  constructor(message = "The story changed since it was last loaded.") {
    super(message);
    this.name = "SceneConflictError";
  }
}

export function isSceneConflict(error: unknown): error is SceneConflictError {
  if (error instanceof SceneConflictError) return true;
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "SCENE_CONFLICT"
  );
}

const FORBIDDEN_JOURNAL_KEYS = new Set(["snapshot", "engine", "record", "state", "world"]);

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function assertJournalEntry(value: unknown): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("The journal may only store actions and receipts.");
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_JOURNAL_KEYS.has(key)) {
      throw new Error("The journal may only store actions and receipts, not engine data.");
    }
  }
}

export function cloneJournal(value: unknown): JournalEntry[] {
  if (!Array.isArray(value)) throw new Error("The saved journal could not be read.");
  for (const entry of value) assertJournalEntry(entry);
  return cloneJson(value) as JournalEntry[];
}

export function emptyJournal(): JournalEntry[] {
  return [];
}

export function journalForScene(story: StoryRecord, existing?: StoryRecord | null): JournalEntry[] {
  if (story.journal !== undefined) return cloneJournal(story.journal);
  return cloneJournal(existing?.journal ?? []);
}

export function journalForLegacySave(story: StoryRecord, existing?: StoryRecord | null): JournalEntry[] {
  if (existing) return cloneJournal(existing.journal ?? []);
  return story.journal !== undefined ? cloneJournal(story.journal) : [];
}

export function storyWithJournal(story: StoryRecord, journal: JournalEntry[]): StoryRecord {
  return {
    id: story.id,
    character_id: story.character_id,
    character_slug: story.character_slug,
    character_name: story.character_name,
    place_id: story.place_id,
    updated_at: story.updated_at,
    journal,
  };
}

export function normalizeStory(story: StoryRecord, journal?: unknown): StoryRecord {
  return storyWithJournal(story, cloneJournal(journal ?? story.journal ?? []));
}

export function cloneMessages(messages: StoryMessage[]): StoryMessage[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role,
    content: message.content,
    action_mode: message.action_mode ?? null,
  }));
}

export function lastMessageId(messages: StoryMessage[]): string | null {
  return messages.length > 0 ? messages[messages.length - 1].id : null;
}

export function sameMessages(left: StoryMessage[], right: StoryMessage[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((message, index) => {
    const other = right[index];
    return (
      message.id === other.id &&
      message.role === other.role &&
      message.content === other.content &&
      (message.action_mode ?? null) === (other.action_mode ?? null)
    );
  });
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => deepEqual(item, right[index]));
  }
  if (typeof left === "object" && left !== null && typeof right === "object" && right !== null) {
    const leftKeys = Object.keys(left as Record<string, unknown>).sort();
    const rightKeys = Object.keys(right as Record<string, unknown>).sort();
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every(
      (key, index) =>
        key === rightKeys[index] &&
        deepEqual(
          (left as Record<string, unknown>)[key],
          (right as Record<string, unknown>)[key],
        ),
    );
  }
  return false;
}

export function sameStoryCore(left: StoryRecord, right: StoryRecord): boolean {
  return (
    left.id === right.id &&
    left.character_id === right.character_id &&
    left.character_slug === right.character_slug &&
    left.character_name === right.character_name &&
    left.place_id === right.place_id
  );
}

export function sameJournal(left: unknown, right: unknown): boolean {
  return deepEqual(left ?? [], right ?? []);
}

export type SceneWriteDecision = "write" | "duplicate";

export function decideSceneWrite(
  story: StoryRecord,
  journal: JournalEntry[],
  messages: StoryMessage[],
  expectedLastId: string | null,
  existing: StoryRecord | null,
  storedMessages: StoryMessage[],
): SceneWriteDecision {
  const currentLastId = lastMessageId(storedMessages);
  if (expectedLastId === currentLastId) return "write";
  if (
    existing &&
    sameMessages(messages, storedMessages) &&
    sameStoryCore(story, existing) &&
    sameJournal(journal, existing.journal ?? [])
  ) {
    return "duplicate";
  }
  throw new SceneConflictError();
}
