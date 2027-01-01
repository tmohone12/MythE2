import type { TurnProposal, TurnResult } from "@/engine/types";
import type { ActionMode } from "@/story/actions";
import type { NarratorKeys, NarratorProviderId } from "@/story/provider-choice";
import type { World } from "@/world/types";

export interface StoryRecord {
  id: string;
  character_id: string;
  character_slug: string;
  character_name: string;
  place_id: string | null;
  updated_at: string;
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
  saved?: {
    openai: boolean;
    xai: boolean;
    anthropic: boolean;
    google: boolean;
  };
}

export interface AppStore {
  loadWorld(): Promise<World>;
  saveWorld(world: World): Promise<void>;
  resetSample(): Promise<World>;
  commitTurn(proposal: TurnProposal): Promise<TurnResult>;
  listStories(): Promise<StoryRecord[]>;
  getStory(id: string): Promise<StoryRecord | null>;
  listMessages(storyId: string): Promise<StoryMessage[]>;
  saveStory(story: StoryRecord): Promise<void>;
  saveMessages(storyId: string, messages: StoryMessage[]): Promise<void>;
  loadNarrator(): Promise<NarratorSave>;
  saveNarrator(settings: NarratorSave): Promise<void>;
}

export const EMPTY_KEYS: NarratorKeys = {
  openai: "",
  xai: "",
  anthropic: "",
  google: "",
};
