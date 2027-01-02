import { engineFromWorld } from "@/engine/migrate";
import { validateSnapshot } from "@/engine/validate";
import { EngineError } from "@/engine/types";
import { writeWorldFiles, WorldFilesError, type WorldIO } from "@/storage/world-files";
import { isWorld } from "@/world/guard";
import { MAX_WORLD_FILES, MAX_WORLD_TYPES } from "@/world/limits";
import { getFile, getType } from "@/world/lookup";
import type { World } from "@/world/types";
import { personaLeaksOtherPrivate } from "@/world/persona";
import { placeCycleIds } from "@/world/places";
import { validateFileValues, WorldError } from "@/world/validate";
import { ART_PRESETS } from "@/image/art-direction";
import { issue } from "./issues";
import {
  FACTION_TYPE_ID,
  MAX_NARRATOR_INSTRUCTIONS,
  STORY_SPEC_VERSION,
  type SpecIssue,
  type StoryKnowledge,
  type StoryManifest,
  type StoryPackage,
  type ValidationResult,
} from "./types";
import { resultOf } from "./issues";

const ID_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const CAMPAIGN_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function memoryWorldCheck(world: World): string | null {
  const files = new Map<string, string>();
  const io: WorldIO = {
    async read(path) {
      return files.get(path) ?? null;
    },
    write(path, text) {
      files.set(path, text);
    },
  };
  try {
    writeWorldFiles(io, world);
    return null;
  } catch (error) {
    if (error instanceof WorldFilesError) return error.message;
    throw error;
  }
}

function checkId(path: string, value: unknown, issues: SpecIssue[]): value is string {
  if (typeof value !== "string" || !ID_PATTERN.test(value) || value.length > 128) {
    issues.push(issue(path, "This id is missing or not a safe vault id.", "Use 1–128 characters: letters, digits, underscore, dot, or hyphen. Start with a letter, digit, or underscore."));
    return false;
  }
  return true;
}

function checkKnowledge(world: World, records: unknown, issues: SpecIssue[]): records is StoryKnowledge[] {
  if (!Array.isArray(records)) {
    issues.push(issue("story.start.knowledge", "Knowledge must be an array.", "Provide a list of knowledge records, or an empty list."));
    return false;
  }
  const seen = new Set<string>();
  records.forEach((record, index) => {
    const path = `story.start.knowledge[${index}]`;
    if (!isRecord(record)) {
      issues.push(issue(path, "Each knowledge record must be an object.", "Use id, holderId, subjectId, statement, believedTrue, and visibility."));
      return;
    }
    if (checkId(`${path}.id`, record.id, issues)) {
      if (seen.has(record.id)) {
        issues.push(issue(`${path}.id`, `Duplicate knowledge id "${record.id}".`, "Give every secret or belief its own id."));
      }
      seen.add(record.id);
    }
    if (typeof record.holderId !== "string" || !getFile(world, record.holderId)) {
      issues.push(issue(`${path}.holderId`, "Knowledge must belong to a real character or file.", "Set holderId to an existing world file id, usually a character."));
    } else {
      const holder = getFile(world, record.holderId)!;
      if (getType(world, holder.typeId)?.designation !== "character") {
        issues.push(issue(`${path}.holderId`, "Knowledge holders must be characters.", "Point holderId at a file whose type designation is character."));
      }
    }
    if (record.subjectId !== null && (typeof record.subjectId !== "string" || !getFile(world, record.subjectId))) {
      issues.push(issue(`${path}.subjectId`, "Knowledge points at a record that does not exist.", "Use an existing file id, or null if the belief has no subject."));
    }
    if (typeof record.statement !== "string" || !record.statement.trim()) {
      issues.push(issue(`${path}.statement`, "A knowledge record needs a statement.", "Write what the holder believes, even if that belief is false."));
    }
    if (typeof record.believedTrue !== "boolean") {
      issues.push(issue(`${path}.believedTrue`, "believedTrue must be true or false.", "Set false when the holder believes something that is not canonical truth."));
    }
    if (record.visibility !== "holder" && record.visibility !== "public") {
      issues.push(issue(`${path}.visibility`, "visibility must be holder or public.", "Use holder for a private secret and public for a fact others may hear."));
    }
  });
  return true;
}

