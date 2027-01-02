import { restoreScene } from "@/story/journal";
import { buildArchive } from "@/story/archive";
import { promiseIsOverdue } from "@/engine/story-changes";
import { attitudeLabel, attitudeMeter, listFactions } from "@/world/factions";
import { knowledgeFor } from "@/engine/knowledge";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { withVault, type VaultTx } from "@/storage/transaction";
import { readWorldFiles, writeWorldFiles } from "@/storage/world-files";
import { catalog, chipsFromEntry, fileId, json, loadCampaign, playRecordsFromSnapshot, saveSceneFiles, storyLogFromJournal } from "@/storage/story-files";
import { EMPTY_KEYS, type NarratorSave, type SceneView } from "@/storage/types";
import { SceneConflictError } from "@/storage/scene";
import { GM_INSTRUCTIONS } from "@/story/gm-tools";
import { NARRATOR_PROVIDERS } from "@/story/provider-choice";
import { createSampleWorld, SAMPLE_WORLD_ID } from "@/world/seed";
import { ensureAppearanceFields } from "@/world/appearance";
import { ensureBloodlineType } from "@/world/bloodline";
import { ensurePersonaFields } from "@/world/persona";
import { ensurePlaceFields } from "@/world/places";
import { ensureSheetFields } from "@/world/sheet";
import { ensureFactionFields } from "@/world/factions";
import { formatHealth, formatInventory, healthOf, inventoryOf } from "@/engine/sheet";
import { formatSkills, skillsOf } from "@/engine/skills";
import type { World } from "@/world/types";
import { authoredInitial } from "@/authoring/core";
import { defaultManifest, readManifest, readNarratorInstructions, writeManifest } from "@/authoring/manifest";
import { validateStoryPackage } from "@/authoring/validate";
import { STORY_SPEC_VERSION } from "@/authoring/types";
import { storyTemplate } from "@/authoring/template";

export function vault<T>(fn: (tx: VaultTx) => Promise<T>) {
  const root = resolve(process.env.MYTHE2_DATA_DIR?.trim() || ".mythe2");
  if (process.env.NODE_ENV === "test" && !process.env.MYTHE2_DATA_DIR) throw new Error("Tests require an isolated directory.");
  return withVault(root, fn);
}

export async function loadWorld(tx: VaultTx) {
  const world = await readWorldFiles(tx);
  if (world) {
    const upgraded = ensureFactionFields(ensureSheetFields(ensurePlaceFields(ensurePersonaFields(ensureAppearanceFields(ensureBloodlineType(world))))));
    if (upgraded !== world) {
      try {
        writeWorldFiles(tx, upgraded);
      } catch {
        // Older vaults still open even if a stored parent cycle blocks the field upgrade write.
        return upgraded;
      }
    }
    return upgraded;
  }
  if (await tx.read("world/changes.jsonl") !== null || await tx.read("stories/index.json") !== null) {
    throw new Error("Missing world manifest; refusing to reseed.");
  }
  const seed = createSampleWorld();
  writeWorldFiles(tx, seed);
  if (await tx.read("gm/instructions.md") === null) tx.write("gm/instructions.md", GM_INSTRUCTIONS);
  tx.append("world/changes.jsonl", { id: randomUUID(), kind: "seed", worldId: seed.id });
  return seed;
}

async function assertStoryFitsWorld(tx: VaultTx, next: World) {
  const manifest = await readManifest(tx);
  if (!manifest) return;
  const result = validateStoryPackage({
    specVersion: STORY_SPEC_VERSION,
    world: next,
    narratorInstructions: await readNarratorInstructions(tx),
    story: manifest,
  });
  if (!result.ok) {
    const first = result.issues[0];
    throw new Error(`This world edit would leave story settings invalid. ${first.path}: ${first.message}`);
  }
}

