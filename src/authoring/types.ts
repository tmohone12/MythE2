import type { KnowledgeRecord } from "@/engine/types";
import type { World } from "@/world/types";

export const STORY_SPEC_VERSION = 1 as const;
export const STORY_MANIFEST_PATH = "world/story.json";
export const FACTION_TYPE_ID = "type-faction";
export const NARRATOR_INSTRUCTIONS_PATH = "gm/instructions.md";
export const MAX_NARRATOR_INSTRUCTIONS = 32000;

/** Knowledge as stored on a campaign, without the campaign id assigned at start. */
export type StoryKnowledge = Omit<KnowledgeRecord, "campaignId">;

export interface StoryThreadStart {
  id: string;
  title: string;
  kind: "quest" | "mystery" | "goal" | "other";
  summary: string;
  characterIds?: string[];
  placeId?: string | null;
}

export interface StoryPromiseStart {
  id: string;
  fromId: string;
  toId: string;
  what: string;
  dueLabel?: string;
  dueDay?: number | null;
}

export interface StoryStart {
  playerCharacterId: string;
  locationId: string | null;
  timeLabel: string;
  participantIds: string[];
  knowledge: StoryKnowledge[];
  /** Optional opening threads. Older packages may omit this. */
  threads?: StoryThreadStart[];
  /** Optional opening promises. Older packages may omit this. */
  promises?: StoryPromiseStart[];
}

export interface StoryPrinciple {
  id: string;
  text: string;
}

export interface StorySituationalRule {
  id: string;
  when: string;
  instruction: string;
}

export interface StoryRules {
  principles: StoryPrinciple[];
  situational: StorySituationalRule[];
}

/**
 * Story parameters stored in world/story.json.
 * `world` on the package is the engine World type, not a copy of these fields.
 */
export interface StoryArtDirection {
  preset: "painted-classic" | "ink-and-gold" | "illuminated-manuscript" | "quiet-realism" | "custom";
  custom: string;
  avoid: string;
}

export interface StoryManifest {
  specVersion: typeof STORY_SPEC_VERSION;
  premise: string;
  tone: string;
  genre: string;
  /** Point of view for narration, such as "second person, player character". */
  pov?: string;
  /** Narrative tense, such as "present" or "past". */
  tense?: string;
  /** How graphic, intimate, or restrained the prose should be. */
  contentStyle?: string;
  rules: StoryRules;
  /**
   * IDs of world files that represent factions.
   * Faction simulation is not implemented; this is the extension point.
   */
  factionIds: string[];
  /**
   * Overall painted look for portraits and scene images.
   * Missing on older packages; the engine fills painted-classic.
   */
  artDirection?: StoryArtDirection;
  /** Optional skill names for this story. Older packages use the defaults. */
  skills?: string[];
  /** When false, request_check is skipped. Older packages leave checks on. */
  checksEnabled?: boolean;
  /** Optional authored event templates. Older packages omit this. */
  eventTemplates?: import("@/engine/types").EventTemplate[];
  /** Optional off-screen NPC goals. Older packages omit this. */
  offscreenNpcGoals?: { characterId: string; goal: string }[];
  start: StoryStart;
}

/**
 * Authoring document. Fields are vault records:
 * - world → world/world.json plus Markdown lore
 * - narratorInstructions → gm/instructions.md
 * - story → world/story.json
 */
export interface StoryPackage {
  specVersion: typeof STORY_SPEC_VERSION;
  world: World;
  narratorInstructions: string;
  story: StoryManifest;
}

export interface SpecIssue {
  path: string;
  message: string;
  hint: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: SpecIssue[];
}

export class AuthoringError extends Error {
  readonly issues: SpecIssue[];

  constructor(message: string, issues: SpecIssue[] = []) {
    super(message);
    this.name = "AuthoringError";
    this.issues = issues;
  }
}

export function emptyRules(): StoryRules {
  return { principles: [], situational: [] };
}

export function emptyStart(playerCharacterId = "", locationId: string | null = null): StoryStart {
  return {
    playerCharacterId,
    locationId,
    timeLabel: "Day 1",
    participantIds: playerCharacterId ? [playerCharacterId] : [],
    knowledge: [],
    threads: [],
    promises: [],
  };
}
