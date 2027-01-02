import { replayEvents } from "@/engine/apply";
import { engineFromWorld } from "@/engine/migrate";
import { commitRecord, emptyRecord } from "@/engine/record";
import { factionRuntimeFromWorld, upgradeFactionRuntime } from "@/world/factions";
import { listFactions } from "@/world/factions";
import { EngineError, type CampaignState, type SceneState, type KnowledgeRecord, type EngineRecord, type LedgerEvent, type ProposedChange, type TurnRecord } from "@/engine/types";
import { validateSnapshot } from "@/engine/validate";
import { isPersonaStateKey, PERSONA_STATE_LIMITS } from "@/world/persona";
import type { World } from "@/world/types";
import { ensureCampaignPlayState, isNarratorStoryChange, type PlayRecordOverlay } from "@/engine/story-changes";

export interface Receipt {
  version: string;
  model: string;
  calls: number;
  elapsedMs: number;
  sources: string[];
  omitted: number;
  omittedDetails?: string[];
  historyIds: string[];
  tools: string[];
  proposed: ProposedChange[];
  day: number;
  marks: number;
}

export interface JournalEntry {
  turn: TurnRecord;
  events: LedgerEvent[];
  origin: string;
  actorId: string;
  replyId: string;
  receipt?: Receipt;
  checks?: import("@/engine/types").CheckRecord[];
}

export interface InitialState { campaign: CampaignState; scene: SceneState; knowledge: KnowledgeRecord[] }
export function startScene(world: World, storyId: string, actor: string, origin: string | null, initial?: InitialState) {
  const snapshot = engineFromWorld(world);
  if (initial) {
    const {campaign, scene, knowledge} = structuredClone(initial);
    if (campaign.worldId !== world.id || campaign.id !== `story:${storyId}` || scene.campaignId !== campaign.id ||
        !scene.participantIds.includes(actor)) throw new EngineError("Invalid starting state.");
    snapshot.campaigns = [campaign];
    snapshot.scenes = [scene];
    snapshot.knowledge = knowledge;
    campaign.simSeed ||= storyId;
    if (!campaign.factions || Object.keys(campaign.factions).length === 0) {
      campaign.factions = factionRuntimeFromWorld(world);
    }
    campaign.worldEvents ??= [];
    campaign.simTicks ??= [];
    campaign.playerCharacterId = actor;
    ensureCampaignPlayState(campaign);
    for (const faction of listFactions(world)) {
      campaign.factions[faction.id] = upgradeFactionRuntime(campaign.factions[faction.id] ?? factionRuntimeFromWorld(world)[faction.id], faction);
    }
    validateSnapshot(snapshot);
    return emptyRecord(snapshot);
  }
  const [campaign] = snapshot.campaigns;
  const [scene] = snapshot.scenes;
  if (!storyId || !Object.hasOwn(campaign.resources, actor)) throw new EngineError("Missing story or character.");
  campaign.id = `story:${storyId}`;
  scene.campaignId = campaign.id;
  scene.id = `scene:${storyId}`;
  for (const fact of snapshot.knowledge) fact.campaignId = campaign.id;
  scene.locationId = origin || campaign.locations[actor] || scene.locationId;
  campaign.locations[actor] = scene.locationId;
  scene.participantIds = Object.keys(campaign.locations).filter(id => campaign.locations[id] === scene.locationId);
  campaign.simSeed = storyId;
  campaign.factions ??= {};
  campaign.worldEvents ??= [];
  campaign.simTicks ??= [];
  campaign.playerCharacterId = actor;
  ensureCampaignPlayState(campaign);
  if (Object.keys(campaign.factions).length === 0) campaign.factions = factionRuntimeFromWorld(world);
  for (const faction of listFactions(world)) {
    campaign.factions[faction.id] = upgradeFactionRuntime(campaign.factions[faction.id] ?? factionRuntimeFromWorld(world)[faction.id], faction);
  }
  validateSnapshot(snapshot);
  return emptyRecord(snapshot);
}

export function stageChanges(before: EngineRecord, id: string, actorId: string, changes: ProposedChange[]) {
  const campaignId = before.snapshot.campaigns[0].id;
  const idempotencyKey = `${campaignId}:${id}`;
  if (!id || before.turns.some(turn => turn.id === id)) throw new EngineError("Turn already saved.");
  const turn: TurnRecord = { id, campaignId, idempotencyKey, status: "committed", eventIds: [], createdAt: new Date().toISOString() };
  const record = changes.length ? commitRecord(before, { turnId: id, campaignId, idempotencyKey, changes }).record
    : { ...before, turns: [...before.turns, turn] };
  const entry: JournalEntry = {
    turn: record.turns.at(-1)!, events: record.events.slice(before.events.length),
    origin: before.snapshot.scenes[0].locationId, actorId, replyId: id,
  };
  return { entry, record };
}

