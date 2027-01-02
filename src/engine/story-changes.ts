import { slugify, uniqueSlug } from "@/world/ids";
import { EngineError, type CampaignState, type EngineSnapshot, type Entity, type PromiseStatus, type ProposedChange, type ThreadKind } from "./types";

export const CHARACTER_STATUSES = ["alive", "injured", "dead", "missing", "imprisoned"] as const;
export type CharacterStatus = (typeof CHARACTER_STATUSES)[number];

export const RELATIONSHIP_TYPES = [
  "ally",
  "friend",
  "kin",
  "rival",
  "enemy",
  "lover",
  "servant",
  "patron",
  "acquaintance",
  "other",
] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const STORY_CHANGE_KINDS = [
  "create_character",
  "create_place",
  "set_status",
  "set_relationship",
  "gain_item",
  "lose_item",
  "equip_item",
  "set_condition",
  "record_check",
  "open_thread",
  "update_thread",
  "resolve_thread",
  "record_promise",
  "resolve_promise",
] as const;

export const THREAD_KINDS = ["quest", "mystery", "goal", "other"] as const;
export const PROMISE_STATUSES = ["open", "kept", "broken", "released"] as const;

export const STORY_CHANGE_CAPS = {
  total: 8,
  create_character: 2,
  create_place: 2,
  move: 3,
  set_status: 3,
  set_relationship: 3,
  set_knowledge: 3,
  gain_item: 3,
  lose_item: 3,
  equip_item: 3,
  set_condition: 3,
  record_check: 2,
  open_thread: 2,
  update_thread: 3,
  resolve_thread: 2,
  record_promise: 2,
  resolve_promise: 2,
} as const;

export interface CharacterBond {
  fromId: string;
  toId: string;
  type: RelationshipType;
  disposition: string;
}

export interface PlayRecordEdit {
  name?: string;
  values?: Record<string, string | number | string[] | null>;
}

export interface PlayRecordOverlay {
  edits: Record<string, PlayRecordEdit>;
  deleted: string[];
}

export function isCharacterStatus(value: unknown): value is CharacterStatus {
  return typeof value === "string" && (CHARACTER_STATUSES as readonly string[]).includes(value);
}

export function isRelationshipType(value: unknown): value is RelationshipType {
  return typeof value === "string" && (RELATIONSHIP_TYPES as readonly string[]).includes(value);
}

export function isThreadKind(value: unknown): value is ThreadKind {
  return typeof value === "string" && (THREAD_KINDS as readonly string[]).includes(value);
}

export function isPromiseStatus(value: unknown): value is PromiseStatus {
  return typeof value === "string" && (PROMISE_STATUSES as readonly string[]).includes(value);
}

export function isStoryChange(change: ProposedChange): boolean {
  return (STORY_CHANGE_KINDS as readonly string[]).includes(change.kind)
    || change.kind === "set_knowledge"
    || (change.kind === "move");
}

export function isNarratorStoryChange(change: ProposedChange, actorId: string): boolean {
  if ((STORY_CHANGE_KINDS as readonly string[]).includes(change.kind)) return true;
  if (change.kind === "set_knowledge") return true;
  if (change.kind === "move" && change.entityId !== actorId) return true;
  return false;
}

export function ensureCampaignPlayState(campaign: CampaignState): CampaignState {
  campaign.statuses ??= {};
  campaign.bonds ??= [];
  campaign.createdIds ??= [];
  campaign.heldItems ??= {};
  campaign.threads ??= [];
  campaign.promises ??= [];
  campaign.clockMinutes ??= 8 * 60;
  campaign.health ??= {};
  campaign.injuries ??= {};
  campaign.effects ??= {};
  campaign.newsQueue ??= [];
  campaign.eventCooldowns ??= {};
  campaign.offscreen ??= {};
  campaign.prices ??= {};
  campaign.eventTemplates ??= [];
  campaign.simMinutes ??= ((campaign.calendarDay - 1) * 1440) + (campaign.clockMinutes ?? 8 * 60);
  campaign.heldItems ??= {};
  for (const [characterId, itemIds] of Object.entries(campaign.inventory ?? {})) {
    campaign.heldItems[characterId] ??= [];
    for (const itemId of itemIds) {
      if (!campaign.heldItems[characterId].some((item) => item.itemId === itemId)) {
        campaign.heldItems[characterId].push({ itemId, name: itemId, quantity: 1, equipped: false });
      }
    }
  }
  return campaign;
}

