import {
  EngineError,
  type CampaignState,
  type EngineRecord,
  type Entity,
  type LedgerEvent,
  type SceneState,
} from "@/engine/types";
import type { StoryMessage } from "@/storage/types";
import { completeSentences } from "./text";

export const MAX_RECENT_CHARS = 6000;
export const MAX_RECENT_MESSAGES = 8;
export const MAX_SUMMARY_CHARS = 1600;
export const MAX_MEMORIES_CHARS = 1600;
export const MAX_MEMORY_ITEMS = 8;

const PUBLIC_MECHANIC_KINDS = new Set(["transfer", "advance_calendar", "move"]);

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "about", "what",
  "when", "where", "who", "whom", "will", "would", "should", "could", "have",
  "has", "had", "been", "are", "was", "were", "you", "your", "they", "them",
  "their", "his", "her", "its", "not", "but", "all", "any", "can", "did",
  "does", "done", "how", "out", "she", "him", "too", "use", "via", "tell",
  "show", "give", "make", "doing", "there", "here", "then",
]);

export interface ContinuityContext {
  summary: string;
  chapter: string;
  recent: StoryMessage[];
  memories: string;
  sources: string[];
  omitted: number;
  omittedDetails: string[];
}

interface Scope {
  snapshot: EngineRecord["snapshot"];
  campaign: CampaignState;
  scene: SceneState;
  actor: Entity;
  entityById: Map<string, Entity>;
  typeById: Map<string, EngineRecord["snapshot"]["types"][number]>;
  isVisible: (entity: Entity) => boolean;
}

interface PublicMechanic {
  id: string;
  event: LedgerEvent;
  description: string;
  sequence: number;
}

interface MemoryCandidate {
  id: string;
  kind: "dialogue" | "event";
  authority: number;
  recency: number;
  score: number;
  line: string;
  messageIndex: number | null;
}

function tokensOf(text: string): Set<string> {
  const result = new Set<string>();
  const matches = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  for (const word of matches) {
    if (word.length >= 2 && !STOP_WORDS.has(word)) result.add(word);
  }
  return result;
}

function normalizedPhrase(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function queryScore(text: string, queryTokens: Set<string>, phrase: string): number {
  if (queryTokens.size === 0 && phrase.length < 3) return 0;
  const haystack = text.toLowerCase();
  const haystackTokens = tokensOf(text);
  let score = 0;
  for (const token of queryTokens) {
    if (haystackTokens.has(token)) score += 12;
  }
  if (phrase.length >= 3 && haystack.includes(phrase)) score += 36;
  return score;
}

function validateScope(record: EngineRecord, campaignId: string, actorId: string): Scope {
  const snapshot = record?.snapshot;
  if (!snapshot) throw new EngineError("There is no engine snapshot to compile.");

  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) throw new EngineError("That campaign does not exist.");
  if (campaign.worldId && campaign.worldId !== snapshot.worldId) {
    throw new EngineError("That campaign belongs to another world.");
  }

  const campaignScenes = snapshot.scenes.filter((item) => item.campaignId === campaignId);
  if (campaignScenes.length === 0) throw new EngineError("That campaign has no active scene.");

  const actor = snapshot.entities.find((item) => item.id === actorId);
  if (!actor) throw new EngineError("That actor does not exist.");

  const entityById = new Map(snapshot.entities.map((item) => [item.id, item]));
  const typeById = new Map(snapshot.types.map((item) => [item.id, item]));

  const scene =
    campaignScenes.find((item) => item.participantIds.includes(actorId)) ??
    (campaignScenes.length === 1 ? campaignScenes[0] : null);
  if (!scene) throw new EngineError("The actor is not in an active scene for this campaign.");
  if (scene.campaignId !== campaignId) throw new EngineError("The active scene belongs to another campaign.");

  const sceneIsVisible = (entity: Entity): boolean => {
    if (entity.layer === "world") return entity.campaignId === null && entity.sceneId === null;
    if (entity.layer === "campaign") return entity.campaignId === campaignId;
    if (entity.layer === "scene") return entity.campaignId === campaignId && entity.sceneId === scene.id;
    return false;
  };

  const location = entityById.get(scene.locationId);
  if (!location) throw new EngineError("The active scene location does not exist.");
  if (typeById.get(location.typeId)?.designation !== "place") {
    throw new EngineError("The active scene must take place in a real place.");
  }
  if (!sceneIsVisible(location)) throw new EngineError("The active scene location belongs to another campaign.");

  const isCharacter = (entity: Entity): boolean =>
    typeById.get(entity.typeId)?.designation === "character";
  if (!isCharacter(actor)) throw new EngineError("That actor is not a playable character.");
  if (!sceneIsVisible(actor)) throw new EngineError("That actor belongs to another campaign.");

  for (const participantId of scene.participantIds) {
    const participant = entityById.get(participantId);
    if (!participant) throw new EngineError("The active scene has a missing participant.");
    if (!isCharacter(participant)) throw new EngineError("The active scene has a non-character participant.");
    if (!sceneIsVisible(participant)) {
      throw new EngineError("The active scene participant belongs to another campaign.");
    }
  }
  if (!scene.participantIds.includes(actorId)) {
    throw new EngineError("That actor is not an active participant in the scene.");
  }

  return { snapshot, campaign, scene, actor, entityById, typeById, isVisible: sceneIsVisible };
}