export function isPersonaStateChange(change: ProposedChange, presentIds: readonly string[]): boolean {
  if (change.kind !== "update_entity") return false;
  if (!presentIds.includes(change.entityId)) return false;
  if (change.name || typeof change.lore === "string") return false;
  const fields = change.fields ?? {};
  const keys = Object.keys(fields);
  if (keys.length === 0) return false;
  return keys.every((key) => {
    if (!isPersonaStateKey(key)) return false;
    const value = fields[key];
    return typeof value === "string" && value.trim().length > 0 && value.trim().length <= PERSONA_STATE_LIMITS[key];
  });
}

export function appendTurnChanges(before: EngineRecord, entry: JournalEntry, changes: ProposedChange[]) {
  if (changes.length === 0) return { entry, record: before };
  const campaignId = before.snapshot.campaigns[0].id;
  const committed = commitRecord(before, {
    turnId: entry.turn.id,
    campaignId,
    idempotencyKey: entry.turn.idempotencyKey,
    changes,
  });
  // commitRecord refuses a second commit with the same key, so append by replaying onto the current snapshot.
  if (committed.result.replayed) {
    const next = structuredClone(before);
    const createdAt = new Date().toISOString();
    const events = changes.map((change, index) => ({
      id: `evt-${entry.turn.id}-persona-${index + 1}`,
      turnId: entry.turn.id,
      campaignId,
      idempotencyKey: entry.turn.idempotencyKey,
      kind: change.kind,
      payload: structuredClone(change) as unknown as Record<string, unknown>,
      createdAt,
    }));
    for (const event of events) {
      next.snapshot = replayEvents(next.snapshot, [event]);
      next.events.push(event);
    }
    const turn = { ...entry.turn, eventIds: [...entry.turn.eventIds, ...events.map((event) => event.id)] };
    next.turns = next.turns.map((item) => item.id === turn.id ? turn : item);
    validateSnapshot(next.snapshot);
    return { entry: { ...entry, turn, events: [...entry.events, ...events] }, record: next };
  }
  return {
    entry: {
      ...entry,
      turn: committed.record.turns.at(-1)!,
      events: [...entry.events, ...committed.record.events.slice(before.events.length)],
    },
    record: committed.record,
  };
}

export function clockAlreadyCommitted(entry: JournalEntry): boolean {
  return entry.events.some((event) => event.kind === "record_sim_tick");
}

export function stageClock(before: EngineRecord, cause: JournalEntry, changes: ProposedChange[]) {
  if (clockAlreadyCommitted(cause)) {
    return { entry: cause, record: before, replayed: true as const };
  }
  const campaignId = before.snapshot.campaigns[0].id;
  const next = structuredClone(before);
  const createdAt = new Date().toISOString();
  const events = changes.map((change, index) => {
    const eventId = `evt-clock-${cause.turn.id}-${index + 1}`;
    next.snapshot = replayEvents(next.snapshot, [{
      id: eventId,
      turnId: cause.turn.id,
      campaignId,
      idempotencyKey: cause.turn.idempotencyKey,
      kind: change.kind,
      payload: structuredClone(change) as unknown as Record<string, unknown>,
      createdAt,
    }]);
    return {
      id: eventId,
      turnId: cause.turn.id,
      campaignId,
      idempotencyKey: cause.turn.idempotencyKey,
      kind: change.kind,
      payload: structuredClone(change) as unknown as Record<string, unknown>,
      createdAt,
    };
  });
  next.events.push(...events);
  const turn = { ...cause.turn, eventIds: [...cause.turn.eventIds, ...events.map((event) => event.id)] };
  next.turns = next.turns.map((item) => item.id === turn.id ? turn : item);
  validateSnapshot(next.snapshot);
  const entry: JournalEntry = { ...cause, turn, events: [...cause.events, ...events] };
  return { entry, record: next, replayed: false as const };
}