export function statusOf(campaign: CampaignState, entityId: string): CharacterStatus {
  const status = campaign.statuses?.[entityId];
  return isCharacterStatus(status) ? status : "alive";
}

export function canSpeakOrAct(campaign: CampaignState, entityId: string): boolean {
  if (statusOf(campaign, entityId) === "dead") return false;
  return campaign.health?.[entityId] !== "incapacitated" && campaign.health?.[entityId] !== "dead";
}

export function normalizeName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function levenshtein(left: string, right: string): number {
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;
  const rows = Array.from({ length: left.length + 1 }, (_, index) => index);
  for (let i = 1; i <= right.length; i += 1) {
    let previous = rows[0];
    rows[0] = i;
    for (let j = 1; j <= left.length; j += 1) {
      const current = rows[j];
      const cost = left[j - 1] === right[i - 1] ? 0 : 1;
      rows[j] = Math.min(rows[j] + 1, rows[j - 1] + 1, previous + cost);
      previous = current;
    }
  }
  return rows[left.length];
}

export function namesAreClose(left: string, right: string): boolean {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (shorter.length >= 4 && (longer === shorter || longer.startsWith(`${shorter} `) || longer.endsWith(` ${shorter}`) || longer.includes(` ${shorter} `))) {
    return true;
  }
  return Math.min(a.length, b.length) >= 5 && levenshtein(a, b) <= 2;
}

export function findCloseName(
  snapshot: EngineSnapshot,
  name: string,
  designation: "character" | "place" | null,
  typeId?: string,
): Entity | undefined {
  return snapshot.entities.find((entity) => {
    const type = snapshot.types.find((item) => item.id === entity.typeId);
    if (designation && type?.designation !== designation) return false;
    if (typeId && entity.typeId !== typeId) return false;
    return namesAreClose(entity.name, name);
  });
}

/** Resolve a race, culture, or bloodline by id or fuzzy name. Unknown or ambiguous names stay blank. */
export function resolveExistingRecord(snapshot: EngineSnapshot, token: string, typeId: string): string {
  const query = token.trim();
  if (!query) return "";
  const typed = snapshot.entities.filter((entity) => entity.typeId === typeId);
  const byId = typed.find((entity) => entity.id === query);
  if (byId) return byId.id;
  const exact = typed.filter((entity) => normalizeName(entity.name) === normalizeName(query) || entity.slug === query);
  if (exact.length === 1) return exact[0].id;
  const close = typed.filter((entity) => namesAreClose(entity.name, query));
  return close.length === 1 ? close[0].id : "";
}

