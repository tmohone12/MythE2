import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { resolve } from "node:path";
import { restoreScene, startScene, type InitialState } from "@/story/journal";
import { withVault, type VaultTx } from "@/storage/transaction";
import { readWorldFiles, writeWorldFiles } from "@/storage/world-files";
import { catalog, fileId, loadCampaign, saveSceneFiles } from "@/storage/story-files";
import { SceneConflictError } from "@/storage/scene";
import { createFile, createType, updateFile, type TypeFieldInput } from "@/world/ops";
import { getFile, getType } from "@/world/lookup";
import { ensureAppearanceFields } from "@/world/appearance";
import { ensureBloodlineType } from "@/world/bloodline";
import { ensurePersonaFields } from "@/world/persona";
import { ensurePlaceFields } from "@/world/places";
import { ensureSheetFields } from "@/world/sheet";
import { newId, uniqueSlug } from "@/world/ids";
import { normalizeValues, validateFileValues, WorldError } from "@/world/validate";
import type { Designation, FieldValues, World, WorldFile } from "@/world/types";
import { throwIfInvalid } from "./issues";
import { readPackagePath, writePackageDirectory } from "./markdown";
import {
  defaultManifest,
  readManifest,
  readStoryPackage,
  writeManifest,
  writeNarratorInstructions,
} from "./manifest";
import { isTemplateName, storyTemplate, type StoryTemplateName } from "./template";
import {
  AuthoringError,
  type SpecIssue,
  type StoryManifest,
  type StoryPackage,
  type ValidationResult,
} from "./types";
import { isCampaignId, validateStoryPackage } from "./validate";

export function resolveVaultPath(explicit?: string): string {
  return resolve(explicit?.trim() || process.env.MYTHE2_DATA_DIR?.trim() || ".mythe2");
}

function openVault<T>(vaultPath: string, fn: (tx: VaultTx) => Promise<T>): Promise<T> {
  return withVault(resolveVaultPath(vaultPath), fn);
}

async function requireWorld(tx: VaultTx): Promise<World> {
  const world = await readWorldFiles(tx);
  if (!world) {
    throw new AuthoringError("This vault has no world yet.", [
      {
        path: "world",
        message: "No world is stored in this vault.",
        hint: "Run init_story or import a story package first. Authoring does not load the sample world on its own.",
      },
    ]);
  }
  return ensureSheetFields(ensurePlaceFields(ensurePersonaFields(ensureAppearanceFields(ensureBloodlineType(world)))));
}

async function currentPackage(tx: VaultTx): Promise<StoryPackage> {
  return readStoryPackage(tx, await requireWorld(tx));
}