// Rebuild only from this playthrough's accepted events. Never rerun a text command on reload.
export function applyPlayOverlay(record: EngineRecord, overlay?: PlayRecordOverlay | null): EngineRecord {
  if (!overlay) return record;
  const next = structuredClone(record);
  const deleted = new Set(overlay.deleted ?? []);
  if (deleted.size) {
    next.snapshot.entities = next.snapshot.entities.filter((entity) => !deleted.has(entity.id));
    for (const campaign of next.snapshot.campaigns) {
      ensureCampaignPlayState(campaign);
      campaign.createdIds = (campaign.createdIds ?? []).filter((id) => !deleted.has(id));
      for (const id of deleted) {
        delete campaign.locations[id];
        delete campaign.inventory[id];
        delete campaign.relationships[id];
        delete campaign.resources[id];
        delete campaign.statuses![id];
        delete campaign.heldItems![id];
      }
      campaign.bonds = (campaign.bonds ?? []).filter((bond) => !deleted.has(bond.fromId) && !deleted.has(bond.toId));
      for (const owner of Object.keys(campaign.inventory)) {
        campaign.inventory[owner] = (campaign.inventory[owner] ?? []).filter((id) => !deleted.has(id));
      }
      for (const owner of Object.keys(campaign.heldItems ?? {})) {
        campaign.heldItems![owner] = (campaign.heldItems![owner] ?? []).filter((item) => !deleted.has(item.itemId));
      }
      for (const [entityId, locationId] of Object.entries(campaign.locations)) {
        if (deleted.has(locationId)) delete campaign.locations[entityId];
      }
    }
    for (const entity of next.snapshot.entities) {
      for (const [key, value] of Object.entries(entity.fields)) {
        if (typeof value === "string" && deleted.has(value)) entity.fields[key] = null;
        if (Array.isArray(value)) entity.fields[key] = value.filter((id) => !deleted.has(id));
      }
    }
    next.snapshot.knowledge = next.snapshot.knowledge.filter((item) => !deleted.has(item.holderId) && (!item.subjectId || !deleted.has(item.subjectId)));
    for (const scene of next.snapshot.scenes) {
      scene.participantIds = scene.participantIds.filter((id) => !deleted.has(id));
      if (deleted.has(scene.locationId)) {
        const playerId = next.snapshot.campaigns[0]?.playerCharacterId;
        const fallback = playerId ? next.snapshot.campaigns[0]?.locations[playerId] : undefined;
        if (!fallback) throw new EngineError("That place cannot be deleted while the player is there.");
        scene.locationId = fallback;
      }
    }
  }
  for (const [id, edit] of Object.entries(overlay.edits ?? {})) {
    const entity = next.snapshot.entities.find((item) => item.id === id);
    if (!entity) continue;
    if (edit.name?.trim()) entity.name = edit.name.trim();
    if (edit.values) entity.fields = { ...entity.fields, ...structuredClone(edit.values) };
  }
  validateSnapshot(next.snapshot);
  return next;
}

export function restoreScene(world: World, storyId: string, actor: string, place: string | null, entries: JournalEntry[], initial?: InitialState, overlay?: PlayRecordOverlay | null) {
  const record = startScene(world, storyId, actor, entries[0]?.origin ?? place, initial);
  const campaignId = record.snapshot.campaigns[0].id;
  const seen = new Set<string>();
  const invalid = () => new EngineError("This turn history does not match the story.");
  for (const { turn, events, actorId, origin } of entries) {
    if (actorId !== actor || turn.campaignId !== campaignId || turn.status !== "committed" || !turn.id ||
        seen.has(turn.id) || turn.idempotencyKey !== `${campaignId}:${turn.id}` ||
        origin !== record.snapshot.scenes[0].locationId || events.length !== turn.eventIds.length) throw invalid();
    seen.add(turn.id);
    for (const [index, event] of events.entries()) {
      const p = event.payload;
      if (!event.id || seen.has(event.id) || event.id !== turn.eventIds[index] || event.turnId !== turn.id ||
          event.idempotencyKey !== turn.idempotencyKey || event.campaignId !== campaignId || p.kind !== event.kind) throw invalid();
      seen.add(event.id);
      const personaOk = event.kind === "update_entity" && isPersonaStateChange(p as unknown as ProposedChange, record.snapshot.scenes[0].participantIds);
      const playerOk = event.kind === "move" && p.entityId === actor ||
            event.kind === "transfer" && p.fromId === actor && p.resource === "marks" && Number.isSafeInteger(p.amount) &&
            p.toId !== actor && record.snapshot.scenes[0].participantIds.includes(String(p.toId)) ||
            event.kind === "advance_calendar" && Number.isSafeInteger(p.days) ||
            event.kind === "advance_time" && Number.isSafeInteger(p.minutes);
      const clockTick = events.some((item) => item.kind === "record_sim_tick");
      const clockOk = clockTick && (
            event.kind === "set_faction_state" || event.kind === "world_event" ||
            event.kind === "record_sim_tick" || event.kind === "set_knowledge" ||
            event.kind === "queue_news" || event.kind === "set_offscreen_npc" ||
            event.kind === "set_price" || event.kind === "set_event_cooldown" ||
            event.kind === "set_sim_minutes" || event.kind === "move" || event.kind === "open_thread");
      const storyOk = isNarratorStoryChange(p as unknown as ProposedChange, actor) || event.kind === "set_knowledge"
        || event.kind === "open_thread" || event.kind === "update_thread" || event.kind === "resolve_thread"
        || event.kind === "record_promise" || event.kind === "resolve_promise"
        || event.kind === "equip_item" || event.kind === "set_condition" || event.kind === "record_check"
        || event.kind === "advance_time";
      if (!(playerOk || clockOk || personaOk || storyOk)) throw invalid();
      record.snapshot = replayEvents(record.snapshot, [event]);
      record.events.push(event);
    }
    record.turns.push(turn);
  }
  validateSnapshot(record.snapshot);
  return applyPlayOverlay(record, overlay);
}