export function resolveExistingRecords(snapshot: EngineSnapshot, tokens: string[], typeId: string): string[] {
  const ids: string[] = [];
  for (const token of tokens) {
    const id = resolveExistingRecord(snapshot, token, typeId);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function nextRecordId(prefix: string, turnId: string, index: number): string {
  const safeTurn = turnId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "turn";
  return `${prefix}-${safeTurn}-${index + 1}`;
}

export function nextSlug(name: string, snapshot: EngineSnapshot): string {
  return uniqueSlug(slugify(name), snapshot.entities.map((entity) => entity.slug));
}

export function assertStoryCaps(changes: ProposedChange[], actorId: string): void {
  const story = changes.filter((change) => isNarratorStoryChange(change, actorId) || change.kind === "set_knowledge");
  if (story.length > STORY_CHANGE_CAPS.total) {
    throw new EngineError(`A turn can keep at most ${STORY_CHANGE_CAPS.total} lasting story changes.`);
  }
  const counts: Record<string, number> = {};
  for (const change of story) {
    const key = change.kind === "move" ? "move" : change.kind;
    counts[key] = (counts[key] ?? 0) + 1;
    const cap = STORY_CHANGE_CAPS[key as keyof typeof STORY_CHANGE_CAPS];
    if (typeof cap === "number" && counts[key] > cap) {
      throw new EngineError(`A turn can keep at most ${cap} ${key.replace(/_/g, " ")} changes.`);
    }
  }
}

function parentPlaceId(snapshot: EngineSnapshot, placeId: string): string | null {
  const place = snapshot.entities.find((item) => item.id === placeId);
  const parent = place?.fields.parent;
  return typeof parent === "string" && parent ? parent : null;
}

export const MAX_SCENE_ARRIVALS = 8;

export function isAncestorPlace(snapshot: EngineSnapshot, ancestorId: string, placeId: string): boolean {
  if (!ancestorId || !placeId || ancestorId === placeId) return false;
  const seen = new Set<string>();
  let current = parentPlaceId(snapshot, placeId);
  while (current && !seen.has(current)) {
    if (current === ancestorId) return true;
    seen.add(current);
    current = parentPlaceId(snapshot, current);
  }
  return false;
}

function relatedToPlayer(campaign: CampaignState, playerId: string, characterId: string): boolean {
  if ((campaign.bonds ?? []).some((bond) =>
    (bond.fromId === playerId && bond.toId === characterId) || (bond.fromId === characterId && bond.toId === playerId))) {
    return true;
  }
  const links = campaign.relationships[playerId] ?? {};
  return Object.values(links).some((value) => Array.isArray(value) ? value.includes(characterId) : value === characterId);
}

function canJoinScene(campaign: CampaignState, characterId: string): boolean {
  const status = statusOf(campaign, characterId);
  return status !== "missing" && status !== "dead" && status !== "imprisoned";
}

/** Exact stored location only. Ancestors and descendants never add anyone. */
export function characterLocatedExactlyAt(snapshot: EngineSnapshot, campaignId: string, characterId: string, placeId: string): boolean {
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return false;
  ensureCampaignPlayState(campaign);
  return campaign.locations[characterId] === placeId && canJoinScene(campaign, characterId);
}

/** Who is present after the player arrives. Exact location only, capped, relationships first. */
export function participantsAfterPlayerArrival(snapshot: EngineSnapshot, campaignId: string): string[] {
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  const scene = snapshot.scenes.find((item) => item.campaignId === campaignId);
  if (!campaign || !scene) return [];
  ensureCampaignPlayState(campaign);
  const playerId = campaign.playerCharacterId ?? "";
  const others = snapshot.entities
    .filter((entity) => snapshot.types.find((type) => type.id === entity.typeId)?.designation === "character")
    .filter((entity) => entity.id !== playerId)
    .filter((entity) => characterLocatedExactlyAt(snapshot, campaignId, entity.id, scene.locationId))
    .sort((left, right) => {
      const leftRelated = playerId && relatedToPlayer(campaign, playerId, left.id) ? 0 : 1;
      const rightRelated = playerId && relatedToPlayer(campaign, playerId, right.id) ? 0 : 1;
      return leftRelated - rightRelated || left.name.localeCompare(right.name);
    })
    .slice(0, Math.max(0, MAX_SCENE_ARRIVALS - (playerId ? 1 : 0)))
    .map((entity) => entity.id);
  return playerId ? [playerId, ...others] : others;
}

/** An NPC who moves to any place other than the player's current place leaves the scene. */
export function npcMoveRemovesFromScene(_snapshot: EngineSnapshot, scenePlaceId: string, destinationId: string): boolean {
  return destinationId !== scenePlaceId;
}

export function findThread(campaign: CampaignState, token: string) {
  const query = token.trim().toLowerCase();
  if (!query) return undefined;
  const threads = campaign.threads ?? [];
  return threads.find((item) => item.id === token.trim())
    ?? threads.find((item) => item.title.toLowerCase() === query)
    ?? threads.find((item) => namesAreClose(item.title, token));
}

export function findPromise(campaign: CampaignState, token: string) {
  const query = token.trim().toLowerCase();
  if (!query) return undefined;
  const promises = campaign.promises ?? [];
  return promises.find((item) => item.id === token.trim())
    ?? promises.find((item) => item.what.toLowerCase() === query)
    ?? promises.find((item) => item.what.toLowerCase().includes(query) || query.includes(item.what.toLowerCase()));
}

export function promiseIsOverdue(promise: { status: string; dueDay: number | null }, calendarDay: number): boolean {
  return promise.status === "open" && typeof promise.dueDay === "number" && calendarDay > promise.dueDay;
}

export function addParticipant(snapshot: EngineSnapshot, campaignId: string, characterId: string): void {
  const scene = snapshot.scenes.find((item) => item.campaignId === campaignId);
  if (!scene || scene.participantIds.includes(characterId)) return;
  scene.participantIds = [...scene.participantIds, characterId];
}

export function removeParticipant(snapshot: EngineSnapshot, campaignId: string, characterId: string): void {
  const scene = snapshot.scenes.find((item) => item.campaignId === campaignId);
  if (!scene) return;
  scene.participantIds = scene.participantIds.filter((id) => id !== characterId);
}

export function changeLabel(change: ProposedChange, snapshot: EngineSnapshot, actorId: string): string {
  const nameOf = (id: string) => snapshot.entities.find((item) => item.id === id)?.name ?? id;
  if (change.kind === "create_character") return `New character: ${change.name}`;
  if (change.kind === "create_place") return `New place: ${change.name}`;
  if (change.kind === "move") return `Moved to ${nameOf(change.locationId)}`;
  if (change.kind === "set_status") return `${nameOf(change.entityId)} is ${change.status}`;
  if (change.kind === "set_relationship") {
    const from = nameOf(change.fromId);
    const towardPlayer = change.toId === actorId;
    if (towardPlayer) return `${from} now ${change.disposition.replace(/\.$/, "")}`;
    return `${from} · ${change.type} · ${nameOf(change.toId)}`;
  }
  if (change.kind === "set_knowledge") return `Learned: ${change.statement.length > 48 ? `${change.statement.slice(0, 45)}…` : change.statement}`;
  if (change.kind === "gain_item") return `Gained: ${change.name}`;
  if (change.kind === "lose_item") return `Lost: ${change.name}`;
  if (change.kind === "equip_item") return `${change.equipped ? "Equipped" : "Put away"}: ${change.name}`;
  if (change.kind === "set_condition") return `${nameOf(change.entityId)} is ${change.health.replace(/_/g, " ")}`;
  if (change.kind === "record_check") return change.check.label;
  if (change.kind === "open_thread") return `New thread: ${change.title}`;
  if (change.kind === "update_thread") {
    const title = snapshot.campaigns[0]?.threads?.find((item) => item.id === change.threadId)?.title ?? change.threadId;
    return `Thread updated: ${title}`;
  }
  if (change.kind === "resolve_thread") {
    const title = snapshot.campaigns[0]?.threads?.find((item) => item.id === change.threadId)?.title ?? change.threadId;
    return `Resolved thread: ${title}`;
  }
  if (change.kind === "record_promise") return `Promise: ${change.what.length > 42 ? `${change.what.slice(0, 39)}…` : change.what}`;
  if (change.kind === "resolve_promise") {
    const what = snapshot.campaigns[0]?.promises?.find((item) => item.id === change.promiseId)?.what ?? change.promiseId;
    return `Promise ${change.status}: ${what.length > 36 ? `${what.slice(0, 33)}…` : what}`;
  }
  if (change.kind === "update_entity") return `${nameOf(change.entityId)} changed`;
  if (change.kind === "transfer") return `Paid ${change.amount} ${change.resource}`;
  if (change.kind === "advance_calendar") return `Waited ${change.days} day${change.days === 1 ? "" : "s"}`;
  if (change.kind === "advance_time") return change.minutes >= 60 ? `Time passed: ${Math.round(change.minutes / 60)} hour${change.minutes >= 120 ? "s" : ""}` : `Time passed: ${change.minutes} minutes`;
  if (change.kind === "set_faction_state" && typeof change.attitudeToPlayer === "number") {
    return `${nameOf(change.factionId)} stands at ${change.attitudeToPlayer}`;
  }
  if (change.kind === "queue_news") return `News: ${change.item.text.length > 42 ? `${change.item.text.slice(0, 39)}…` : change.item.text}`;
  if (change.kind === "world_event") return `World: ${change.summary.length > 42 ? `${change.summary.slice(0, 39)}…` : change.summary}`;
  return change.kind.replace(/_/g, " ");
}

export function changeTarget(change: ProposedChange): { id: string; slug?: string } | null {
  if (change.kind === "create_character" || change.kind === "create_place") return { id: change.id, slug: change.slug };
  if (change.kind === "move") return { id: change.locationId };
  if (change.kind === "set_status") return { id: change.entityId };
  if (change.kind === "set_relationship") return { id: change.fromId };
  if (change.kind === "set_knowledge") return { id: change.holderId };
  if (change.kind === "gain_item" || change.kind === "lose_item" || change.kind === "equip_item") return { id: change.itemId };
  if (change.kind === "set_condition") return { id: change.entityId };
  if (change.kind === "update_entity") return { id: change.entityId };
  if (change.kind === "open_thread") return { id: change.id };
  if (change.kind === "update_thread" || change.kind === "resolve_thread") return { id: change.threadId };
  if (change.kind === "record_promise") return { id: change.id };
  if (change.kind === "resolve_promise") return { id: change.promiseId };
  if (change.kind === "set_faction_state") return { id: change.factionId };
  if (change.kind === "world_event") return { id: change.factionIds[0] ?? change.eventId };
  return null;
}
