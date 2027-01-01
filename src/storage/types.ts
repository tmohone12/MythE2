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

export interface SceneView {
  story: Omit<StoryRecord, "journal">;
  revision: number;
  messages: StoryMessage[];
  latest?: import("@/story/journal").JournalEntry;
  changes?: ChangeChip[];
  storyLog?: StoryLogTurn[];
  playRecords?: PlayRecordView[];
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