function copyMessage(message: StoryMessage): StoryMessage {
  return { ...message };
}

function speaker(message: StoryMessage): string {
  return message.role === "player" ? "Player" : "Narrator";
}

function selectRecent(messages: StoryMessage[]): { recent: StoryMessage[]; indices: Set<number> } {
  if (messages.length === 0) return { recent: [], indices: new Set<number>() };

  const indices = new Set<number>();
  let used = 0;

  const add = (index: number, force = false): void => {
    if (index < 0 || index >= messages.length || indices.has(index)) return;
    if (!force && indices.size >= MAX_RECENT_MESSAGES) return;
    const length = messages[index].content.length;
    if (!force && used + length > MAX_RECENT_CHARS) return;
    indices.add(index);
    used += length;
  };

  add(messages.length - 1, true);
  let latestAction = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "player") {
      latestAction = index;
      break;
    }
  }
  if (latestAction >= 0) add(latestAction, true);

  for (let index = messages.length - 1; index >= 0; index -= 1) add(index);

  const ordered = Array.from(indices).sort((left, right) => left - right);
  return { recent: ordered.map((index) => copyMessage(messages[index])), indices };
}

function latestChapterBoundary(
  mechanics: PublicMechanic[],
  messages: StoryMessage[],
  replies: ReadonlyMap<string, string>,
): number {
  const messageIndexById = new Map<string, number>();
  for (let index = 0; index < messages.length; index += 1) {
    messageIndexById.set(messages[index].id, index);
  }
  for (let index = mechanics.length - 1; index >= 0; index -= 1) {
    const mechanic = mechanics[index];
    if (mechanic.event.kind !== "move") continue;
    const replyId = replies.get(mechanic.event.turnId) ?? mechanic.event.turnId;
    const messageIndex = messageIndexById.get(replyId);
    if (messageIndex !== undefined && messages[messageIndex].role === "narrator") {
      return messageIndex;
    }
  }
  return 0;
}

