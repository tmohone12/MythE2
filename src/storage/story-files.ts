import { createGM } from "@/engine/gm";
import { buildArchive } from "@/story/archive";
import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { startScene, type InitialState, restoreScene, type JournalEntry } from "@/story/journal";
import { changeLabel, changeTarget, STORY_CHANGE_CAPS, type PlayRecordOverlay } from "@/engine/story-changes";
import type { ChangeChip, PlayRecordView, StoryLogTurn } from "./types";
import { isActionMode } from "@/story/actions";
import { decideSceneWrite, journalForScene, lastMessageId, sameMessages, sameStoryCore, sameJournal, SceneConflictError } from "./scene";
import type { StoryRecord, StoryMessage } from "./types";
import type { World } from "@/world/types";

export interface StoryIO {
  read(path:string):Promise<string|null>;
  write(path:string,text:string):void;
  append(path:string,entry:unknown):void;
}
export interface StoredScene { story: StoryRecord; messages: StoryMessage[] }
export function fileId(id: string) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id)) throw new Error("Invalid file ID.");
  return id;
}

export const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
export async function catalog(tx: StoryIO): Promise<StoryRecord[]> {
  const raw = await tx.read("stories/index.json");
  if (raw === null) return [];
  const stories = JSON.parse(raw);
  if (!Array.isArray(stories)) throw new Error("Invalid story catalog.");
  return stories;
}

// Only the changed suffix is appended. Keeping the prefix makes Undo a new record, not a truncation.
interface Revision {
  id: string;
  storyId: string;
  revision: number;
  at: string;
  keepMessages: number;
  keepTurns: number;
  messages: StoryMessage[];
  entries: JournalEntry[];
  retry?: Pick<JournalEntry, "replyId" | "receipt">;
  request?: string;
  kind: "start" | "turn" | "undo" | "retry" | "world_clock";
}

export async function loadCampaign(tx: StoryIO, id: string) {
  const dir = `stories/${fileId(id)}`;
  const raw = await tx.read(`${dir}/state.json`);
  const log = await tx.read(`${dir}/turns.jsonl`);
  if (raw === null && log === null) return null;
  if (!raw || !log?.endsWith("\n")) throw new Error("Incomplete story files.");
  const seed = await tx.read(`${dir}/initial.json`);
  if (!seed) throw new Error("Missing starting state.");
  const initial: InitialState = JSON.parse(seed);
  const state = JSON.parse(raw);
  const messages: StoryMessage[] = [];
  const journal: JournalEntry[] = [];
  let revision = 0;
  const requests = new Map<string, string>();
  for (const line of log.slice(0, -1).split("\n")) {
    const row: Revision = JSON.parse(line);
    if (row.storyId !== id || row.revision !== ++revision || !Number.isInteger(row.keepMessages) ||
        row.keepMessages < 0 || row.keepMessages > messages.length || !Number.isInteger(row.keepTurns) ||
        row.keepTurns < 0 || row.keepTurns > journal.length) throw new Error("Invalid story log.");
    if (requests.has(row.id)) throw new Error("Duplicate revision ID.");
    requests.set(row.id, row.request ?? "");
    messages.length = row.keepMessages;
    journal.length = row.keepTurns;
    messages.push(...row.messages);
    journal.push(...row.entries);
    if (row.retry) {
      const last = journal.at(-1);
      if (!last) throw new Error("Retry without a turn.");
      last.replyId = row.retry.replyId;
      if (row.retry.receipt) last.receipt = row.retry.receipt;
    }
  }
  if (state.story.id !== id || state.revision !== revision || state.lastMessageId !== lastMessageId(messages)) {
    throw new Error("Story state and history disagree.");
  }
  for (const message of messages) {
    if (message.role !== "narrator") continue;
    const chapter = await tx.read(`${dir}/chapters/${fileId(message.id)}.md`);
    if (!chapter?.trim()) throw new Error("Missing chapter text.");
    message.content = chapter;
  }
  const overlay = await readPlayOverlay(tx, id);
  return { scene: { story: { ...state.story, journal } as StoryRecord, messages }, revision, requests, initial, overlay };
}

export async function readPlayOverlay(tx: StoryIO, id: string): Promise<PlayRecordOverlay> {
  const raw = await tx.read(`stories/${fileId(id)}/play-records.json`);
  if (!raw) return { edits: {}, deleted: [] };
  const parsed = JSON.parse(raw) as PlayRecordOverlay;
  return {
    edits: parsed.edits && typeof parsed.edits === "object" ? parsed.edits : {},
    deleted: Array.isArray(parsed.deleted) ? parsed.deleted.filter((item) => typeof item === "string") : [],
  };
}

