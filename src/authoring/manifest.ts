import { getType } from "@/world/lookup";
import type { World } from "@/world/types";
import { GM_INSTRUCTIONS, GM_STYLE_INSTRUCTIONS, withCoreRules } from "@/story/gm-tools";
import { defaultArtDirection, normalizeArtDirection } from "@/image/art-direction";
import type { VaultTx } from "@/storage/transaction";
import { json } from "@/storage/story-files";
import {
  AuthoringError,
  emptyRules,
  emptyStart,
  FACTION_TYPE_ID,
  MAX_NARRATOR_INSTRUCTIONS,
  NARRATOR_INSTRUCTIONS_PATH,
  STORY_MANIFEST_PATH,
  STORY_SPEC_VERSION,
  type StoryManifest,
  type StoryPackage,
} from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function defaultManifest(world: World): StoryManifest {
  const characters = world.files.filter((file) => getType(world, file.typeId)?.designation === "character");
  const player = characters[0];
  const home = player && typeof player.values.home === "string" ? player.values.home : null;
  const factionIds = world.files
    .filter((file) => file.typeId === FACTION_TYPE_ID)
    .map((file) => file.id);
  const start = emptyStart(player?.id ?? "", home);
  if (player && home) {
    start.participantIds = world.files
      .filter((file) => getType(world, file.typeId)?.designation === "character")
      .filter((file) => file.values.home === home)
      .map((file) => file.id);
  }
  return {
    specVersion: STORY_SPEC_VERSION,
    premise: world.summary,
    tone: "",
    genre: "",
    pov: "second person, from the player character's viewpoint",
    tense: "present",
    contentStyle: "Close, grounded, and restrained.",
    rules: emptyRules(),
    factionIds,
    artDirection: defaultArtDirection(),
    start,
  };
}

export function parseManifest(raw: unknown): StoryManifest {
  if (!isRecord(raw) || raw.specVersion !== STORY_SPEC_VERSION) {
    throw new AuthoringError("Story settings are unreadable.", [
      {
        path: "world/story.json",
        message: "world/story.json is missing a supported specVersion or is not an object.",
        hint: "Repair world/story.json or import a valid story package. Do not leave a damaged story file in the vault.",
      },
    ]);
  }
  const story = raw as unknown as StoryManifest;
  return {
    ...story,
    pov: typeof story.pov === "string" ? story.pov : "",
    tense: typeof story.tense === "string" ? story.tense : "",
    contentStyle: typeof story.contentStyle === "string" ? story.contentStyle : "",
    artDirection: normalizeArtDirection(story.artDirection),
    ...(Array.isArray(story.skills) ? { skills: story.skills.filter((item) => typeof item === "string") } : {}),
    ...(typeof story.checksEnabled === "boolean" ? { checksEnabled: story.checksEnabled } : {}),
    ...(Array.isArray(story.eventTemplates) ? { eventTemplates: story.eventTemplates } : {}),
    ...(Array.isArray(story.offscreenNpcGoals) ? { offscreenNpcGoals: story.offscreenNpcGoals } : {}),
    start: {
      ...story.start,
      threads: Array.isArray(story.start?.threads) ? story.start.threads : [],
      promises: Array.isArray(story.start?.promises) ? story.start.promises : [],
    },
  };
}

export async function readManifest(tx: VaultTx): Promise<StoryManifest | null> {
  const raw = await tx.read(STORY_MANIFEST_PATH);
  if (raw === null) return null;
  try {
    return parseManifest(JSON.parse(raw));
  } catch (error) {
    if (error instanceof AuthoringError) throw error;
    throw new AuthoringError("Story settings are unreadable.", [
      {
        path: "world/story.json",
        message: "world/story.json is not valid JSON.",
        hint: "Repair world/story.json or import a valid story package.",
      },
    ]);
  }
}

export async function readNarratorInstructions(tx: VaultTx): Promise<string> {
  return (await tx.read(NARRATOR_INSTRUCTIONS_PATH)) ?? GM_INSTRUCTIONS;
}

export function writeManifest(tx: VaultTx, manifest: StoryManifest): void {
  tx.write(STORY_MANIFEST_PATH, json(manifest));
}

export function writeNarratorInstructions(tx: VaultTx, text: string): void {
  tx.write(NARRATOR_INSTRUCTIONS_PATH, text);
}

export function composeNarratorInstructions(base: string, story: StoryManifest | null): string {
  const parts = [withCoreRules(base.trim() || GM_STYLE_INSTRUCTIONS)];
  if (story) {
    for (const rule of story.rules.principles) {
      if (rule.text.trim()) parts.push(`Always: ${rule.text.trim()}`);
    }
  }
  const text = parts.filter(Boolean).join("\n\n");
  if (text.length > MAX_NARRATOR_INSTRUCTIONS) {
    throw new AuthoringError("Narrator instructions are too long.", [
      {
        path: "narratorInstructions",
        message: `Combined narrator instructions are ${text.length} characters.`,
        hint: `Keep gm/instructions.md plus always-on rules at or under ${MAX_NARRATOR_INSTRUCTIONS} characters.`,
      },
    ]);
  }
  return text;
}

export async function readStoryPackage(tx: VaultTx, world: World): Promise<StoryPackage> {
  const story = (await readManifest(tx)) ?? defaultManifest(world);
  return {
    specVersion: STORY_SPEC_VERSION,
    world,
    narratorInstructions: await readNarratorInstructions(tx),
    story,
  };
}
