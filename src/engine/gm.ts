import { resolveTravelDestination } from "@/story/context";
import { travelCost, resolvePlaceName } from "./travel";
import { isHealthState } from "./sheet";
import type { FieldDef, World } from "@/world/types";
import { newId } from "@/world/ids";
import { commitProposal } from "./apply";
import { knowledgeFor } from "./knowledge";
import { buildLoreIndex } from "./lore-index";
import {
  assertStoryCaps,
  canSpeakOrAct,
  findCloseName,
  findPromise,
  findThread,
  resolveExistingRecord,
  resolveExistingRecords,
  isCharacterStatus,
  isPromiseStatus,
  isRelationshipType,
  isThreadKind,
  namesAreClose,
  nextSlug,
} from "./story-changes";
import {
  EngineError,
  type EngineRecord,
  type Entity,
  type FieldValue,
  type ProposedChange,
  type TurnProposal,
} from "./types";

/** A GM turn may not jump the campaign calendar by an unbounded number of days. */
export const MAX_WAIT_DAYS = 30;

type Identity = Pick<Entity, "id" | "name">;

export interface GmTools {
  find(query: string): Identity[];
  read(id: string, fields: string[]): Partial<Entity>;
  research(query: string): { sourceId: string; text: string }[];
  run_rule(text: string): ProposedChange[];
  update(changes: ProposedChange[]): ProposedChange[];
}

const TRANSFER_KEYS = ["kind", "fromId", "toId", "resource", "amount"] as const;
const ADVANCE_KEYS = ["kind", "days"] as const;
const MOVE_KEYS = ["kind", "entityId", "locationId"] as const;
const UPDATE_ENTITY_KEYS = ["kind", "entityId", "name", "fields", "lore"] as const;
const KNOWLEDGE_KEYS = [
  "kind",
  "holderId",
  "subjectId",
  "statement",
  "believedTrue",
  "visibility",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeSearch(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function normalizeText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function matchesQuery(query: string, haystack: string): boolean {
  const needle = normalizeText(query);
  if (!needle) return true;
  const hay = normalizeText(haystack);
  if (hay.includes(needle)) return true;
  const tokens = needle.split(" ").filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => hay.includes(token));
}

export function parseDueInDays(label: string): number | null {
  const text = label.trim().toLowerCase();
  if (!text) return null;
  if (/\btoday\b|\btonight\b|\bsunset\b|\bdusk\b/.test(text) && !/\btomorrow\b/.test(text)) return 0;
  if (/\btomorrow\b/.test(text)) return 1;
  const numbered = /\bin\s+(\d+)\s+days?\b/.exec(text) ?? /\b(\d+)\s+days?\b/.exec(text);
  if (numbered) return Number(numbered[1]);
  return null;
}

function normalizeCommand(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/g, "")
    .toLowerCase();
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new EngineError(`${label} must be a non-empty string.`);
  }
  return value;
}

function assertOnlyKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new EngineError(`${label} has an unsupported field "${key}".`);
    }
  }
}

function assertFieldValue(def: FieldDef, value: unknown, key: string): void {
  if (value === null) return;
  const fail = () => {
    throw new EngineError(`Field "${key}" has the wrong type for ${def.label}.`);
  };
  if (def.kind === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) fail();
    return;
  }
  if (def.kind === "reference") {
    if (typeof value !== "string" || value.trim() === "") fail();
    return;
  }
  if (def.kind === "referenceList") {
    if (!Array.isArray(value) || !value.every((item) => typeof item === "string" && item.trim() !== "")) {
      fail();
    }
    return;
  }
  if (typeof value !== "string") fail();
}