export function chipsFromEntry(entry: JournalEntry, snapshot: import("@/engine/types").EngineSnapshot, actorId: string, storyId: string): ChangeChip[] {
  const created = new Set(snapshot.campaigns[0]?.createdIds ?? []);
  const worldSummaries = new Set(entry.events.filter((event) => event.kind === "world_event").map((event) => String(event.payload.summary ?? "")));
  return entry.events
    .filter((event) => ["create_character", "create_place", "move", "set_status", "set_relationship", "set_knowledge", "gain_item", "lose_item", "equip_item", "set_condition", "record_check", "update_entity", "open_thread", "update_thread", "resolve_thread", "record_promise", "resolve_promise", "queue_news", "world_event"].includes(event.kind))
    .filter((event) => event.kind !== "queue_news" || !worldSummaries.has(String((event.payload.item as { text?: string } | undefined)?.text ?? "")))
    .map((event) => {
      const change = event.payload as unknown as import("@/engine/types").ProposedChange;
      const target = changeTarget(change);
      const record = target ? snapshot.entities.find((item) => item.id === target.id) : undefined;
      const threadOrPromise = ["open_thread", "update_thread", "resolve_thread", "record_promise", "resolve_promise"].includes(event.kind);
      const deleted = Boolean(target?.id && !record && !threadOrPromise);
      const slug = record?.slug ?? target?.slug ?? null;
      const type = snapshot.types.find((item) => item.id === record?.typeId);
      let href: string | null = null;
      if (!deleted && slug && record && created.has(record.id)) href = `/play/${storyId}/records/${slug}`;
      else if (!deleted && slug && type?.designation === "character") href = `/characters/${slug}`;
      else if (!deleted && slug && type?.designation === "place") href = `/places/${slug}`;
      else if (!deleted && slug) href = `/files/${slug}`;
      const label = changeLabel(change, snapshot, actorId);
      return {
        label: deleted ? `${label} (deleted)` : label,
        recordId: target?.id ?? null,
        slug,
        href,
      };
    });
}

export function storyLogFromJournal(journal: JournalEntry[], snapshot: import("@/engine/types").EngineSnapshot, actorId: string, storyId: string): StoryLogTurn[] {
  return journal.map((entry) => ({
    turnId: entry.turn.id,
    replyId: entry.replyId,
    at: entry.turn.createdAt,
    changes: chipsFromEntry(entry, snapshot, actorId, storyId),
  })).filter((turn) => turn.changes.length > 0);
}

export function playRecordsFromSnapshot(snapshot: import("@/engine/types").EngineSnapshot, storyId: string): PlayRecordView[] {
  const created = new Set(snapshot.campaigns[0]?.createdIds ?? []);
  return snapshot.entities.filter((entity) => created.has(entity.id)).map((entity) => ({
    id: entity.id,
    slug: entity.slug,
    name: entity.name,
    typeId: entity.typeId,
    storyId,
    createdByNarrator: true as const,
    values: structuredClone(entity.fields),
  }));
}

export async function readScene(tx: StoryIO, id: string): Promise<StoredScene | null> {
  return (await loadCampaign(tx, id))?.scene ?? null;
}

function prefix<T>(left:T[], right:T[]) {
  let i = 0;
  while (i < left.length && i < right.length && isDeepStrictEqual(left[i], right[i])) i++;
  return i;
}