function checkManifest(world: World, story: unknown, issues: SpecIssue[]): story is StoryManifest {
  if (!isRecord(story)) {
    issues.push(issue("story", "story must be an object.", "Include premise, tone, genre, rules, factionIds, and start."));
    return false;
  }
  if (story.specVersion !== STORY_SPEC_VERSION) {
    issues.push(issue("story.specVersion", `Unsupported story spec version.`, `Set specVersion to ${STORY_SPEC_VERSION}.`));
  }
  for (const key of ["premise", "tone", "genre"] as const) {
    if (typeof story[key] !== "string") {
      issues.push(issue(`story.${key}`, `${key} must be a string.`, `Provide ${key} as text. An empty string is allowed.`));
    }
  }
  for (const key of ["pov", "tense", "contentStyle"] as const) {
    if (story[key] !== undefined && typeof story[key] !== "string") {
      issues.push(issue(`story.${key}`, `${key} must be a string.`, `Provide ${key} as text. An empty string is allowed.`));
    }
  }
  if (!isRecord(story.rules) || !Array.isArray(story.rules.principles) || !Array.isArray(story.rules.situational)) {
    issues.push(issue("story.rules", "rules must include principles and situational arrays.", "Use { principles: [{ id, text }], situational: [{ id, when, instruction }] }."));
  } else {
    story.rules.principles.forEach((rule, index) => {
      if (!isRecord(rule) || typeof rule.id !== "string" || typeof rule.text !== "string" || !rule.text.trim()) {
        issues.push(issue(`story.rules.principles[${index}]`, "Each principle needs an id and text.", "Example: { \"id\": \"rule-keep-promises\", \"text\": \"A sworn promise is binding.\" }."));
      }
    });
    story.rules.situational.forEach((rule, index) => {
      if (!isRecord(rule) || typeof rule.id !== "string" || typeof rule.when !== "string" || typeof rule.instruction !== "string" || !rule.when.trim() || !rule.instruction.trim()) {
        issues.push(issue(`story.rules.situational[${index}]`, "Each situational rule needs id, when, and instruction.", "Describe the situation in when, and the narrator guidance in instruction."));
      }
    });
  }
  if (story.skills !== undefined && (!Array.isArray(story.skills) || story.skills.some((item) => typeof item !== "string" || !item.trim()))) {
    issues.push(issue("story.skills", "skills must be a list of names.", "Omit skills to use the defaults, or list a few skill names."));
  }
  if (story.checksEnabled !== undefined && typeof story.checksEnabled !== "boolean") {
    issues.push(issue("story.checksEnabled", "checksEnabled must be true or false.", "Omit it to leave checks on."));
  }
  if (story.eventTemplates !== undefined) {
    if (!Array.isArray(story.eventTemplates)) {
      issues.push(issue("story.eventTemplates", "eventTemplates must be a list.", "Omit eventTemplates, or list templates with id and summary."));
    } else {
      story.eventTemplates.forEach((item, index) => {
        if (!isRecord(item) || typeof item.id !== "string" || typeof item.summary !== "string" || !item.summary.trim()) {
          issues.push(issue(`story.eventTemplates[${index}]`, "Each event template needs an id and summary.", "Example: { \"id\": \"tmpl-levy\", \"summary\": \"The levy comes due.\" }."));
        }
      });
    }
  }
  if (story.offscreenNpcGoals !== undefined) {
    if (!Array.isArray(story.offscreenNpcGoals)) {
      issues.push(issue("story.offscreenNpcGoals", "offscreenNpcGoals must be a list.", "Omit it, or list { characterId, goal }."));
    } else {
      story.offscreenNpcGoals.forEach((item, index) => {
        if (!isRecord(item) || typeof item.characterId !== "string" || typeof item.goal !== "string" || !item.goal.trim()) {
          issues.push(issue(`story.offscreenNpcGoals[${index}]`, "Each off-screen goal needs a character id and goal.", "Use move:place-id or work:project-id."));
        } else if (!getFile(world, item.characterId)) {
          issues.push(issue(`story.offscreenNpcGoals[${index}].characterId`, "That character does not exist.", "Point characterId at an existing character."));
        }
      });
    }
  }
  if (story.artDirection !== undefined) {
    if (!isRecord(story.artDirection)) {
      issues.push(issue("story.artDirection", "artDirection must be an object.", "Use { preset, custom, avoid }."));
    } else {
      if (typeof story.artDirection.preset !== "string" || !(ART_PRESETS as readonly string[]).includes(story.artDirection.preset)) {
        issues.push(issue("story.artDirection.preset", "Unknown art direction preset.", "Use painted-classic, ink-and-gold, illuminated-manuscript, quiet-realism, or custom."));
      }
      if (story.artDirection.custom !== undefined && typeof story.artDirection.custom !== "string") {
        issues.push(issue("story.artDirection.custom", "custom must be text.", "Add extra painted direction, or leave it empty."));
      }
      if (story.artDirection.avoid !== undefined && typeof story.artDirection.avoid !== "string") {
        issues.push(issue("story.artDirection.avoid", "avoid must be text.", "List things the image should not include."));
      }
    }
  }
  if (!Array.isArray(story.factionIds) || story.factionIds.some((id) => typeof id !== "string")) {
    issues.push(issue("story.factionIds", "factionIds must be a list of file ids.", "Leave this empty until factions exist. When you add a faction, create a world file and list its id here."));
  } else {
    const seen = new Set<string>();
    story.factionIds.forEach((id, index) => {
      if (seen.has(id)) {
        issues.push(issue(`story.factionIds[${index}]`, `Duplicate faction id "${id}".`, "List each faction file once."));
      }
      seen.add(id);
      const file = getFile(world, id);
      if (!file) {
        issues.push(issue(`story.factionIds[${index}]`, `Faction id "${id}" is not a world file.`, `Create a world file with id "${id}", preferably of type ${FACTION_TYPE_ID}, then list it here.`));
      }
    });
  }
  if (!isRecord(story.start)) {
    issues.push(issue("story.start", "start must be an object.", "Include playerCharacterId, locationId, timeLabel, participantIds, and knowledge."));
    return false;
  }
  const start = story.start;
  if (typeof start.playerCharacterId !== "string" || !getFile(world, start.playerCharacterId)) {
    issues.push(issue("story.start.playerCharacterId", "The player character does not exist.", "Set playerCharacterId to a character file id in world.files."));
  } else {
    const player = getFile(world, start.playerCharacterId)!;
    if (getType(world, player.typeId)?.designation !== "character") {
      issues.push(issue("story.start.playerCharacterId", "The player character must be a character file.", "Use a file whose type designation is character."));
    }
  }
  if (start.locationId !== null && (typeof start.locationId !== "string" || !getFile(world, start.locationId))) {
    issues.push(issue("story.start.locationId", "The starting location does not exist.", "Use a place file id, or null to start at the player character's home."));
  } else if (typeof start.locationId === "string") {
    const place = getFile(world, start.locationId)!;
    if (getType(world, place.typeId)?.designation !== "place") {
      issues.push(issue("story.start.locationId", "The starting location must be a place.", "Point locationId at a file whose type designation is place."));
    }
  }
  if (typeof start.timeLabel !== "string" || !start.timeLabel.trim()) {
    issues.push(issue("story.start.timeLabel", "The starting scene needs a time label.", "Example: \"Day 1, evening\"."));
  }
  if (!Array.isArray(start.participantIds) || start.participantIds.some((id) => typeof id !== "string")) {
    issues.push(issue("story.start.participantIds", "participantIds must be a list of file ids.", "Include the player character and anyone present at the opening scene."));
  } else {
    if (typeof start.playerCharacterId === "string" && !start.participantIds.includes(start.playerCharacterId)) {
      issues.push(issue("story.start.participantIds", "The player character must be in the starting scene.", "Add playerCharacterId to participantIds."));
    }
    start.participantIds.forEach((id, index) => {
      if (!getFile(world, id)) {
        issues.push(issue(`story.start.participantIds[${index}]`, `Participant "${id}" does not exist.`, "Create that character or remove the id."));
      }
    });
  }
  checkKnowledge(world, start.knowledge, issues);
  if (start.threads !== undefined) {
    if (!Array.isArray(start.threads)) {
      issues.push(issue("story.start.threads", "threads must be a list.", "Omit threads, or list opening quests, mysteries, and goals."));
    } else {
      start.threads.forEach((thread, index) => {
        const path = `story.start.threads[${index}]`;
        if (!isRecord(thread)) {
          issues.push(issue(path, "Each thread must be an object.", "Use id, title, kind, and summary."));
          return;
        }
        checkId(`${path}.id`, thread.id, issues);
        if (typeof thread.title !== "string" || !thread.title.trim()) issues.push(issue(`${path}.title`, "A thread needs a title.", "Name the quest, mystery, or goal."));
        if (!["quest", "mystery", "goal", "other"].includes(String(thread.kind))) issues.push(issue(`${path}.kind`, "Unknown thread kind.", "Use quest, mystery, goal, or other."));
        if (typeof thread.summary !== "string" || !thread.summary.trim()) issues.push(issue(`${path}.summary`, "A thread needs a summary.", "Write what the thread is about."));
      });
    }
  }
  if (start.promises !== undefined) {
    if (!Array.isArray(start.promises)) {
      issues.push(issue("story.start.promises", "promises must be a list.", "Omit promises, or list opening agreements."));
    } else {
      start.promises.forEach((promise, index) => {
        const path = `story.start.promises[${index}]`;
        if (!isRecord(promise)) {
          issues.push(issue(path, "Each promise must be an object.", "Use id, fromId, toId, and what."));
          return;
        }
        checkId(`${path}.id`, promise.id, issues);
        if (typeof promise.fromId !== "string" || !getFile(world, promise.fromId)) issues.push(issue(`${path}.fromId`, "A promise needs a real character who promised.", "Use an existing character id."));
        if (typeof promise.toId !== "string" || !getFile(world, promise.toId)) issues.push(issue(`${path}.toId`, "A promise needs a real character who received it.", "Use an existing character id."));
        if (typeof promise.what !== "string" || !promise.what.trim()) issues.push(issue(`${path}.what`, "A promise needs what was promised.", "Write the agreement."));
      });
    }
  }
  return issues.every((item) => !item.path.startsWith("story"));
}