function buildSummary(
  messages: StoryMessage[],
  chapterStart: number,
  recent: Set<number>,
): { summary: string; indices: Set<number> } {
  const older: number[] = [];
  for (let index = 0; index < messages.length; index += 1) {
    if (!recent.has(index)) older.push(index);
  }
  if (older.length === 0) return { summary: "", indices: new Set<number>() };

  const lines = ["These notes are recollection, not canon. Authoritative state wins if they disagree."];
  const indices = new Set<number>();
  let used = lines[0].length;
  for (let position = older.length - 1; position >= 0; position -= 1) {
    const index = older[position];
    const prefix = index < chapterStart ? "Earlier chapter" : "Earlier in this chapter";
    const line = `- ${prefix}, ${speaker(messages[index])}: ${completeSentences(messages[index].content, 220)}`;
    if (used + line.length + 1 > MAX_SUMMARY_CHARS) continue;
    lines.push(line);
    indices.add(index);
    used += line.length + 1;
  }
  if (indices.size === 0) return { summary: "", indices };
  const body = [lines[0], ...older.filter((index) => indices.has(index)).map((index) => {
    const prefix = index < chapterStart ? "Earlier chapter" : "Earlier in this chapter";
    return `- ${prefix}, ${speaker(messages[index])}: ${completeSentences(messages[index].content, 220)}`;
  })];
  return { summary: body.join("\n"), indices };
}

function describePublicMechanic(event: LedgerEvent, campaignId: string, scope: Scope): string | null {
  if (event.campaignId !== campaignId) return null;
  if (!PUBLIC_MECHANIC_KINDS.has(event.kind)) return null;
  const payload = event.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;

  if (event.kind === "transfer") {
    const { fromId, toId, resource, amount } = payload;
    if (typeof fromId !== "string" || typeof toId !== "string" || typeof resource !== "string") return null;
    if (typeof amount !== "number" || !Number.isFinite(amount)) return null;
    const from = scope.entityById.get(fromId);
    const to = scope.entityById.get(toId);
    if (!from || !to || !scope.isVisible(from) || !scope.isVisible(to)) return null;
    return `${from.name} paid ${amount} ${resource} to ${to.name}.`;
  }

  if (event.kind === "move") {
    const { entityId, locationId } = payload;
    if (typeof entityId !== "string" || typeof locationId !== "string") return null;
    const traveler = scope.entityById.get(entityId);
    const place = scope.entityById.get(locationId);
    if (!traveler || !place || !scope.isVisible(traveler) || !scope.isVisible(place)) return null;
    return `${traveler.name} traveled to ${place.name}.`;
  }

  if (event.kind === "advance_calendar") {
    const { days } = payload;
    if (typeof days !== "number" || !Number.isFinite(days)) return null;
    return `The calendar advanced by ${days} ${days === 1 ? "day" : "days"}.`;
  }

  return null;
}

function publicMechanics(record: EngineRecord, campaignId: string, scope: Scope): PublicMechanic[] {
  const events = record.events ?? [];
  const result: PublicMechanic[] = [];
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    const description = describePublicMechanic(event, campaignId, scope);
    if (!description) continue;
    result.push({ id: event.id, event, description, sequence: index });
  }
  return result;
}

