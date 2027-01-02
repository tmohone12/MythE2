import { GM_INSTRUCTIONS, GM_NATIVE_TOOLS, sceneTools } from "./gm-tools";
import { retrieveMemories } from "./retrieval";
import { formatStorySoFar } from "./summaries";
import { npcMemories } from "./npc-memory";
import { askGM, type Generate } from "./tool-round";
import type { ProposedChange } from "@/engine/types";
import { createGM } from "@/engine/gm";
import { appendTurnChanges, restoreScene, stageChanges, type JournalEntry } from "./journal";
import { canSpeakOrAct, findCloseName } from "@/engine/story-changes";
import { expectedTravelDestination } from "@/engine/travel";
import { compilePrompt, narrationFromStory, type NarrationSettings } from "./prompt";
import { newId } from "@/world/ids";
import { formatPlayerAction, isActionMode, type ActionMode } from "./actions";
import { buildNarratorContext } from "./context";
import {
  aliasHostKeys,
  chosenProvider,
  collectProviderTurn,
  envBaseUrl,
  envModel,
  fillKeys,
  liveTarget,
  logNarratorFailure,
  mergeKeys,
  NarratorError,
  resolveProvider,
  supportsNativeTools,
  type ChatTurn,
  type NarratorKeys,
} from "./providers";
import type { StoryManifest } from "@/authoring/types";
import { streamStandInReply, writeStandInReply } from "./standin";
import type { StoryMessage } from "@/storage/types";
import { getFile, getFileBySlug } from "@/world/lookup";
import type { World } from "@/world/types";

const MAX_PLAYER_CHARS = 2000;

export type TurnKind = "open" | "turn" | "continue" | "retry";

export interface NarratorTurnInput {
  world: World;
  characterId: string;
  characterSlug: string;
  placeId: string | null;
  history: StoryMessage[];
  kind: TurnKind;
  playerText?: string | null;
  mode?: ActionMode;
  provider?: string;
  keys?: Partial<NarratorKeys>;
  model?: string;
  baseUrl?: string;
}

export function cleanPlayerText(value: unknown): string {
  if (typeof value !== "string") throw new NarratorError("Write what you do, then send it.");
  const text = value.trim();
  if (!text) throw new NarratorError("Write what you do, then send it.");
  if (text.length > MAX_PLAYER_CHARS) {
    throw new NarratorError("That action is too long. Shorten it and try again.");
  }
  return text;
}

export function cleanActionMode(value: unknown): ActionMode {
  if (value == null || value === "") return "do";
  if (!isActionMode(value)) throw new NarratorError("Choose Do, Say, or Story.");
  return value;
}

function requestedCompatible(provider: string | undefined, baseUrl?: string): boolean {
  return chosenProvider(provider, baseUrl) === "compatible";
}

interface SceneInput extends NarratorTurnInput {
  archive?: ReturnType<typeof import("./archive").buildArchive>;
  instructions?: string;
  story?: StoryManifest | null;
  narration?: NarrationSettings;
  initial?: import("./journal").InitialState;
  storyId: string;
  replyId: string;
  journal: JournalEntry[];
  overlay?: import("@/engine/story-changes").PlayRecordOverlay;
  messages?: StoryMessage[];
  embeddingVectors?: ReadonlyMap<string, number[]>;
  queryVector?: number[];
}

interface RunLog {
  model?: string;
  toolRound: number;
}

export async function runScene(
  input: SceneInput,
  generate?: Generate,
  onText?: (chunk: string) => void,
) {
  const started = Date.now();
  const log: RunLog = { model: input.model, toolRound: 0 };
  try {
    return await runSceneOnce(input, generate, onText, log);
  } catch (error) {
    logNarratorFailure(error, log.model, Date.now() - started, log.toolRound);
    throw error;
  }
}