export function createGM(record: EngineRecord, campaignId: string, actorId: string): GmTools {
  const snapshot = record.snapshot;
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) throw new EngineError("That campaign does not exist.");

  const actor = snapshot.entities.find((item) => item.id === actorId);
  if (!actor) throw new EngineError("That actor does not exist.");

  function activeSceneId(): string | null {
    const scenes = snapshot.scenes.filter((scene) => scene.campaignId === campaignId);
    const scene =
      scenes.find((item) => item.participantIds.includes(actorId));
    return scene?.id ?? null;
  }

  function isVisible(entity: Entity): boolean {
    if (entity.layer === "world") return entity.campaignId === null && entity.sceneId === null;
    if (entity.layer === "campaign") return entity.campaignId === campaignId;
    if (entity.layer === "scene") {
      return entity.campaignId === campaignId && entity.sceneId !== null && entity.sceneId === activeSceneId();
    }
    return false;
  }

  if (!isVisible(actor) || !activeSceneId() || !isCharacter(actor)) throw new EngineError("That actor is not part of this campaign scene.");

  function visibleEntities(): Entity[] {
    return snapshot.entities.filter(isVisible);
  }

  function visibleEntity(id: string): Entity | undefined {
    return snapshot.entities.find((item) => item.id === id && isVisible(item));
  }

  function typeOf(entity: Entity) {
    return snapshot.types.find((type) => type.id === entity.typeId);
  }

  function isCharacter(entity: Entity): boolean {
    return typeOf(entity)?.designation === "character";
  }

  function isPlace(entity: Entity): boolean {
    return typeOf(entity)?.designation === "place";
  }

  function visibleWorld(): World {
    return {
      id: snapshot.worldId,
      name: snapshot.worldName,
      summary: snapshot.worldSummary,
      types: snapshot.types,
      files: visibleEntities().map((entity) => ({
        id: entity.id,
        slug: entity.slug,
        typeId: entity.typeId,
        name: entity.name,
        values: entity.fields,
      })),
    };
  }

  function visibleName(id: string): string {
    return visibleEntity(id)?.name ?? id;
  }

  function assertCoLocated(fromId: string, toId: string): void {
    const fromPlace = campaign?.locations[fromId];
    const toPlace = campaign?.locations[toId];
    if (!fromPlace || !toPlace || fromPlace !== toPlace) {
      throw new EngineError("That character is not in the same place.");
    }
  }

  function dryRun(changes: ProposedChange[]): void {
    const proposal: TurnProposal = {
      turnId: newId("turn-dry"),
      idempotencyKey: newId("dry-run"),
      campaignId,
      changes,
    };
    // commitProposal clones the snapshot, validates every change, and returns
    // the result. We throw the result away: nothing is committed or saved.
    commitProposal(snapshot, [], proposal);
  }

  function validateChangeShape(change: unknown): void {
    if (!isPlainObject(change)) throw new EngineError("Each change must be an object.");
    const kind = change.kind;
    if (typeof kind !== "string") throw new EngineError("Each change needs a kind.");

    if (kind === "transfer") {
      assertOnlyKeys(change, TRANSFER_KEYS, "transfer");
      const fromId = requireString(change.fromId, "A transfer needs a fromId.");
      requireString(change.toId, "A transfer needs a toId.");
      requireString(change.resource, "A transfer needs a resource.");
      const amount = change.amount;
      if (typeof amount !== "number" || !Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
        throw new EngineError("A transfer needs a positive whole amount.");
      }
      if (fromId !== actorId) {
        throw new EngineError("Only the player character can transfer resources.");
      }
      return;
    }

    if (kind === "advance_calendar") {
      assertOnlyKeys(change, ADVANCE_KEYS, "advance_calendar");
      const days = change.days;
      if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > MAX_WAIT_DAYS) {
        throw new EngineError(`The calendar can only advance by 1 to ${MAX_WAIT_DAYS} whole days.`);
      }
      return;
    }

    if (kind === "advance_time") {
      assertOnlyKeys(change, ["kind", "minutes", "daysRolled"], "advance_time");
      const minutes = change.minutes;
      if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
        throw new EngineError("Time can only advance by 1 to 1440 minutes.");
      }
      return;
    }

    if (kind === "move") {
      assertOnlyKeys(change, MOVE_KEYS, "move");
      const entityId = requireString(change.entityId, "A move needs an entityId.");
      requireString(change.locationId, "A move needs a locationId.");
      const mover = visibleEntity(entityId);
      if (!mover) throw new EngineError("That character is not part of this campaign.");
      if (!isCharacter(mover)) throw new EngineError("Only a character can move.");
      if (!canSpeakOrAct(campaign!, entityId)) throw new EngineError("A dead character cannot move or act.");
      return;
    }

    if (kind === "update_entity") {
      assertOnlyKeys(change, UPDATE_ENTITY_KEYS, "update_entity");
      requireString(change.entityId, "An entity update needs an entityId.");
      if (!("name" in change) && !("fields" in change) && !("lore" in change)) {
        throw new EngineError("An entity update needs a name, fields, or lore.");
      }
      if ("name" in change) requireString(change.name, "An entity name must be a non-empty string.");
      if ("lore" in change && typeof change.lore !== "string") {
        throw new EngineError("Entity lore must be a string.");
      }
      if ("fields" in change) {
        if (!isPlainObject(change.fields)) throw new EngineError("Entity fields must be an object.");
        for (const [key, value] of Object.entries(change.fields)) {
          if (typeof key !== "string" || !key.trim()) throw new EngineError("Entity fields need names.");
          // The actual field definition check happens once the target entity is available.
          if (
            typeof value !== "string" &&
            typeof value !== "number" &&
            value !== null &&
            !(Array.isArray(value) && value.every((item) => typeof item === "string"))
          ) {
            throw new EngineError(`Field "${key}" has an unsupported value.`);
          }
        }
      }
      return;
    }

    if (kind === "set_knowledge") {
      assertOnlyKeys(change, KNOWLEDGE_KEYS, "set_knowledge");
      requireString(change.holderId, "Knowledge needs a holderId.");
      if (!("subjectId" in change)) throw new EngineError("Knowledge needs a subjectId, even if it is null.");
      if (change.subjectId !== null) requireString(change.subjectId, "Knowledge subjectId must be a string or null.");
      requireString(change.statement, "Knowledge needs a statement.");
      if (typeof change.believedTrue !== "boolean") {
        throw new EngineError("Knowledge believedTrue must be true or false.");
      }
      if (change.visibility !== "holder" && change.visibility !== "public") {
        throw new EngineError("Knowledge visibility must be holder or public.");
      }
      return;
    }

    if (kind === "create_character") {
      assertOnlyKeys(change, ["kind", "id", "slug", "name", "description", "appearance", "role", "placeId", "persona", "voice", "motives", "raceId", "cultureId", "bloodlineIds"], "create_character");
      requireString(change.id, "A new character needs an id.");
      requireString(change.slug, "A new character needs a slug.");
      requireString(change.name, "A new character needs a name.");
      requireString(change.description, "A new character needs a description.");
      requireString(change.appearance, "A new character needs an appearance.");
      requireString(change.placeId, "A new character needs a place.");
      if (typeof change.role !== "string" || typeof change.persona !== "string" || typeof change.voice !== "string" || typeof change.motives !== "string") {
        throw new EngineError("A new character needs role and persona text.");
      }
      if (typeof change.raceId !== "string" || typeof change.cultureId !== "string") {
        throw new EngineError("A new character's race and culture must be text, even when blank.");
      }
      if (!Array.isArray(change.bloodlineIds) || !change.bloodlineIds.every((id) => typeof id === "string")) {
        throw new EngineError("A new character's bloodlines must be a list of ids.");
      }
      return;
    }

    if (kind === "create_place") {
      assertOnlyKeys(change, ["kind", "id", "slug", "name", "parentId", "description", "placeKind"], "create_place");
      requireString(change.id, "A new place needs an id.");
      requireString(change.slug, "A new place needs a slug.");
      requireString(change.name, "A new place needs a name.");
      requireString(change.parentId, "A new place needs a parent.");
      requireString(change.description, "A new place needs a description.");
      if (typeof change.placeKind !== "string") throw new EngineError("A new place needs a kind.");
      return;
    }

    if (kind === "set_status") {
      assertOnlyKeys(change, ["kind", "entityId", "status"], "set_status");
      requireString(change.entityId, "A status change needs a character.");
      if (!isCharacterStatus(change.status)) throw new EngineError("Status must be alive, injured, dead, missing, or imprisoned.");
      return;
    }

    if (kind === "set_relationship") {
      assertOnlyKeys(change, ["kind", "fromId", "toId", "type", "disposition"], "set_relationship");
      requireString(change.fromId, "A relationship needs a fromId.");
      requireString(change.toId, "A relationship needs a toId.");
      if (!isRelationshipType(change.type)) throw new EngineError("That relationship type is not allowed.");
      requireString(change.disposition, "A relationship needs disposition text.");
      return;
    }

    if (kind === "gain_item") {
      assertOnlyKeys(change, ["kind", "characterId", "itemId", "slug", "name", "description", "quantity", "equipped", "properties"], "gain_item");
      requireString(change.characterId, "A gained item needs a character.");
      requireString(change.itemId, "A gained item needs an item id.");
      requireString(change.slug, "A gained item needs a slug.");
      requireString(change.name, "A gained item needs a name.");
      if (typeof change.description !== "string") throw new EngineError("A gained item needs a description.");
      return;
    }

    if (kind === "lose_item") {
      assertOnlyKeys(change, ["kind", "characterId", "itemId", "name", "quantity"], "lose_item");
      requireString(change.characterId, "A lost item needs a character.");
      requireString(change.itemId, "A lost item needs an item id.");
      requireString(change.name, "A lost item needs a name.");
      return;
    }

    if (kind === "equip_item") {
      assertOnlyKeys(change, ["kind", "characterId", "itemId", "name", "equipped"], "equip_item");
      requireString(change.characterId, "An equipped item needs a character.");
      requireString(change.itemId, "An equipped item needs an item id.");
      requireString(change.name, "An equipped item needs a name.");
      if (typeof change.equipped !== "boolean") throw new EngineError("Equip needs true or false.");
      return;
    }

    if (kind === "set_condition") {
      assertOnlyKeys(change, ["kind", "entityId", "health", "injuries", "effects"], "set_condition");
      requireString(change.entityId, "A condition change needs a character.");
      if (!isHealthState(change.health)) throw new EngineError("Health must be healthy, hurt, badly hurt, incapacitated, or dead.");
      return;
    }

    if (kind === "record_check") {
      assertOnlyKeys(change, ["kind", "check"], "record_check");
      if (!change.check || typeof change.check !== "object") throw new EngineError("A check needs a result.");
      return;
    }

    if (kind === "open_thread") {
      assertOnlyKeys(change, ["kind", "id", "title", "threadKind", "summary", "characterIds", "placeId"], "open_thread");
      requireString(change.id, "A new thread needs an id.");
      requireString(change.title, "A new thread needs a title.");
      requireString(change.summary, "A new thread needs a summary.");
      if (!isThreadKind(change.threadKind)) throw new EngineError("A thread kind must be quest, mystery, goal, or other.");
      if (!Array.isArray(change.characterIds) || !change.characterIds.every((id) => typeof id === "string")) {
        throw new EngineError("A thread's characters must be a list of ids.");
      }
      if (change.placeId !== null && typeof change.placeId !== "string") throw new EngineError("A thread place must be a place id or null.");
      return;
    }
    if (kind === "update_thread") {
      assertOnlyKeys(change, ["kind", "threadId", "summary", "characterIds", "placeId"], "update_thread");
      requireString(change.threadId, "A thread update needs a thread.");
      return;
    }
    if (kind === "resolve_thread") {
      assertOnlyKeys(change, ["kind", "threadId", "outcome"], "resolve_thread");
      requireString(change.threadId, "Resolving a thread needs a thread.");
      if (typeof change.outcome !== "string") throw new EngineError("A resolved thread needs outcome text.");
      return;
    }
    if (kind === "record_promise") {
      assertOnlyKeys(change, ["kind", "id", "fromId", "toId", "what", "dueLabel", "dueDay", "dueInDays"], "record_promise");
      requireString(change.id, "A promise needs an id.");
      requireString(change.fromId, "A promise needs who promised.");
      requireString(change.toId, "A promise needs who received it.");
      requireString(change.what, "A promise needs what was promised.");
      if (typeof change.dueLabel !== "string") throw new EngineError("A promise due label must be text.");
      if (change.dueDay !== null && (typeof change.dueDay !== "number" || !Number.isInteger(change.dueDay))) {
        throw new EngineError("A promise due day must be a whole number or null.");
      }
      return;
    }
    if (kind === "resolve_promise") {
      assertOnlyKeys(change, ["kind", "promiseId", "status"], "resolve_promise");
      requireString(change.promiseId, "Resolving a promise needs a promise.");
      if (!isPromiseStatus(change.status) || change.status === "open") {
        throw new EngineError("A promise can be kept, broken, or released.");
      }
      return;
    }

    throw new EngineError(`Unsupported change kind "${kind}".`);
  }

  function validateChangeSemantics(change: ProposedChange): void {
    if (change.kind === "transfer") {
      if (change.toId === actorId) throw new EngineError("A character cannot pay themselves.");
      const target = visibleEntity(change.toId);
      if (!target) throw new EngineError("That recipient is not part of this campaign.");
      if (!isCharacter(target)) throw new EngineError("A transfer recipient must be a character.");
      assertCoLocated(actorId, change.toId);
      return;
    }

    if (change.kind === "move") {
      const mover = visibleEntity(change.entityId);
      if (!mover) throw new EngineError("That character is not part of this campaign.");
      if (!isCharacter(mover)) throw new EngineError("Only a character can move.");
      const place = visibleEntity(change.locationId);
      if (!place) throw new EngineError("That destination is not part of this campaign.");
      if (!isPlace(place)) throw new EngineError("A move needs a real place.");
      return;
    }

    if (change.kind === "update_entity") {
      const target = visibleEntity(change.entityId);
      if (!target) throw new EngineError("That record is not part of this campaign.");
      if (change.fields) {
        const type = typeOf(target);
        if (!type) throw new EngineError("That record has no type definition.");
        for (const [key, value] of Object.entries(change.fields)) {
          const def = type.fields.find((field) => field.key === key);
          if (!def) throw new EngineError(`Unknown field "${key}" for ${type.name}.`);
          assertFieldValue(def, value as FieldValue, key);
        }
      }
      return;
    }

    if (change.kind === "set_knowledge") {
      const holder = visibleEntity(change.holderId);
      if (!holder) throw new EngineError("That knowledge holder is not part of this campaign.");
      if (!isCharacter(holder)) throw new EngineError("Knowledge must belong to a character.");
      if (change.subjectId !== null) {
        const subject = visibleEntity(change.subjectId);
        if (!subject) throw new EngineError("That knowledge subject is not part of this campaign.");
      }
      return;
    }

    if (change.kind === "create_character") {
      const close = findCloseName(snapshot, change.name, "character");
      if (close) throw new EngineError(`"${change.name}" is too close to existing character ${close.name}. Use that record.`);
      const place = visibleEntity(change.placeId);
      if (!place || !isPlace(place)) throw new EngineError("A new character needs a real place.");
      return;
    }
    if (change.kind === "create_place") {
      const close = findCloseName(snapshot, change.name, "place");
      if (close) throw new EngineError(`"${change.name}" is too close to existing place ${close.name}. Use that record.`);
      const parent = visibleEntity(change.parentId);
      if (!parent || !isPlace(parent)) throw new EngineError("A new place needs an existing parent place.");
      return;
    }
    if (change.kind === "set_status") {
      const target = visibleEntity(change.entityId);
      if (!target || !isCharacter(target)) throw new EngineError("Status belongs to a character.");
      return;
    }
    if (change.kind === "set_relationship") {
      const from = visibleEntity(change.fromId);
      const to = visibleEntity(change.toId);
      if (!from || !isCharacter(from) || !to || !isCharacter(to)) throw new EngineError("A relationship needs two real characters.");
      return;
    }
    if (change.kind === "gain_item") {
      const holder = visibleEntity(change.characterId);
      if (!holder || !isCharacter(holder)) throw new EngineError("Only a character can gain an item.");
      if (!canSpeakOrAct(campaign!, change.characterId)) throw new EngineError("A dead character cannot gain an item.");
      return;
    }
    if (change.kind === "lose_item") {
      const holder = visibleEntity(change.characterId);
      if (!holder || !isCharacter(holder)) throw new EngineError("Only a character can lose an item.");
    }
    if (change.kind === "open_thread") {
      if ((campaign!.threads ?? []).some((item) => namesAreClose(item.title, change.title))) {
        throw new EngineError("That thread is too close to an existing thread.");
      }
    }
    if (change.kind === "update_thread" || change.kind === "resolve_thread") {
      if (!findThread(campaign!, change.threadId)) throw new EngineError("That thread does not exist.");
    }
    if (change.kind === "record_promise") {
      const from = visibleEntity(change.fromId);
      const to = visibleEntity(change.toId);
      if (!from || !isCharacter(from) || !to || !isCharacter(to)) throw new EngineError("A promise needs two real characters.");
    }
    if (change.kind === "resolve_promise") {
      if (!findPromise(campaign!, change.promiseId)) throw new EngineError("That promise does not exist.");
    }
  }

  function completeStoryChange(change: ProposedChange): ProposedChange {
    if (change.kind === "create_character") {
      const bloodlineTokens = Array.isArray(change.bloodlineIds) ? change.bloodlineIds : [];
      return {
        ...change,
        id: change.id?.trim() || newId("char"),
        slug: change.slug?.trim() || nextSlug(change.name, snapshot),
        raceId: resolveExistingRecord(snapshot, change.raceId ?? "", "type-race"),
        cultureId: resolveExistingRecord(snapshot, change.cultureId ?? "", "type-culture"),
        bloodlineIds: resolveExistingRecords(snapshot, bloodlineTokens, "type-bloodline"),
        role: change.role ?? "",
        persona: change.persona ?? "",
        voice: change.voice ?? "",
        motives: change.motives ?? "",
      };
    }
    if (change.kind === "create_place") {
      return {
        ...change,
        id: change.id?.trim() || newId("place"),
        slug: change.slug?.trim() || nextSlug(change.name, snapshot),
        placeKind: change.placeKind?.trim() || "other",
      };
    }
    if (change.kind === "gain_item") {
      const close = findCloseName(snapshot, change.name, null, "type-item");
      const itemId = change.itemId?.trim() || close?.id || newId("item");
      const existing = snapshot.entities.find((item) => item.id === itemId);
      return {
        ...change,
        itemId,
        slug: change.slug?.trim() || existing?.slug || nextSlug(change.name, snapshot),
        description: change.description ?? "",
      };
    }
    if (change.kind === "move") {
      const named = resolvePlaceName(snapshot, change.locationId, campaign!.locations[change.entityId] ?? null);
      return named ? { ...change, locationId: named.id } : change;
    }
    if (change.kind === "equip_item") {
      const held = campaign!.heldItems?.[change.characterId] ?? [];
      const byName = held.find((item) => item.itemId === change.itemId || item.name.toLowerCase() === change.name.trim().toLowerCase());
      if (!byName) throw new EngineError("That character does not hold that item.");
      return { ...change, itemId: byName.itemId, name: byName.name };
    }
    if (change.kind === "lose_item") {
      const held = campaign!.heldItems?.[change.characterId] ?? [];
      const inventory = campaign!.inventory[change.characterId] ?? [];
      const byName = [...held, ...inventory.map((itemId) => ({ itemId, name: visibleName(itemId) }))]
        .find((item) => item.itemId === change.itemId || item.name.toLowerCase() === change.name.trim().toLowerCase());
      if (!byName) throw new EngineError("That character does not hold that item.");
      return { ...change, itemId: byName.itemId, name: byName.name };
    }
    if (change.kind === "open_thread") {
      return { ...change, id: change.id?.trim() || newId("thread") };
    }
    if (change.kind === "update_thread" || change.kind === "resolve_thread") {
      const thread = findThread(campaign!, change.threadId);
      if (!thread) throw new EngineError("That thread does not exist.");
      return { ...change, threadId: thread.id };
    }
    if (change.kind === "record_promise") {
      const relative = typeof change.dueInDays === "number" && Number.isInteger(change.dueInDays) ? change.dueInDays : parseDueInDays(change.dueLabel);
      const dueDay = relative !== null ? campaign!.calendarDay + relative : change.dueDay;
      return { ...change, id: change.id?.trim() || newId("promise"), dueDay, dueInDays: relative };
    }
    if (change.kind === "resolve_promise") {
      const promise = findPromise(campaign!, change.promiseId);
      if (!promise) throw new EngineError("That promise does not exist.");
      return { ...change, promiseId: promise.id };
    }
    return change;
  }

  function find(query: string): Identity[] {
    if (typeof query !== "string") throw new EngineError("Find needs a search query.");
    const needle = normalizeSearch(query);
    const results: Identity[] = [];
    for (const entity of visibleEntities()) {
      const { id, name, slug } = entity;
      if ([name, slug, id].some(text => normalizeSearch(text).includes(needle))) {
        results.push({ id, name });
      }
    }
    const rank = (hit: Identity) => hit.id === needle || normalizeSearch(hit.name) === needle ? 0
      : normalizeSearch(hit.name).includes(needle) ? 1 : 2;
    const exact = results.filter(hit => rank(hit) === 0);
    if (exact.length) return exact;
    return results.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }

  function read(id: string, fields: string[]): Partial<Entity> {
    if (typeof id !== "string" || !id.trim()) throw new EngineError("Read needs a record id.");
    if (!Array.isArray(fields) || !fields.every((field) => typeof field === "string")) {
      throw new EngineError("Read needs a list of field names.");
    }
    const entity = visibleEntity(id);
    if (!entity) throw new EngineError("That record is not available.");
    const type = typeOf(entity);

    const selected: Record<string, FieldValue> = {};
    const result: Partial<Entity> = { id: entity.id, name: entity.name, fields: selected };

    for (const field of fields) {
      if (field === "lore") {
        result.lore = entity.lore;
        continue;
      }
      if (field === "typeId") {
        result.typeId = entity.typeId;
        continue;
      }
      if (field === "layer") {
        result.layer = entity.layer;
        continue;
      }
      if (field === "slug") {
        result.slug = entity.slug;
        continue;
      }
      if (field === "campaignId") {
        result.campaignId = entity.campaignId;
        continue;
      }
      if (field === "sceneId") {
        result.sceneId = entity.sceneId;
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(entity.fields, field)) continue;
      const def = type?.fields.find(item => item.key === field);
      if (!def) continue;
      const value = entity.fields[field];
      if (def.kind === "reference" && (typeof value !== "string" || !visibleEntity(value))) continue;
      selected[field] = def.kind === "referenceList" && Array.isArray(value)
        ? value.filter(id => visibleEntity(id)) : structuredClone(value);
    }
    return result;
  }

  function research(query: string): { sourceId: string; text: string }[] {
    if (typeof query !== "string") throw new EngineError("Research needs a search query.");
    // Ephemeral index: rebuilt lazily on demand from the current visible scope.
    const results: { sourceId: string; text: string }[] = buildLoreIndex(snapshot, visibleEntities()).search(query);

    for (const knowledge of knowledgeFor(snapshot, campaignId, actorId)) {
      const subject = knowledge.subjectId ? visibleEntity(knowledge.subjectId) : undefined;
      if (!visibleEntity(knowledge.holderId) || (knowledge.subjectId && !subject)) continue;
      if (!matchesQuery(query, `${knowledge.statement} ${subject?.name ?? ""} ${knowledge.id}`)) continue;
      results.push({ sourceId: knowledge.id, text: `Belief of ${visibleName(knowledge.holderId)} (${knowledge.believedTrue ? "believed true" : "believed false"}): ${knowledge.statement}` });
    }

    for (const event of record.events) {
      if (event.campaignId !== campaignId) continue;
      if ([event.payload.fromId, event.payload.toId, event.payload.entityId, event.payload.locationId]
        .some(id => typeof id === "string" && !visibleEntity(id))) continue;
      const text = publicEventText(event.kind, event.payload);
      if (!text) continue;
      if (!matchesQuery(query, text)) continue;
      results.push({ sourceId: event.id, text });
    }

    return results;
  }

  function publicEventText(kind: string, payload: Record<string, unknown>): string | null {
    if (kind === "transfer") {
      const from = typeof payload.fromId === "string" ? visibleName(payload.fromId) : "Someone";
      const to = typeof payload.toId === "string" ? visibleName(payload.toId) : "someone";
      return `Transfer: ${from} paid ${String(payload.amount)} ${String(payload.resource)} to ${to}.`;
    }
    if (kind === "advance_calendar") {
      const days = Number(payload.days);
      return `Calendar advanced by ${String(payload.days)} ${days === 1 ? "day" : "days"}.`;
    }
    if (kind === "move") {
      const entityId = typeof payload.entityId === "string" ? payload.entityId : "";
      const locationId = typeof payload.locationId === "string" ? payload.locationId : "";
      return `Move: ${visibleName(entityId)} traveled to ${visibleName(locationId)}.`;
    }
    return null;
  }

  function findCharacterByName(name: string): Entity | null {
    const wanted = normalizeSearch(name);
    const matches = visibleEntities().filter(
      (entity) => isCharacter(entity) && normalizeSearch(entity.name) === wanted,
    );
    if (matches.length > 1) throw new EngineError(`The name "${name}" matches more than one character.`);
    return matches[0] ?? null;
  }

  function travelTimeChanges(fromId: string, toId: string): ProposedChange[] {
    if (!fromId || fromId === toId) return [];
    const cost = travelCost(snapshot, fromId, toId);
    const next: ProposedChange[] = [];
    if (cost.days > 0) next.push({ kind: "advance_calendar", days: cost.days });
    if (cost.minutes > 0) {
      const clock = campaign?.clockMinutes ?? 8 * 60;
      next.push({ kind: "advance_time", minutes: cost.minutes, daysRolled: Math.floor((clock + cost.minutes) / 1440) });
    }
    return next;
  }

  function expandPlayerTravel(changes: ProposedChange[]): ProposedChange[] {
    const next: ProposedChange[] = [];
    for (const change of changes) {
      next.push(change);
      if (change.kind !== "move" || change.entityId !== actorId) continue;
      if (changes.some((item) => item.kind === "advance_calendar" || item.kind === "advance_time")) continue;
      next.push(...travelTimeChanges(campaign?.locations[actorId] ?? "", change.locationId));
    }
    return next;
  }

  function runRule(text: string): ProposedChange[] {
    if (typeof text !== "string") throw new EngineError("A rule command must be text.");
    const raw = text.trim();
    if (!raw) return [];

    if (/^(?:go\s+to|travel\s+to)\b/i.test(raw)) {
      const destination = resolveTravelDestination(visibleWorld(), raw);
      if (!destination) {
        throw new EngineError("Travel needs an exact go to or travel to command to one full, unique place name.");
      }
      const change: ProposedChange = {
        kind: "move",
        entityId: actorId,
        locationId: destination.id,
      };
      const changes: ProposedChange[] = [change, ...travelTimeChanges(campaign?.locations[actorId] ?? "", destination.id)];
      dryRun(changes);
      return changes;
    }

    const command = normalizeCommand(raw);
    if (/^pay(?:$| [+-]?\d)/.test(command)) {
      const payment = /^pay ([1-9]\d*) marks? to (.+)$/.exec(command);
      if (!payment || !Number.isSafeInteger(Number(payment[1]))) throw new EngineError("Specify whole marks and the recipient's full name.");
      const recipient = findCharacterByName(payment[2]);
      if (!recipient) throw new EngineError("That character was not found.");
      if (recipient.id === actorId) throw new EngineError("A character cannot pay themselves.");
      assertCoLocated(actorId, recipient.id);
      const change: ProposedChange = {
        kind: "transfer",
        fromId: actorId,
        toId: recipient.id,
        resource: "marks",
        amount: Number(payment[1]),
      };
      dryRun([change]);
      return [change];
    }

    if (/^wait(?:$| [+-]?\d)/.test(command)) {
      const wait = /^wait ([1-9]\d*) days?$/.exec(command);
      if (!wait || Number(wait[1]) > MAX_WAIT_DAYS) throw new EngineError(`Wait between 1 and ${MAX_WAIT_DAYS} whole days.`);
      return [{ kind: "advance_calendar", days: Number(wait[1]) }];
    }

    return [];
  }

  function update(changes: ProposedChange[]): ProposedChange[] {
    if (!Array.isArray(changes)) throw new EngineError("Update needs a list of changes.");
    if (changes.length === 0) return [];
    if (!canSpeakOrAct(campaign!, actorId) && changes.some((change) => change.kind !== "set_knowledge")) {
      throw new EngineError("A dead character cannot act.");
    }

    for (const change of changes as unknown[]) {
      if (!change || typeof change !== "object" || Array.isArray(change)) {
        throw new EngineError("Each change must be an object.");
      }
    }
    const completed = expandPlayerTravel((changes as ProposedChange[]).map((change) => completeStoryChange(change)));
    assertStoryCaps(completed, actorId);
    for (const change of completed as unknown[]) {
      validateChangeShape(change);
      validateChangeSemantics(change as ProposedChange);
    }

    const copy = structuredClone(completed) as ProposedChange[];
    dryRun(copy);
    return copy;
  }

  return { find, read, research, run_rule: runRule, update };
}