function buildMemories(
  messages: StoryMessage[],
  mechanics: PublicMechanic[],
  queryTokens: Set<string>,
  phrase: string,
  activeQuery: boolean,
  excluded: Set<number>,
): {
  memories: string;
  messageIndices: Set<number>;
  eventIds: Set<string>;
  eligibleEventIds: Set<string>;
} {
  const candidates: MemoryCandidate[] = [];
  const eligibleEventIds = new Set<string>();

  for (let index = 0; index < messages.length; index += 1) {
    if (excluded.has(index)) continue;
    const message = messages[index];
    const score = activeQuery ? queryScore(message.content, queryTokens, phrase) : 0;
    if (activeQuery && score <= 0) continue;
    candidates.push({
      id: message.id,
      kind: "dialogue",
      authority: message.role === "narrator" ? 2 : 1,
      recency: index,
      score,
      line: `- ${speaker(message)}: ${completeSentences(message.content, 240)}`,
      messageIndex: index,
    });
  }

  for (const mechanic of mechanics) {
    const score = activeQuery ? queryScore(mechanic.description, queryTokens, phrase) : 0;
    eligibleEventIds.add(mechanic.id);
    candidates.push({
      id: mechanic.id,
      kind: "event",
      authority: 3,
      recency: mechanic.sequence,
      score,
      line: `- Event: ${completeSentences(mechanic.description, 240)}`,
      messageIndex: null,
    });
  }

  candidates.sort(
    (left, right) =>
      right.score - left.score ||
      right.authority - left.authority ||
      right.recency - left.recency ||
      (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
  );

  if (candidates.length === 0) {
    return { memories: "", messageIndices: new Set(), eventIds: new Set(), eligibleEventIds };
  }

  const selected: MemoryCandidate[] = [];
  let used = 0;
  for (const candidate of candidates) {
    if (selected.length >= MAX_MEMORY_ITEMS) break;
    if (used + candidate.line.length + 1 > MAX_MEMORIES_CHARS) continue;
    selected.push(candidate);
    used += candidate.line.length + 1;
  }

  if (selected.length === 0) {
    return { memories: "", messageIndices: new Set(), eventIds: new Set(), eligibleEventIds };
  }

  const messageIndices = new Set<number>();
  const eventIds = new Set<string>();
  for (const candidate of selected) {
    if (candidate.kind === "event") eventIds.add(candidate.id);
    else if (candidate.messageIndex !== null) messageIndices.add(candidate.messageIndex);
  }

  return {
    memories: selected.map((candidate) => candidate.line).join("\n"),
    messageIndices,
    eventIds,
    eligibleEventIds,
  };
}

export function formatRecentDialogue(messages: StoryMessage[]): string {
  if (messages.length === 0) return "";
  return messages.map((message) => `${speaker(message)}: ${message.content}`).join("\n\n");
}

export function compileContinuity(
  record: EngineRecord,
  campaignId: string,
  actorId: string,
  history: StoryMessage[],
  query: string,
  replies: ReadonlyMap<string, string> = new Map(),
): ContinuityContext {
  const scope = validateScope(record, campaignId, actorId);
  const messages = Array.isArray(history)
    ? history
        .filter(
          (item): item is StoryMessage =>
            !!item &&
            typeof item.id === "string" &&
            typeof item.content === "string" &&
            (item.role === "player" || item.role === "narrator"),
        )
        .map(copyMessage)
    : [];

  const mechanics = publicMechanics(record, campaignId, scope);
  const chapterStart = latestChapterBoundary(mechanics, messages, replies);
  const recentResult = selectRecent(messages);
  const summaryResult = buildSummary(messages, chapterStart, recentResult.indices);

  const rawQuery = typeof query === "string" ? query : "";
  const queryTokens = tokensOf(rawQuery);
  const phrase = normalizedPhrase(rawQuery);
  const activeQuery = queryTokens.size > 0 || phrase.length >= 3;
  const excluded = new Set<number>([...recentResult.indices, ...summaryResult.indices]);
  const memoryResult = buildMemories(messages, mechanics, queryTokens, phrase, activeQuery, excluded);

  const deliveredMessages = new Set<number>();
  for (const index of recentResult.indices) deliveredMessages.add(index);
  for (const index of summaryResult.indices) deliveredMessages.add(index);
  for (const index of memoryResult.messageIndices) deliveredMessages.add(index);

  const omittedDetails: string[] = [];
  let omitted = 0;
  for (let index = 0; index < messages.length; index += 1) {
    if (!deliveredMessages.has(index)) {
      omitted += 1;
      omittedDetails.push(`dialogue:${messages[index].id}`);
    }
  }
  for (const id of memoryResult.eligibleEventIds) {
    if (!memoryResult.eventIds.has(id)) {
      omitted += 1;
      omittedDetails.push(`event:${id}`);
    }
  }

  const sourceIds = new Set<string>();
  for (const index of deliveredMessages) sourceIds.add(messages[index].id);
  for (const id of memoryResult.eventIds) sourceIds.add(id);

  const chapterMessages = messages.filter((_, index) => index >= chapterStart && recentResult.indices.has(index));

  return {
    summary: summaryResult.summary,
    chapter: formatRecentDialogue(chapterMessages),
    recent: recentResult.recent,
    memories: memoryResult.memories,
    sources: Array.from(sourceIds).sort(),
    omitted,
    omittedDetails,
  };
}