function canonicalPackage(pkg: StoryPackage): StoryPackage {
  return {
    specVersion: pkg.specVersion,
    narratorInstructions: pkg.narratorInstructions,
    world: {
      ...pkg.world,
      types: [...pkg.world.types].sort((a, b) => a.id.localeCompare(b.id)),
      files: [...pkg.world.files]
        .map((file) => ({ ...file, values: { ...file.values } }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    },
    story: {
      ...pkg.story,
      factionIds: [...pkg.story.factionIds].sort(),
      start: {
        ...pkg.story.start,
        participantIds: [...pkg.story.start.participantIds].sort(),
        knowledge: [...pkg.story.start.knowledge].sort((a, b) => a.id.localeCompare(b.id)),
        threads: [...(pkg.story.start.threads ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
        promises: [...(pkg.story.start.promises ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
      },
      rules: {
        principles: [...pkg.story.rules.principles].sort((a, b) => a.id.localeCompare(b.id)),
        situational: [...pkg.story.rules.situational].sort((a, b) => a.id.localeCompare(b.id)),
      },
    },
  };
}

async function assertCampaignsSurvive(tx: VaultTx, next: World): Promise<void> {
  for (const story of await catalog(tx)) {
    const current = await loadCampaign(tx, story.id);
    if (!current) throw new SceneConflictError();
    try {
      restoreScene(next, story.id, story.character_id, story.place_id, current.scene.story.journal ?? [], current.initial, current.overlay);
    } catch {
      throw new AuthoringError("This edit would break an existing campaign.", [
        {
          path: "world",
          message: "An existing campaign cannot be restored against the proposed world.",
          hint: "Keep the character, place, and item ids that current campaigns already use.",
        },
      ]);
    }
  }
}

async function commitWorld(tx: VaultTx, next: World, kind: string): Promise<void> {
  const current = await readWorldFiles(tx);
  if (current) await assertCampaignsSurvive(tx, next);
  writeWorldFiles(tx, next);
  const changes = current
    ? next.files.filter((item) => JSON.stringify(current.files.find((old) => old.id === item.id)) !== JSON.stringify(item))
    : next.files;
  const removed = current ? current.files.filter((old) => !next.files.some((item) => item.id === old.id)).map((item) => item.id) : [];
  tx.append("world/changes.jsonl", {
    id: randomUUID(),
    kind,
    worldId: next.id,
    at: new Date().toISOString(),
    name: next.name,
    summary: next.summary,
    types: next.types,
    changes,
    removed,
  });
}

async function commitPackage(tx: VaultTx, pkg: StoryPackage, kind: string): Promise<{ unchanged: boolean }> {
  const existingWorld = await readWorldFiles(tx);
  if (existingWorld) {
    try {
      const current = canonicalPackage(await readStoryPackage(tx, existingWorld));
      if (isDeepStrictEqual(current, canonicalPackage(pkg))) return { unchanged: true };
    } catch {
      // A damaged story.json is replaced by this validated import.
    }
  }
  const previousInstructions = existingWorld ? await tx.read("gm/instructions.md") : null;
  const previousStory = existingWorld ? await tx.read("world/story.json") : null;
  await commitWorld(tx, pkg.world, kind);
  writeNarratorInstructions(tx, pkg.narratorInstructions);
  writeManifest(tx, pkg.story);
  tx.append("world/changes.jsonl", {
    id: randomUUID(),
    kind: "story_saved",
    worldId: pkg.world.id,
    at: new Date().toISOString(),
    specVersion: pkg.specVersion,
    previous: {
      narratorInstructions: previousInstructions,
      story: previousStory ? JSON.parse(previousStory) as unknown : null,
    },
    next: {
      narratorInstructions: pkg.narratorInstructions,
      story: pkg.story,
    },
  });
  return { unchanged: false };
}

export async function initStory(
  vaultPath: string,
  template: StoryTemplateName = "blank",
): Promise<StoryPackage> {
  if (!isTemplateName(template)) {
    throw new AuthoringError(`Unknown template "${template}".`, [
      { path: "template", message: "Unknown template.", hint: "Use blank, ember, or example." },
    ]);
  }
  const pkg = storyTemplate(template);
  throwIfInvalid(validateStoryPackage(pkg).issues);
  return openVault(vaultPath, async (tx) => {
    if (await readWorldFiles(tx)) {
      throw new AuthoringError("This vault already has a world.", [
        {
          path: "world",
          message: "init refuses to overwrite an existing world.",
          hint: "Export the current story, then import a replacement package if you mean to change it.",
        },
      ]);
    }
    await commitPackage(tx, pkg, "story_initialized");
    return pkg;
  });
}

export async function getStory(vaultPath: string): Promise<StoryPackage> {
  return openVault(vaultPath, currentPackage);
}

export async function validateStory(vaultPath: string, input?: unknown): Promise<ValidationResult> {
  if (input !== undefined) return validateStoryPackage(input);
  try {
    const pkg = await getStory(vaultPath);
    return validateStoryPackage(pkg);
  } catch (error) {
    if (error instanceof AuthoringError) return { ok: false, issues: error.issues };
    throw error;
  }
}

export async function importStory(vaultPath: string, source: unknown): Promise<{ unchanged: boolean; story: StoryPackage }> {
  const raw = typeof source === "string" ? await readPackagePath(source) : source;
  const result = validateStoryPackage(raw);
  throwIfInvalid(result.issues);
  const incoming = raw as StoryPackage;
  const pkg: StoryPackage = {
    ...incoming,
    world: ensureSheetFields(ensurePlaceFields(ensurePersonaFields(ensureAppearanceFields(ensureBloodlineType(incoming.world))))),
  };
  return openVault(vaultPath, async (tx) => {
    const committed = await commitPackage(tx, pkg, "story_imported");
    return { ...committed, story: pkg };
  });
}

export async function exportStory(vaultPath: string, outDir?: string): Promise<StoryPackage> {
  const pkg = await getStory(vaultPath);
  if (outDir) await writePackageDirectory(outDir, pkg);
  return pkg;
}

export async function listRecords(
  vaultPath: string,
  filter?: { typeId?: string; designation?: Designation },
): Promise<{ types: World["types"]; files: Array<Pick<WorldFile, "id" | "slug" | "typeId" | "name">> }> {
  return openVault(vaultPath, async (tx) => {
    const world = await requireWorld(tx);
    const files = world.files
      .filter((file) => {
        if (filter?.typeId && file.typeId !== filter.typeId) return false;
        if (filter?.designation && getType(world, file.typeId)?.designation !== filter.designation) return false;
        return true;
      })
      .map((file) => ({ id: file.id, slug: file.slug, typeId: file.typeId, name: file.name }));
    return { types: world.types, files };
  });
}

export async function getRecord(vaultPath: string, id: string): Promise<WorldFile> {
  return openVault(vaultPath, async (tx) => {
    const world = await requireWorld(tx);
    const file = getFile(world, id) ?? world.files.find((item) => item.slug === id);
    if (!file) {
      throw new AuthoringError(`No record "${id}".`, [
        { path: "id", message: `No record "${id}".`, hint: "Call list_records or search_records to find the stable id." },
      ]);
    }
    return file;
  });
}

export async function searchRecords(vaultPath: string, query: string): Promise<WorldFile[]> {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    throw new AuthoringError("Search needs a query.", [
      { path: "query", message: "Search query is empty.", hint: "Pass a name, id, or phrase from the lore." },
    ]);
  }
  return openVault(vaultPath, async (tx) => {
    const world = await requireWorld(tx);
    return world.files.filter((file) => {
      const haystack = [file.id, file.slug, file.name, JSON.stringify(file.values)].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  });
}

export async function createRecord(
  vaultPath: string,
  input: { typeId: string; name: string; values: FieldValues; id?: string; slug?: string },
): Promise<WorldFile> {
  return openVault(vaultPath, async (tx) => {
    const world = await requireWorld(tx);
    const type = getType(world, input.typeId);
    if (!type) {
      throw new AuthoringError(`Unknown type "${input.typeId}".`, [
        { path: "typeId", message: `Unknown type "${input.typeId}".`, hint: "Use a type id from list_records, such as type-character or type-place." },
      ]);
    }
    let next: World;
    let file: WorldFile;
    if (input.id) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(input.id) || input.id.length > 128) {
        throw new AuthoringError("Invalid record id.", [
          { path: "id", message: "This id is not a safe vault id.", hint: "Use letters, digits, underscore, dot, or hyphen." },
        ]);
      }
      if (getFile(world, input.id)) {
        throw new AuthoringError(`Record "${input.id}" already exists.`, [
          { path: "id", message: `Record "${input.id}" already exists.`, hint: "Call update_record to change it, or choose a new id." },
        ]);
      }
      const name = input.name.trim();
      if (!name) throw new WorldError("A file needs a name.");
      const values = normalizeValues(type, input.values);
      validateFileValues(world, type, values);
      file = {
        id: input.id,
        slug: input.slug?.trim() || uniqueSlug(name, world.files.map((item) => item.slug)),
        typeId: type.id,
        name,
        values,
      };
      next = structuredClone(world);
      next.files.push(file);
    } else {
      const created = createFile(world, { typeId: input.typeId, name: input.name, values: input.values });
      next = created.world;
      file = created.file;
    }
    const pkg = await readStoryPackage(tx, next);
    throwIfInvalid(validateStoryPackage(pkg).issues);
    await commitWorld(tx, next, "world_saved");
    return file;
  });
}

export async function updateRecord(
  vaultPath: string,
  id: string,
  input: { name?: string; values?: FieldValues },
): Promise<WorldFile> {
  return openVault(vaultPath, async (tx) => {
    const world = await requireWorld(tx);
    const current = getFile(world, id);
    if (!current) {
      throw new AuthoringError(`No record "${id}".`, [
        { path: "id", message: `No record "${id}".`, hint: "Call list_records to find the stable id." },
      ]);
    }
    const updated = updateFile(world, id, {
      name: input.name ?? current.name,
      values: { ...current.values, ...input.values },
    });
    const pkg = await readStoryPackage(tx, updated.world);
    throwIfInvalid(validateStoryPackage(pkg).issues);
    await commitWorld(tx, updated.world, "world_saved");
    return updated.file;
  });
}

export async function createRecordType(
  vaultPath: string,
  input: { name: string; designation?: Designation | null; fields: TypeFieldInput[]; id?: string },
): Promise<World["types"][number]> {
  return openVault(vaultPath, async (tx) => {
    const world = await requireWorld(tx);
    const created = createType(world, input);
    if (input.id) {
      if (created.world.types.some((type) => type.id === input.id && type.id !== created.type.id)) {
        throw new AuthoringError(`Type "${input.id}" already exists.`, [
          { path: "id", message: `Type "${input.id}" already exists.`, hint: "Choose a new type id." },
        ]);
      }
      created.type.id = input.id;
      for (const type of created.world.types) {
        for (const field of type.fields) {
          if (field.targetTypeId === created.type.id) field.targetTypeId = input.id;
        }
      }
    }
    const pkg = await readStoryPackage(tx, created.world);
    throwIfInvalid(validateStoryPackage(pkg).issues);
    await commitWorld(tx, created.world, "world_saved");
    return created.type;
  });
}

export async function updateStoryMeta(
  vaultPath: string,
  patch: Partial<Pick<StoryManifest, "premise" | "tone" | "genre" | "pov" | "tense" | "contentStyle" | "rules" | "factionIds" | "start" | "eventTemplates" | "offscreenNpcGoals">> & {
    name?: string;
    summary?: string;
    narratorInstructions?: string;
  },
): Promise<StoryPackage> {
  return openVault(vaultPath, async (tx) => {
    const current = await currentPackage(tx);
    const next: StoryPackage = structuredClone(current);
    if (patch.name !== undefined) next.world.name = patch.name;
    if (patch.summary !== undefined) next.world.summary = patch.summary;
    if (patch.narratorInstructions !== undefined) next.narratorInstructions = patch.narratorInstructions;
    if (patch.premise !== undefined) next.story.premise = patch.premise;
    if (patch.tone !== undefined) next.story.tone = patch.tone;
    if (patch.genre !== undefined) next.story.genre = patch.genre;
    if (patch.pov !== undefined) next.story.pov = patch.pov;
    if (patch.tense !== undefined) next.story.tense = patch.tense;
    if (patch.contentStyle !== undefined) next.story.contentStyle = patch.contentStyle;
    if (patch.rules !== undefined) next.story.rules = patch.rules;
    if (patch.factionIds !== undefined) next.story.factionIds = patch.factionIds;
    if (patch.eventTemplates !== undefined) next.story.eventTemplates = patch.eventTemplates;
    if (patch.offscreenNpcGoals !== undefined) next.story.offscreenNpcGoals = patch.offscreenNpcGoals;
    if (patch.start !== undefined) next.story.start = patch.start;
    throwIfInvalid(validateStoryPackage(next).issues);
    await commitPackage(tx, next, "world_saved");
    return next;
  });
}

export function authoredInitial(world: World, storyId: string, characterId: string, manifest: StoryManifest | null): InitialState | undefined {
  if (!manifest) return undefined;
  const locationId = manifest.start.locationId;
  const record = startScene(world, storyId, characterId, locationId);
  const campaign = record.snapshot.campaigns[0];
  const scene = record.snapshot.scenes[0];
  record.snapshot.knowledge = manifest.start.knowledge.map((item) => ({
    ...item,
    campaignId: campaign.id,
  }));
  if (characterId === manifest.start.playerCharacterId) {
    if (locationId) {
      scene.locationId = locationId;
      campaign.locations[characterId] = locationId;
    }
    scene.timeLabel = manifest.start.timeLabel;
    scene.participantIds = [...manifest.start.participantIds];
  }
  campaign.threads = (manifest.start.threads ?? []).map((thread) => ({
    id: thread.id,
    title: thread.title,
    kind: thread.kind,
    status: "open" as const,
    summary: thread.summary,
    characterIds: thread.characterIds ?? [],
    placeId: thread.placeId ?? null,
    openedTurnId: "start",
    updatedTurnId: "start",
  }));
  campaign.skillCatalog = manifest.skills;
  campaign.checksEnabled = manifest.checksEnabled !== false;
  campaign.eventTemplates = manifest.eventTemplates ?? [];
  for (const goal of manifest.offscreenNpcGoals ?? []) {
    const entity = record.snapshot.entities.find((item) => item.id === goal.characterId);
    if (entity) entity.fields.offscreenGoal = goal.goal;
  }
  campaign.promises = (manifest.start.promises ?? []).map((promise) => ({
    id: promise.id,
    fromId: promise.fromId,
    toId: promise.toId,
    what: promise.what,
    dueLabel: promise.dueLabel ?? "",
    dueDay: promise.dueDay ?? null,
    status: "open" as const,
    recordedTurnId: "start",
  }));
  return {
    campaign,
    scene,
    knowledge: record.snapshot.knowledge,
  };
}

export async function startCampaign(
  vaultPath: string,
  input: { id?: string; characterId?: string } = {},
): Promise<{ id: string; characterId: string; placeId: string | null }> {
  return openVault(vaultPath, async (tx) => {
    const world = await requireWorld(tx);
    const manifest = (await readManifest(tx)) ?? defaultManifest(world);
    const characterId = input.characterId?.trim() || manifest.start.playerCharacterId;
    const actor = world.files.find((item) => item.id === characterId);
    if (!actor || !world.types.some((type) => type.id === actor.typeId && type.designation === "character")) {
      throw new AuthoringError("Unknown character.", [
        { path: "characterId", message: "Unknown character.", hint: "Use story.start.playerCharacterId or another character file id." },
      ]);
    }
    const id = fileId(input.id?.trim() || `story-${newId("play").slice(5, 17)}`);
    if (!isCampaignId(id)) {
      throw new AuthoringError("Invalid campaign id.", [
        { path: "id", message: "Invalid campaign id.", hint: "Use letters, digits, underscore, or hyphen." },
      ]);
    }
    const existing = await loadCampaign(tx, id);
    if (existing) {
      if (existing.scene.story.character_id !== characterId) throw new SceneConflictError();
      return { id, characterId, placeId: existing.scene.story.place_id };
    }
    const placeId =
      characterId === manifest.start.playerCharacterId
        ? manifest.start.locationId ?? (typeof actor.values.home === "string" ? actor.values.home : null)
        : typeof actor.values.home === "string"
          ? actor.values.home
          : null;
    const initial = authoredInitial(world, id, characterId, manifest);
    await saveSceneFiles(
      tx,
      world,
      {
        id,
        character_id: actor.id,
        character_name: actor.name,
        character_slug: actor.slug,
        place_id: placeId,
        updated_at: new Date().toISOString(),
      },
      [],
      null,
      undefined,
      initial,
    );
    return { id, characterId, placeId };
  });
}

export function issuesFromError(error: unknown): SpecIssue[] {
  if (error instanceof AuthoringError) return error.issues;
  if (error instanceof WorldError || error instanceof SceneConflictError || error instanceof Error) {
    return [{ path: "$", message: error.message, hint: "Read the story spec and correct the listed field." }];
  }
  return [{ path: "$", message: "Authoring failed.", hint: "Retry with a valid story package." }];
}