export async function saveSceneFiles(tx: StoryIO, world: World, story: StoryRecord, messages: StoryMessage[], expected: string | null, request?: { id: string; fingerprint: string }, authored?: InitialState) {
  const dir = `stories/${fileId(story.id)}`;
  const previous = await loadCampaign(tx, story.id);
  const existing = previous?.scene.story ?? null;
  const old = previous?.scene.messages ?? [];
  const journal = journalForScene(story, existing);
  if (decideSceneWrite(story, journal, messages, expected, existing, old) === "duplicate") return;
  if (existing && existing.character_id !== story.character_id) throw new SceneConflictError();
  if (existing && sameStoryCore(story, existing) && sameMessages(messages, old) && sameJournal(journal, existing.journal)) return;
  const ids = new Set<string>();
  for (const message of messages) {
    if (ids.has(fileId(message.id)) || !["player", "narrator"].includes(message.role) ||
        typeof message.content !== "string" || !message.content.trim() || message.content.length > 8000 ||
        (message.action_mode !== null && !isActionMode(message.action_mode))) throw new Error("Invalid message.");
    ids.add(message.id);
  }
  let initial = previous?.initial;
  if (!initial) {
    if (authored) {
      restoreScene(world, story.id, story.character_id, story.place_id, journal, authored, previous?.overlay);
      initial = authored;
    } else {
      const seed = startScene(world,story.id,story.character_id,journal[0]?.origin ?? story.place_id).snapshot;
      initial = {campaign:seed.campaigns[0],scene:seed.scenes[0],knowledge:seed.knowledge};
    }
    tx.write(`${dir}/initial.json`,json(initial));
  }
  const overlay = previous?.overlay ?? { edits: {}, deleted: [] };
  const { snapshot } = restoreScene(world, story.id, story.character_id, story.place_id, journal, initial, overlay);
  const [campaign] = snapshot.campaigns;
  const [scene] = snapshot.scenes;
  if (story.place_id !== null && scene.locationId !== story.place_id) throw new Error("Location differs from ledger.");
  const actor = world.files.find(item => item.id === story.character_id)!;
  if (!Number.isFinite(Date.parse(story.updated_at))) throw new Error("Invalid story timestamp.");
  const summary: StoryRecord = { id: story.id, character_id: actor.id, character_name: actor.name,
    character_slug: actor.slug, place_id: scene.locationId, updated_at: story.updated_at };
  const keepMessages = prefix(old, messages);
  const earlier = existing?.journal ?? [];
  const retry = earlier.length > 0 && earlier.length === journal.length && journal.at(-1)?.replyId !== earlier.at(-1)?.replyId;
  const undo = earlier.length === journal.length + 1;
  const keepTurns = prefix(earlier, journal);
  const last = journal.at(-1);
  if (retry && last) {
    if (keepTurns !== earlier.length - 1 || keepMessages !== old.length - 1 || messages.length !== old.length ||
        !isDeepStrictEqual(last.turn, earlier.at(-1)?.turn) || !isDeepStrictEqual(last.events, earlier.at(-1)?.events)) throw new SceneConflictError();
  } else if (undo) {
    if (keepTurns !== journal.length || keepMessages !== messages.length) throw new SceneConflictError();
  } else if (last) {
    if (keepTurns !== earlier.length || journal.length !== earlier.length + 1 || keepMessages !== old.length) throw new SceneConflictError();
    const action = messages.at(-2);
    const mechanical = last.events.filter((event) =>
      (event.kind === "move" && event.payload.entityId === actor.id) ||
      event.kind === "transfer" ||
      event.kind === "advance_calendar" ||
      event.kind === "advance_time");
    const playerMoves = mechanical.filter(event => event.kind === "move" && event.payload.entityId === actor.id);
    const tools = last.receipt?.tools ?? [];
    const travelOnly = mechanical.length > 0 && mechanical.every(event =>
      (event.kind === "move" && event.payload.entityId === actor.id) ||
      event.kind === "advance_calendar" ||
      event.kind === "advance_time");
    const narratorTravel = !!action && action.role === "player" && isActionMode(action.action_mode)
      && messages.length === old.length + 2
      && playerMoves.length > 0
      && playerMoves.length <= STORY_CHANGE_CAPS.move
      && travelOnly
      && tools.some(tool => tool === "move_character" || tool === "update");
    // The GM move tool may relocate the player in Do, Say, or Story. Do-mode shortcuts still match run_rule.
    if (mechanical.length && !narratorTravel) {
      if (!action || action.role !== "player" || action.action_mode !== "do" || messages.length !== old.length + 2) throw new SceneConflictError();
      const before = restoreScene(world, story.id, actor.id, last.origin, earlier, initial, overlay);
      const gm = createGM(before, campaign.id, actor.id);
      const rules = gm.run_rule(action.content.replace(/^You /, ""));
      if (!isDeepStrictEqual(rules, mechanical.map(event => event.payload))) throw new SceneConflictError();
    } else if (narratorTravel && action?.action_mode === "do" && tools.includes("run_rule") && !tools.includes("move_character")) {
      const before = restoreScene(world, story.id, actor.id, last.origin, earlier, initial, overlay);
      const gm = createGM(before, campaign.id, actor.id);
      const rules = gm.run_rule(action.content.replace(/^You /, ""));
      if (!isDeepStrictEqual(rules, mechanical.map(event => event.payload))) throw new SceneConflictError();
    }
  }
  if (last && (last.replyId !== messages.at(-1)?.id || messages.at(-1)?.role !== "narrator")) throw new SceneConflictError();
  const revision = (previous?.revision ?? 0) + 1;
  const row: Revision = { id: request?.id ?? randomUUID(), request: request?.fingerprint,
    kind: retry ? "retry" : undo ? "undo" : last ? "turn" : "start",
    storyId: story.id, revision, at: story.updated_at, keepMessages,
    keepTurns: retry ? earlier.length : keepTurns, messages: messages.slice(keepMessages),
    entries: retry ? [] : journal.slice(keepTurns),
    retry: retry && last ? { replyId: last.replyId, receipt: last.receipt } : undefined };
  for (const message of row.messages) {
    if (message.role !== "narrator") continue;
    const path = `${dir}/chapters/${message.id}.md`;
    if (await tx.read(path) !== null) throw new SceneConflictError("Chapter ID already exists.");
    tx.write(path, message.content);
  }
  tx.append(`${dir}/turns.jsonl`, row);
  const archive = buildArchive(story.id, actor.id, journal, messages);
  for (const [name, text] of [["chapters", archive.chaptersMarkdown], ["arcs", archive.arcsMarkdown]]) {
    const path = `${dir}/memory/${name}.md`;
    if (await tx.read(path) !== text) tx.write(path, text);
  }
  const summaryPath = `${dir}/memory/summaries.json`;
  const summaryText = json({
    chapters: archive.layered.chapters,
    arcs: archive.layered.arcs,
    arcSummary: archive.layered.arcSummary,
  });
  if (await tx.read(summaryPath) !== summaryText) tx.write(summaryPath, summaryText);
  tx.write(`${dir}/state.json`, json({ revision, lastMessageId: lastMessageId(messages), story: summary,
    campaign, scene, knowledge: snapshot.knowledge }));
  if (undo && existing?.journal?.at(-1)) {
    tx.append(`${dir}/changes.jsonl`, {
      turnId: existing.journal.at(-1)!.turn.id,
      replyId: existing.journal.at(-1)!.replyId,
      at: story.updated_at,
      reverted: true,
      changes: chipsFromEntry(existing.journal.at(-1)!, snapshot, actor.id, story.id),
    });
  } else if (last && !retry) {
    tx.append(`${dir}/changes.jsonl`, {
      turnId: last.turn.id,
      replyId: last.replyId,
      at: story.updated_at,
      reverted: false,
      changes: chipsFromEntry(last, snapshot, actor.id, story.id),
    });
  }
  const list = await catalog(tx);
  tx.write("stories/index.json", json([summary, ...list.filter(item => item.id !== story.id)]));
}