export async function saveWorld(tx: VaultTx, next: World, options?: { repairStory?: boolean }) {
  const current = await loadWorld(tx);
  const changes = next.files.filter(item => JSON.stringify(current.files.find(old => old.id === item.id)) !== JSON.stringify(item));
  const removed = current.files.filter(old => !next.files.some(item => item.id === old.id)).map(item => item.id);
  for (const story of await catalog(tx)) {
    const current = await loadCampaign(tx,story.id);
    if (!current) throw new SceneConflictError();
    try {
      restoreScene(next,story.id,story.character_id,story.place_id,current.scene.story.journal ?? [],current.initial,current.overlay);
    } catch { throw new SceneConflictError("This edit would break an existing campaign."); }
  }
  if (!options?.repairStory) await assertStoryFitsWorld(tx, next);
  writeWorldFiles(tx, next);
  tx.append("world/changes.jsonl", { id: randomUUID(), kind: "world_saved", worldId: next.id, at: new Date().toISOString(),
    name: next.name, summary: next.summary, types: next.types, changes, removed });
  if (options?.repairStory) {
    const previous = await tx.read("world/story.json");
    const repaired = next.id === SAMPLE_WORLD_ID ? storyTemplate("ember").story : defaultManifest(next);
    writeManifest(tx, repaired);
    let previousStory: unknown = previous;
    if (previous) {
      try { previousStory = JSON.parse(previous) as unknown; } catch { previousStory = previous; }
    }
    tx.append("world/changes.jsonl", {
      id: randomUUID(),
      kind: "story_saved",
      worldId: next.id,
      at: new Date().toISOString(),
      specVersion: STORY_SPEC_VERSION,
      previous: previousStory,
      next: repaired,
    });
  }
}

export async function settings(tx: VaultTx): Promise<NarratorSave> {
  const raw = await tx.read("private/narrator.json");
  if (raw === null) return {provider:"auto", keys:{...EMPTY_KEYS}, model:"", baseUrl:""};
  const saved: NarratorSave = JSON.parse(raw);
  const keys = { ...EMPTY_KEYS, ...saved.keys };
  if (!NARRATOR_PROVIDERS.includes(saved.provider) || Object.keys(EMPTY_KEYS).some(key => typeof keys[key as keyof typeof EMPTY_KEYS] !== "string")) throw new Error("Invalid narrator settings.");
  return {
    provider: saved.provider,
    keys,
    model: typeof saved.model === "string" ? saved.model : "",
    baseUrl: typeof saved.baseUrl === "string" ? saved.baseUrl : "",
  };
}

function cleanBaseUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("The OpenAI-compatible base URL is not valid.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("The OpenAI-compatible base URL is not valid.");
  return trimmed.replace(/\/+$/, "");
}

export async function configure(tx: VaultTx, incoming: NarratorSave) {
  if (!NARRATOR_PROVIDERS.includes(incoming?.provider)) throw new Error("Unknown narrator.");
  const current = await settings(tx);
  const keys = { ...current.keys };
  for (const key of Object.keys(EMPTY_KEYS) as (keyof typeof EMPTY_KEYS)[]) {
    if (incoming.clear?.[key]) keys[key] = "";
    else keys[key] = incoming.keys[key]?.trim() || keys[key];
  }
  const model = typeof incoming.model === "string" ? incoming.model.trim() : (current.model ?? "");
  const baseUrl = typeof incoming.baseUrl === "string" ? cleanBaseUrl(incoming.baseUrl) : (current.baseUrl ?? "");
  tx.write("private/narrator.json", json({provider:incoming.provider, keys, model, baseUrl}));
}

export async function start(tx: VaultTx, id: string, characterId: string) {
  const world = await loadWorld(tx);
  const existing = await loadCampaign(tx, fileId(id));
  if (existing) {
    if (existing.scene.story.character_id !== characterId) throw new SceneConflictError();
    return;
  }
  const actor = world.files.find(item => item.id === characterId);
  if (!actor || !world.types.some(type => type.id === actor.typeId && type.designation === "character")) throw new Error("Unknown character.");
  const manifest = (await readManifest(tx)) ?? null;
  const start = manifest ?? defaultManifest(world);
  const authoredPlace = manifest && characterId === start.start.playerCharacterId ? start.start.locationId : null;
  const place_id = authoredPlace ?? (typeof actor.values.home === "string" ? actor.values.home : null);
  await saveSceneFiles(tx, world, {id,character_id:actor.id,character_name:actor.name,character_slug:actor.slug,
    place_id,updated_at:new Date().toISOString()}, [], null, undefined, authoredInitial(world, id, characterId, manifest));
}