async function runSceneOnce(
  input: SceneInput,
  generate: Generate | undefined,
  onText: ((chunk: string) => void) | undefined,
  log: RunLog,
) {
  const started = Date.now();
  const { world, storyId, replyId, journal, kind } = input;
  const character = getFile(world, input.characterId) ?? getFileBySlug(world, input.characterSlug);
  if (!character || character.id !== input.characterId) throw new NarratorError("Story character not found.");
  const actor = character.id;
  const retry = kind === "retry";
  const before = restoreScene(world, storyId, actor, input.placeId, journal, input.initial, input.overlay);
  const campaignId = before.snapshot.campaigns[0].id;
  const gm = createGM(before, campaignId, actor);
  const previous = retry ? journal.at(-1) : undefined;
  const action = kind === "turn" ? cleanPlayerText(input.playerText) : "";
  const mode = cleanActionMode(input.mode);
  const tools: string[] = [];
  const mechanical = !!action && mode === "do";
  const rules = mechanical ? gm.run_rule(action) : [];
  if (mechanical) tools.push("run_rule");
  const changes = rules.length ? gm.update(rules) : [];
  if (changes.length) tools.push("update");
  let { entry, record } = previous ? { entry: { ...previous, replyId }, record: before }
    : stageChanges(before, replyId, actor, changes);
  const query = action || input.history.at(-1)?.content || "";
  const replies = new Map(journal.map(item => [item.turn.id, item.replyId]));
  const relatedNames = [
    getFile(world, actor)?.name,
    record.snapshot.entities.find((item) => item.id === record.snapshot.scenes[0].locationId)?.name,
    ...record.snapshot.scenes[0].participantIds.filter(id => id !== actor)
      .map(id => record.snapshot.entities.find(item => item.id === id)?.name ?? getFile(world, id)?.name),
  ].filter((name): name is string => !!name);
  const recalled = retrieveMemories({
    archived: input.archive?.archived ?? [],
    query: `${query} ${relatedNames.join(" ")}`,
    relatedNames,
    vectors: input.embeddingVectors,
    queryVector: input.queryVector,
  });
  const layered = input.archive?.layered ? formatStorySoFar(input.archive.layered) : "";
  const archiveNotes = [
    layered,
    ...recalled.map(hit => hit.text),
  ].filter(Boolean);
  const memories = npcMemories(record.snapshot, journal, input.messages ?? input.history, actor);
  const sources = new Set<string>();
  for (const hit of recalled) sources.add(hit.id);
  let omitted = input.archive?.archived.filter(m => !sources.has(m.id)).length ?? 0;
  const omittedDetails: string[] = [];
  const campaign = record.snapshot.campaigns[0];
  const marks = campaign.resources[actor].marks;
  const day = campaign.calendarDay;
  let locationId = record.snapshot.scenes[0].locationId;
  const context = buildNarratorContext(world, character, locationId);
  const saved = { model: input.model, baseUrl: input.baseUrl };
  const keys = aliasHostKeys(mergeKeys(fillKeys(input.keys)), input.baseUrl?.trim() || envBaseUrl());
  const compatibleReady = Boolean((input.baseUrl?.trim() || envBaseUrl()) && (input.model?.trim() || envModel()));
  if (!compatibleReady) keys.compatible = requestedCompatible(input.provider, input.baseUrl) ? keys.compatible : "";
  const requested = chosenProvider(input.provider, input.baseUrl);
  const active = resolveProvider(requested, keys);
  if (requested === "compatible" && active === "standin") {
    throw new NarratorError("Set the OpenAI-compatible base URL, key, and model in Settings, or set NARRATOR_BASE_URL, NARRATOR_API_KEY, and NARRATOR_MODEL.");
  }
  const historyPreview = input.history;
  const player = action ? formatPlayerAction(mode, action) : retry ? historyPreview.at(-1)?.content ?? null : null;
  let content = "";
  let calls = 0;
  let model = "standin";
  let historyIds: string[] = [];
  const outcomes = entry.events.map(event => event.payload);
  const expectedMove = !retry && action && (mode === "do" || mode === "story")
    ? expectedTravelDestination(record.snapshot, record.snapshot.scenes[0].locationId, action)
    : null;
  if (active === "standin" && !generate) {
    content = writeStandInReply(context, player, { retry, continued: kind === "continue" });
    if (outcomes.length) content += `\n\nDay ${day} · ${context.place?.name} · ${marks} marks`;
    if (onText) {
      for await (const chunk of streamStandInReply(context, player, { retry, continued: kind === "continue" })) {
        onText(chunk);
      }
      if (outcomes.length) onText(`\n\nDay ${day} · ${context.place?.name} · ${marks} marks`);
    }
    if (!retry) {
      const standInChanges = standInStoryChanges(action, record, locationId);
      if (standInChanges.length) {
        const approved = gm.update(standInChanges);
        const appended = appendTurnChanges(record, entry, approved);
        entry = appended.entry;
        record = appended.record;
        tools.push("introduce_character");
      }
    }
  } else {
    const situational = [
      mode === "say" && action ? "Spoken words only; respond through NPCs without performing a command." : "",
      mode === "story" && action ? "Treat this as story direction, not a mechanical action." : "",
      retry ? "Retell the existing result; no new changes are permitted." : "",
      deadPresentNote(record, actor),
      kind === "continue" ? "Continue without repeating the player's previous action." : "",
      outcomes.length ? `Resolved effects already applied: ${outcomes.map(describeOutcome).join(" ")}` : "No mechanical changes this turn.",
      expectedMove ? `Expected move: the player is traveling to ${expectedMove.name}. Call move_character for the player to that place before narrating arrival.` : "",
    ].filter(Boolean).join(" ");
    const target = active === "standin" ? null : liveTarget(active, keys, saved);
    const nativeTools = Boolean(target && supportsNativeTools(target.provider) && !generate);
    const compiled = compilePrompt({
      record, campaignId, actorId: actor, query, history: input.history, replies,
      instructions: input.instructions ?? GM_INSTRUCTIONS,
      narration: input.narration ?? narrationFromStory(input.story, world.summary),
      situational, toolMode: nativeTools ? "native" : "json", archiveNotes, npcMemories: memories,
    });
    locationId = compiled.locationId;
    historyIds = compiled.recent.map(item => item.id);
    for (const id of compiled.sources) sources.add(id);
    omitted += compiled.omitted;
    omittedDetails.push(...compiled.omittedDetails);
    const messages: ChatTurn[] = [{ role: "system", content: compiled.prompt }];
    const history = compiled.recent;
    if (kind !== "turn" || history.at(-1)?.role !== "player" || history.at(-1)?.content !== player) {
      messages.push({ role: "user", content: kind === "open" ? "Open in the current scene. Let someone speak."
        : kind === "continue" ? "Continue without repeating the last action."
        : retry ? "Write an alternate narration of this same result." : player! });
    } else if (player) {
      messages.push({ role: "user", content: player });
    }
    const view = createGM(record, campaignId, actor);
    const playerEntity = record.snapshot.entities.find((item) => item.id === actor);
    const raceId = typeof playerEntity?.fields.race === "string" ? playerEntity.fields.race : "";
    const cultureId = typeof playerEntity?.fields.culture === "string" ? playerEntity.fields.culture : "";
    const previousChecks = retry ? previous?.checks : undefined;
    const dispatch = sceneTools(gm, view, changes, outcomes, compiled.participants, {
      playerRaceId: raceId,
      playerCultureId: cultureId,
      playerRaceName: record.snapshot.entities.find((item) => item.id === raceId)?.name,
      playerCultureName: record.snapshot.entities.find((item) => item.id === cultureId)?.name,
      mentionedText: `${action} ${input.history.map((item) => item.content).join(" ")}`,
    }, {
      record,
      actorId: actor,
      seed: `${record.snapshot.campaigns[0].simSeed}|${replyId}`,
      enabled: input.story?.checksEnabled !== false && record.snapshot.campaigns[0].checksEnabled !== false,
      reuse: previousChecks,
    });
    model = generate ? "injected" : target?.model ?? "standin";
    log.model = model;
    const reply = await askGM(messages, generate ?? (async (chat, onDelta) => {
      if (!target) throw new NarratorError();
      const turn = await collectProviderTurn(
        target.provider, target.key, chat, target,
        nativeTools ? GM_NATIVE_TOOLS : undefined,
        onDelta,
      );
      if (turn.content.length > 8000) throw new NarratorError("Narration too long to save.");
      return turn;
    }), dispatch.invoke, onText, (round) => { log.toolRound = round; });
    tools.push(...dispatch.calls);
    for (const id of dispatch.sources) sources.add(id);
    omitted += dispatch.omitted;
    if (!retry && dispatch.proposed.length) {
      const appended = appendTurnChanges(record, entry, dispatch.proposed);
      entry = appended.entry;
      record = appended.record;
    }
    content = reply.content;
    calls = reply.calls;
    entry.checks = dispatch.checks.length ? dispatch.checks : previousChecks;
  }
  if (!retry && expectedMove && record.snapshot.scenes[0].locationId !== expectedMove.id) {
    const mover = createGM(record, campaignId, actor);
    const approved = mover.update([{ kind: "move", entityId: actor, locationId: expectedMove.id }]);
    const appended = appendTurnChanges(record, entry, approved);
    entry = appended.entry;
    record = appended.record;
    if (!tools.includes("move_character")) tools.push("move_character");
  }
  if (!content.trim()) throw new NarratorError(undefined, "empty_narration");
  locationId = record.snapshot.scenes[0].locationId;
  entry.receipt = { version: "scene-5", model: generate ? "injected" : model, calls,
    elapsedMs: Date.now() - started, sources: [...sources], omitted, omittedDetails, historyIds,
    tools, proposed: previous ? outcomes as unknown as ProposedChange[] : [...changes, ...entry.events.filter(event => event.kind !== "transfer" && event.kind !== "advance_calendar" && !(event.kind === "move" && event.payload.entityId === actor)).map(event => event.payload as unknown as ProposedChange)], day, marks };
  return { content: content.trim(), entry, locationId };
}

