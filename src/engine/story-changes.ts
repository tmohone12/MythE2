import { slugify, uniqueSlug } from "@/world/ids";
import { EngineError, type CampaignState, type EngineSnapshot, type Entity, type ProposedChange } from "./types";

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
] as const;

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
  return campaign;
}

export function statusOf(campaign: CampaignState, entityId: string): CharacterStatus {
  const status = campaign.statuses?.[entityId];
  return isCharacterStatus(status) ? status : "alive";
}

export function canSpeakOrAct(campaign: CampaignState, entityId: string): boolean {
  return statusOf(campaign, entityId) !== "dead";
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

/** True when two places are the same, or one sits inside the other. */
export function placesSharePresence(snapshot: EngineSnapshot, leftId: string, rightId: string): boolean {
  if (!leftId || !rightId) return false;
  if (leftId === rightId) return true;
  const walk = (start: string, target: string) => {
    const seen = new Set<string>();
    let current: string | null = start;
    while (current && !seen.has(current)) {
      if (current === target) return true;
      seen.add(current);
      current = parentPlaceId(snapshot, current);
    }
    return false;
  };
  return walk(leftId, rightId) || walk(rightId, leftId);
}

export function characterPresentAt(snapshot: EngineSnapshot, campaignId: string, characterId: string, placeId: string): boolean {
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return false;
  ensureCampaignPlayState(campaign);
  if (statusOf(campaign, characterId) === "missing") return false;
  const locationId = campaign.locations[characterId];
  return Boolean(locationId && placesSharePresence(snapshot, locationId, placeId));
}

/** Who is present after the player arrives somewhere. Authored lists are not rebuilt while the player stays. */
export function participantsAfterPlayerArrival(snapshot: EngineSnapshot, campaignId: string): string[] {
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  const scene = snapshot.scenes.find((item) => item.campaignId === campaignId);
  if (!campaign || !scene) return [];
  ensureCampaignPlayState(campaign);
  const ids = snapshot.entities
    .filter((entity) => snapshot.types.find((type) => type.id === entity.typeId)?.designation === "character")
    .filter((entity) => characterPresentAt(snapshot, campaignId, entity.id, scene.locationId))
    .map((entity) => entity.id);
  if (campaign.playerCharacterId && !ids.includes(campaign.playerCharacterId)) ids.unshift(campaign.playerCharacterId);
  return ids;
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
  if (change.kind === "update_entity") return `${nameOf(change.entityId)} changed`;
  if (change.kind === "transfer") return `Paid ${change.amount} ${change.resource}`;
  if (change.kind === "advance_calendar") return `Waited ${change.days} day${change.days === 1 ? "" : "s"}`;
  return change.kind.replace(/_/g, " ");
}

export function changeTarget(change: ProposedChange): { id: string; slug?: string } | null {
  if (change.kind === "create_character" || change.kind === "create_place") return { id: change.id, slug: change.slug };
  if (change.kind === "move") return { id: change.locationId };
  if (change.kind === "set_status") return { id: change.entityId };
  if (change.kind === "set_relationship") return { id: change.fromId };
  if (change.kind === "set_knowledge") return { id: change.holderId };
  if (change.kind === "gain_item" || change.kind === "lose_item") return { id: change.itemId };
  if (change.kind === "update_entity") return { id: change.entityId };
  return null;
}