export async function listPlayRecords(tx: VaultTx) {
  const world = await loadWorld(tx);
  const records = [];
  for (const story of await catalog(tx)) {
    const current = await loadCampaign(tx, story.id);
    if (!current) continue;
    const restored = restoreScene(world, story.id, story.character_id, story.place_id, current.scene.story.journal ?? [], current.initial, current.overlay);
    records.push(...playRecordsFromSnapshot(restored.snapshot, story.id));
  }
  return records;
}

export async function savePlayRecord(tx: VaultTx, storyId: string, recordId: string, edit: { name?: string; values?: Record<string, string | number | string[] | null> }) {
  const current = await loadCampaign(tx, fileId(storyId));
  if (!current) throw new Error("Unknown story.");
  const world = await loadWorld(tx);
  const restored = restoreScene(world, storyId, current.scene.story.character_id, current.scene.story.place_id, current.scene.story.journal ?? [], current.initial, current.overlay);
  if (!(restored.snapshot.campaigns[0].createdIds ?? []).includes(recordId)) throw new Error("Only narrator-created records can be edited here.");
  const overlay = current.overlay ?? { edits: {}, deleted: [] };
  overlay.edits[recordId] = { ...overlay.edits[recordId], ...edit };
  overlay.deleted = overlay.deleted.filter((id) => id !== recordId);
  try {
    restoreScene(world, storyId, current.scene.story.character_id, current.scene.story.place_id, current.scene.story.journal ?? [], current.initial, overlay);
  } catch (error) {
    throw new Error(error instanceof Error ? `That record cannot be saved. ${error.message}` : "That record cannot be saved.");
  }
  tx.write(`stories/${fileId(storyId)}/play-records.json`, json(overlay));
}

export async function deletePlayRecord(tx: VaultTx, storyId: string, recordId: string) {
  const current = await loadCampaign(tx, fileId(storyId));
  if (!current) throw new Error("Unknown story.");
  const world = await loadWorld(tx);
  const restored = restoreScene(world, storyId, current.scene.story.character_id, current.scene.story.place_id, current.scene.story.journal ?? [], current.initial, current.overlay);
  if (!(restored.snapshot.campaigns[0].createdIds ?? []).includes(recordId)) {
    throw new Error("Only narrator-created records can be deleted here.");
  }
  if (recordId === current.scene.story.character_id) throw new Error("The player character cannot be deleted.");
  const overlay = current.overlay ?? { edits: {}, deleted: [] };
  if (!overlay.deleted.includes(recordId)) overlay.deleted.push(recordId);
  delete overlay.edits[recordId];
  try {
    restoreScene(world, storyId, current.scene.story.character_id, current.scene.story.place_id, current.scene.story.journal ?? [], current.initial, overlay);
  } catch (error) {
    throw new Error(error instanceof Error ? `That record cannot be deleted. ${error.message}` : "That record cannot be deleted.");
  }
  tx.write(`stories/${fileId(storyId)}/play-records.json`, json(overlay));
}

export type Campaign = NonNullable<Awaited<ReturnType<typeof loadCampaign>>>;
export function view({scene, revision, overlay, initial}: Campaign, world?: import("@/world/types").World): SceneView {
  const {journal, ...story} = scene.story;
  const latest = journal?.at(-1);
  if (!world || !journal) return { story, revision, messages:scene.messages, latest };
  const restored = restoreScene(world, story.id, story.character_id, story.place_id, journal, initial, overlay);
  return {
    story,
    revision,
    messages: scene.messages,
    latest,
    changes: latest ? chipsFromEntry(latest, restored.snapshot, story.character_id, story.id) : [],
    storyLog: storyLogFromJournal(journal, restored.snapshot, story.character_id, story.id),
    playRecords: playRecordsFromSnapshot(restored.snapshot, story.id),
    journalView: journalViewFromCampaign(restored.snapshot, journal, scene.messages, story.id, story.character_id),
    sheet: sheetFromCampaign(restored.snapshot, story.character_id),
    checks: latest?.checks ?? [],
  };
}