export function validateStoryPackage(input: unknown): ValidationResult {
  const issues: SpecIssue[] = [];
  if (!isRecord(input)) {
    return resultOf([issue("$", "The story package must be a JSON object.", "Send specVersion, world, narratorInstructions, and story.")]);
  }
  if (input.specVersion !== STORY_SPEC_VERSION) {
    issues.push(issue("specVersion", "Unsupported story spec version.", `Set specVersion to ${STORY_SPEC_VERSION}.`));
  }
  if (typeof input.narratorInstructions !== "string" || !input.narratorInstructions.trim()) {
    issues.push(issue("narratorInstructions", "Narrator instructions are required.", "Write the GM instructions that will be stored in gm/instructions.md."));
  } else if (input.narratorInstructions.length > MAX_NARRATOR_INSTRUCTIONS) {
    issues.push(issue("narratorInstructions", "Narrator instructions are too long.", `Keep gm/instructions.md at or under ${MAX_NARRATOR_INSTRUCTIONS} characters.`));
  }
  if (!isWorld(input.world)) {
    if (isRecord(input.world) && Array.isArray(input.world.types) && input.world.types.length > MAX_WORLD_TYPES) {
      issues.push(issue("world.types", `A world can have at most ${MAX_WORLD_TYPES} file types.`, `Remove unused types so the world stays at or under ${MAX_WORLD_TYPES} types.`));
    } else if (isRecord(input.world) && Array.isArray(input.world.files) && input.world.files.length > MAX_WORLD_FILES) {
      issues.push(issue("world.files", `A world can have at most ${MAX_WORLD_FILES} records.`, `Remove unused files so the world stays at or under ${MAX_WORLD_FILES} records.`));
    } else {
      issues.push(issue("world", "world must be a World record with id, name, summary, types, and files.", "Copy the World shape from the story spec. Do not invent a parallel lore model."));
    }
    return resultOf(issues);
  }
  const world = input.world;
  const worldError = memoryWorldCheck(world);
  if (worldError) {
    issues.push(issue("world", worldError, "Fix the world files so every id, type, and reference matches the vault rules."));
  }
  for (const file of world.files) {
    const type = getType(world, file.typeId);
    if (!type) continue;
    try {
      validateFileValues(world, type, file.values, file.id);
    } catch (error) {
      const message = error instanceof WorldError ? error.message : "Invalid file values.";
      issues.push(issue(`world.files[id=${file.id}]`, message, "Fill required fields and point references at existing files of the correct type."));
    }
    if (type.designation === "place") {
      const parent = file.values.parent;
      if (typeof parent === "string" && parent === file.id) {
        issues.push(issue(`world.files[id=${file.id}]`, "A place cannot sit within itself.", "Clear parent, or point it at a larger containing place."));
      }
    }
    if (type.designation === "character") {
      const leak = personaLeaksOtherPrivate(
        world,
        file,
        isRecord(input.story) && isRecord(input.story.start) && Array.isArray(input.story.start.knowledge)
          ? input.story.start.knowledge as { holderId: string; statement: string; visibility: string }[]
          : [],
      );
      if (leak) {
        issues.push(issue(`world.files[id=${file.id}]`, leak, "Keep each character's persona about what that character knows. Do not mention another character's private belief or secret."));
      }
    }
  }
  for (const placeId of placeCycleIds(world)) {
    issues.push(issue(
      `world.files[id=${placeId}]`,
      "This place sits inside a parent cycle.",
      "Point parent at a larger containing place, or clear parent. A chain such as A within B within A is not allowed.",
    ));
  }
  if (isRecord(input.story) || input.story !== undefined) {
    checkManifest(world, input.story, issues);
  } else {
    issues.push(issue("story", "story is required.", "Include premise, tone, genre, rules, factionIds, and start."));
  }

  if (issues.length === 0 && isRecord(input.story) && isRecord(input.story.start)) {
    try {
      const snapshot = engineFromWorld(world);
      const start = input.story.start as unknown as StoryManifest["start"];
      const campaign = snapshot.campaigns[0];
      const scene = snapshot.scenes[0];
      campaign.id = "story:validate";
      scene.campaignId = campaign.id;
      scene.id = "scene:validate";
      if (start.locationId) {
        scene.locationId = start.locationId;
        campaign.locations[start.playerCharacterId] = start.locationId;
      }
      scene.timeLabel = start.timeLabel;
      scene.participantIds = [...start.participantIds];
      campaign.playerCharacterId = start.playerCharacterId;
      snapshot.knowledge = start.knowledge.map((record) => ({ ...record, campaignId: campaign.id }));
      validateSnapshot(snapshot);
    } catch (error) {
      const message = error instanceof EngineError ? error.message : "The starting campaign state is invalid.";
      issues.push(issue("story.start", message, "Make sure the player, place, participants, and knowledge all refer to real world files."));
    }
  }

  return resultOf(issues);
}

export function parseStoryPackage(input: unknown): StoryPackage {
  const result = validateStoryPackage(input);
  if (!result.ok) {
    const first = result.issues[0];
    throw new Error(`${first.path}: ${first.message}`);
  }
  return input as StoryPackage;
}

export function isCampaignId(value: string): boolean {
  return CAMPAIGN_ID_PATTERN.test(value);
}