export async function saveWorldClock(tx: StoryIO, world: World, story: StoryRecord, messages: StoryMessage[], entry: JournalEntry) {
  const dir = `stories/${fileId(story.id)}`;
  const previous = await loadCampaign(tx, story.id);
  if (!previous) throw new SceneConflictError();
  const journal = [...(previous.scene.story.journal ?? [])];
  const last = journal.at(-1);
  if (!last || last.turn.id !== entry.turn.id) throw new SceneConflictError();
  if (last.events.some(event => event.kind === "record_sim_tick")) return previous;
  journal[journal.length - 1] = entry;
  const initial = previous.initial;
  const { snapshot } = restoreScene(world, story.id, story.character_id, story.place_id, journal, initial, previous.overlay);
  const [campaign] = snapshot.campaigns;
  const [scene] = snapshot.scenes;
  const revision = previous.revision + 1;
  const row: Revision = {
    id: randomUUID(),
    kind: "world_clock",
    storyId: story.id,
    revision,
    at: story.updated_at,
    keepMessages: messages.length,
    keepTurns: journal.length - 1,
    messages: [],
    entries: [entry],
  };
  tx.append(`${dir}/turns.jsonl`, row);
  tx.write(`${dir}/state.json`, json({ revision, lastMessageId: lastMessageId(messages), story: {
    id: story.id, character_id: story.character_id, character_name: story.character_name,
    character_slug: story.character_slug, place_id: scene.locationId, updated_at: story.updated_at,
  }, campaign, scene, knowledge: snapshot.knowledge }));
  return { ...previous, revision, scene: { story: { ...previous.scene.story, journal }, messages } };
}