function sheetFromCampaign(snapshot: import("@/engine/types").EngineSnapshot, actorId: string) {
  const campaign = snapshot.campaigns[0];
  const actor = snapshot.entities.find((item) => item.id === actorId);
  if (!campaign || !actor) return undefined;
  return {
    name: actor.name,
    health: formatHealth(healthOf(campaign, actorId)),
    injuries: campaign.injuries?.[actorId] ?? [],
    effects: campaign.effects?.[actorId] ?? [],
    skills: formatSkills(skillsOf(actor, campaign.skillCatalog), 6),
    marks: campaign.resources[actorId]?.marks ?? 0,
    items: inventoryOf(campaign, actorId).map((item) => {
      const record = snapshot.entities.find((entity) => entity.id === item.itemId);
      return {
        name: record?.name ?? item.name,
        quantity: item.quantity ?? 1,
        equipped: Boolean(item.equipped),
        description: item.description || (typeof record?.fields.summary === "string" ? record.fields.summary : "") || "",
      };
    }),
    carrying: formatInventory(inventoryOf(campaign, actorId).map((item) => ({
      ...item,
      name: snapshot.entities.find((entity) => entity.id === item.itemId)?.name ?? item.name,
    }))),
  };
}

function journalViewFromCampaign(
  snapshot: import("@/engine/types").EngineSnapshot,
  journal: import("@/story/journal").JournalEntry[],
  messages: import("@/storage/types").StoryMessage[],
  storyId: string,
  actorId: string,
) {
  const campaign = snapshot.campaigns[0];
  const nameOf = (id: string) => snapshot.entities.find((item) => item.id === id)?.name ?? "someone";
  let chapters: { number: number; title: string; synopsis: string; summary: string }[] = [];
  let arcSummary = "";
  try {
    const archive = buildArchive(storyId, actorId, journal, messages);
    chapters = archive.layered.chapters.map((chapter) => ({
      number: chapter.number,
      title: chapter.title,
      synopsis: chapter.synopsis,
      summary: chapter.summary,
    }));
    arcSummary = archive.layered.arcSummary;
  } catch {
    chapters = [];
  }
  return {
    threads: (campaign?.threads ?? []).map((thread) => ({
      id: thread.id,
      title: thread.title,
      kind: thread.kind,
      status: thread.status,
      summary: thread.summary,
    })),
    promises: (campaign?.promises ?? []).map((promise) => ({
      id: promise.id,
      from: nameOf(promise.fromId),
      to: nameOf(promise.toId),
      what: promise.what,
      due: promise.dueLabel || (promise.dueDay ? `Day ${promise.dueDay}` : ""),
      status: promise.status,
      overdue: promiseIsOverdue(promise, campaign?.calendarDay ?? 1),
    })),
    chapters,
    arcSummary,
    world: worldJournal(snapshot, actorId),
  };
}

function worldJournal(snapshot: import("@/engine/types").EngineSnapshot, actorId: string) {
  const campaign = snapshot.campaigns[0];
  if (!campaign) return { factions: [], news: [], projects: [] };
  const factions = listFactions({
    id: snapshot.worldId,
    name: snapshot.worldName,
    summary: snapshot.worldSummary,
    types: snapshot.types,
    files: snapshot.entities.filter((entity) => entity.layer === "world").map((entity) => ({
      id: entity.id,
      slug: entity.slug,
      typeId: entity.typeId,
      name: entity.name,
      values: entity.fields,
    })),
  });
  const known = knowledgeFor(snapshot, campaign.id, actorId);
  const news = (campaign.newsQueue ?? []).filter((item) =>
    known.some((record) => record.statement.includes(item.text) || record.statement.includes(item.text.slice(0, 28))),
  ).slice(-8).reverse();
  return {
    factions: factions.map((faction) => {
      const attitude = campaign.factions[faction.id]?.attitudeToPlayer ?? faction.attitudePlayer;
      return {
        id: faction.id,
        name: faction.name,
        attitude,
        standing: attitudeLabel(attitude),
        meter: attitudeMeter(attitude),
      };
    }),
    news: news.map((item) => ({ id: item.id, day: item.day, text: item.text })),
    projects: factions.flatMap((faction) =>
      (campaign.factions[faction.id]?.projects ?? faction.projects.map((project) => ({ ...project, status: "active" as const })))
        .filter((project) => project.visible && project.status === "active")
        .map((project) => ({
          id: project.id,
          faction: faction.name,
          title: project.title,
          progress: project.progress,
        })),
    ),
  };
}