function deadPresentNote(record: ReturnType<typeof restoreScene>, actorId: string): string {
  const campaign = record.snapshot.campaigns[0];
  const dead = record.snapshot.scenes[0].participantIds
    .filter((id) => id !== actorId && !canSpeakOrAct(campaign, id))
    .map((id) => record.snapshot.entities.find((item) => item.id === id)?.name)
    .filter(Boolean);
  return dead.length ? `${dead.join(", ")} ${dead.length === 1 ? "is" : "are"} dead and cannot speak or act.` : "";
}

function standInStoryChanges(
  action: string,
  record: ReturnType<typeof restoreScene>,
  placeId: string,
): ProposedChange[] {
  const match = /(?:introduce|meet|named)\s+([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)?)/.exec(action);
  if (!match) return [];
  const name = match[1].trim();
  if (findCloseName(record.snapshot, name, "character")) return [];
  return [{
    kind: "create_character",
    id: "",
    slug: "",
    name,
    description: `${name} arrives in the current scene.`,
    appearance: `${name} is travel-worn and watchful.`,
    role: "Newcomer",
    placeId,
    persona: "Careful with strangers.",
    voice: "",
    motives: "",
    raceId: "",
    cultureId: "",
    bloodlineIds: [],
  }];
}

function describeOutcome(payload: Record<string, unknown>): string {
  if (payload.kind === "transfer") return `Paid ${String(payload.amount)} ${String(payload.resource)}.`;
  if (payload.kind === "move") return payload.entityId ? "A character moved." : "Travel already resolved.";
  if (payload.kind === "advance_calendar") return `Waited ${String(payload.days)} day(s).`;
  if (payload.kind === "advance_time") return `Time passed: ${String(payload.minutes)} minutes.`;
  if (payload.kind === "record_check" && payload.check && typeof payload.check === "object") {
    return String((payload.check as { label?: string }).label ?? "A check was rolled.");
  }
  if (payload.kind === "update_entity") return "A character's mood or stance changed.";
  return "A mechanical change was applied.";
}

export async function* runNarratorTurn(input: NarratorTurnInput): AsyncGenerator<string> {
  yield (await runScene({ ...input, storyId: newId("story"), replyId: newId("msg"), journal: [] })).content;
}
