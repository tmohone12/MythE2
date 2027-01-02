import type { ActionMode } from "@/story/actions";
import type { NarratorKeys, NarratorProviderId } from "@/story/provider-choice";

export interface StoryRecord {
  id: string;
  character_id: string;
  character_slug: string;
  character_name: string;
  place_id: string | null;
  updated_at: string;
  journal?: import("@/story/journal").JournalEntry[];
}

export interface StoryMessage {
  id: string;
  role: "player" | "narrator";
  content: string;
  action_mode: ActionMode | null;
}

export interface NarratorSave {
  provider: NarratorProviderId;
  keys: NarratorKeys;
  model?: string;
  baseUrl?: string;
  clear?: Partial<Record<keyof NarratorKeys, boolean>>;
  saved?: {
    openai: boolean;
    xai: boolean;
    openrouter: boolean;
    nanogpt: boolean;
    compatible: boolean;
    anthropic: boolean;
    google: boolean;
  };
}

export interface ChangeChip {
  label: string;
  recordId: string | null;
  slug: string | null;
  href: string | null;
}

export interface StoryLogTurn {
  turnId: string;
  replyId: string;
  at: string;
  changes: ChangeChip[];
}

export interface PlayRecordView {
  id: string;
  slug: string;
  name: string;
  typeId: string;
  storyId: string;
  createdByNarrator: true;
  values: Record<string, string | number | string[] | null>;
}

export interface JournalThreadView {
  id: string;
  title: string;
  kind: string;
  status: string;
  summary: string;
}

export interface JournalPromiseView {
  id: string;
  from: string;
  to: string;
  what: string;
  due: string;
  status: string;
  overdue: boolean;
}

export interface JournalChapterView {
  number: number;
  title: string;
  synopsis: string;
  summary: string;
}

export interface JournalFactionView {
  id: string;
  name: string;
  attitude: number;
  standing: string;
  meter: number;
}

export interface JournalNewsView {
  id: string;
  day: number;
  text: string;
}

export interface JournalProjectView {
  id: string;
  faction: string;
  title: string;
  progress: number;
}

export interface JournalWorldView {
  factions: JournalFactionView[];
  news: JournalNewsView[];
  projects: JournalProjectView[];
}

export interface SceneView {
  story: Omit<StoryRecord, "journal">;
  revision: number;
  messages: StoryMessage[];
  latest?: import("@/story/journal").JournalEntry;
  changes?: ChangeChip[];
  storyLog?: StoryLogTurn[];
  playRecords?: PlayRecordView[];
  journalView?: {
    threads: JournalThreadView[];
    promises: JournalPromiseView[];
    chapters: JournalChapterView[];
    arcSummary: string;
    world?: JournalWorldView;
  };
  sheet?: {
    name: string;
    health: string;
    injuries: string[];
    effects: string[];
    skills: string;
    marks: number;
    carrying: string;
    items: { name: string; quantity: number; equipped: boolean; description: string }[];
  };
  checks?: import("@/engine/types").CheckRecord[];
}

export const EMPTY_KEYS: NarratorKeys = {
  openai: "",
  xai: "",
  openrouter: "",
  nanogpt: "",
  compatible: "",
  anthropic: "",
  google: "",
};