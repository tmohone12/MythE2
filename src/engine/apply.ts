import { newId } from "@/world/ids";
import { EngineError, type EngineSnapshot, type LedgerEvent, type ProposedChange, type TurnProposal, type TurnRecord, type TurnResult } from "./types";
import { validateSnapshot } from "./validate";

function entity(snapshot: EngineSnapshot, id: string) {
  const found = snapshot.entities.find((item) => item.id === id);
  if (!found) throw new EngineError("That record does not exist.");
  return found;
}

function campaign(snapshot: EngineSnapshot, id: string) {
  const found = snapshot.campaigns.find((item) => item.id === id);
  if (!found) throw new EngineError("That campaign does not exist.");
  found.simSeed ||= found.id;
  found.factions ??= {};
  found.worldEvents ??= [];
  found.simTicks ??= [];
  return found;
}

function assertReference(snapshot: EngineSnapshot, entityId: string, field: string, targetId: string) {
  const source = entity(snapshot, entityId);
  const type = snapshot.types.find((item) => item.id === source.typeId);
  const def = type?.fields.find((item) => item.key === field);
  if (!def || (def.kind !== "reference" && def.kind !== "referenceList")) return;
  const target = snapshot.entities.find((item) => item.id === targetId);
  if (!target) throw new EngineError(`${def.label} points at a record that does not exist.`);
  if (def.targetTypeId && target.typeId !== def.targetTypeId) {
    throw new EngineError(`${def.label} points at the wrong kind of record.`);
  }
}

export function validateChange(snapshot: EngineSnapshot, campaignId: string, change: ProposedChange): void {
  const current = campaign(snapshot, campaignId);
  if (change.kind === "transfer") {
    if (!Number.isFinite(change.amount) || change.amount <= 0) {
      throw new EngineError("A transfer needs a positive amount.");
    }
    entity(snapshot, change.fromId);
    entity(snapshot, change.toId);
    const held = current.resources[change.fromId]?.[change.resource] ?? 0;
    if (held < change.amount) throw new EngineError("There is not enough to transfer.");
    return;
  }
  if (change.kind === "advance_calendar") {
    if (!Number.isInteger(change.days) || change.days <= 0) {
      throw new EngineError("The calendar can only move forward by whole days.");
    }
    return;
  }
  if (change.kind === "move") {
    entity(snapshot, change.entityId);
    const place = entity(snapshot, change.locationId);
    const placeType = snapshot.types.find((item) => item.id === place.typeId);
    if (placeType?.designation !== "place") throw new EngineError("A move needs a real place.");
    return;
  }
  if (change.kind === "update_entity") {
    const target = entity(snapshot, change.entityId);
    const fields = change.fields ?? {};
    for (const [key, value] of Object.entries(fields)) {
      if (typeof value === "string") assertReference(snapshot, target.id, key, value);
      if (Array.isArray(value)) {
        for (const item of value) assertReference(snapshot, target.id, key, item);
      }
    }
    return;
  }
  if (change.kind === "set_faction_state") {
    const faction = entity(snapshot, change.factionId);
    if (faction.typeId !== "type-faction") throw new EngineError("Faction state needs a faction record.");
    if (!Number.isInteger(change.stock) || change.stock < 0) throw new EngineError("Faction stock must be a whole number.");
    if (!Number.isInteger(change.pressureLevel) || change.pressureLevel < 0) {
      throw new EngineError("Faction pressure must be a whole number.");
    }
    return;
  }
  if (change.kind === "world_event") {
    if (!change.eventId.trim() || !change.causeTurnId.trim() || !change.candidateId.trim()) {
      throw new EngineError("A world event needs stable ids.");
    }
    if (!change.summary.trim()) throw new EngineError("A world event needs a summary.");
    if (change.placeId) {
      const place = entity(snapshot, change.placeId);
      const placeType = snapshot.types.find((item) => item.id === place.typeId);
      if (placeType?.designation !== "place") throw new EngineError("A world event needs a real place.");
    }
    for (const factionId of change.factionIds) {
      const faction = entity(snapshot, factionId);
      if (faction.typeId !== "type-faction") throw new EngineError("A world event must name real factions.");
    }
    if (current.worldEvents.some((item) => item.id === change.eventId)) {
      throw new EngineError("That world event is already recorded.");
    }
    return;
  }
  if (change.kind === "record_sim_tick") {
    if (!change.tick?.id || !change.tick.causeTurnId) throw new EngineError("A sim tick needs stable ids.");
    if (current.simTicks.some((item) => item.id === change.tick.id)) {
      throw new EngineError("That sim tick is already recorded.");
    }
    return;
  }
  if (change.kind !== "set_knowledge") throw new EngineError("Unsupported change.");
  entity(snapshot, change.holderId);
  if (change.subjectId) entity(snapshot, change.subjectId);
  if (!change.statement.trim()) throw new EngineError("Knowledge needs a statement.");
}

function applyChange(snapshot: EngineSnapshot, campaignId: string, change: ProposedChange, eventId: string): void {
  validateChange(snapshot, campaignId, change);
  const current = campaign(snapshot, campaignId);
  if (change.kind === "transfer") {
    current.resources[change.fromId] ??= {};
    current.resources[change.toId] ??= {};
    current.resources[change.fromId][change.resource] =
      (current.resources[change.fromId][change.resource] ?? 0) - change.amount;
    current.resources[change.toId][change.resource] =
      (current.resources[change.toId][change.resource] ?? 0) + change.amount;
    return;
  }
  if (change.kind === "advance_calendar") {
    current.calendarDay += change.days;
    for (const scene of snapshot.scenes.filter((item) => item.campaignId === campaignId)) {
      scene.timeLabel = `Day ${current.calendarDay}`;
    }
    return;
  }
  if (change.kind === "move") {
    current.locations[change.entityId] = change.locationId;
    const scene = snapshot.scenes.find((item) => item.campaignId === campaignId);
    if (scene && scene.participantIds.includes(change.entityId)) {
      scene.locationId = change.locationId;
      scene.participantIds = Object.entries(current.locations)
        .filter(([, locationId]) => locationId === change.locationId)
        .map(([entityId]) => entityId);
    }
    return;
  }
  if (change.kind === "update_entity") {
    const target = entity(snapshot, change.entityId);
    if (change.name?.trim()) target.name = change.name.trim();
    if (change.fields) target.fields = { ...target.fields, ...structuredClone(change.fields) };
    if (typeof change.lore === "string") target.lore = change.lore;
    return;
  }
  if (change.kind === "set_faction_state") {
    current.factions[change.factionId] = {
      ...(current.factions[change.factionId] ?? {
        id: change.factionId,
        pressureThreshold: 1,
        pressureKind: "pressure",
      }),
      id: change.factionId,
      stock: change.stock,
      pressureLevel: change.pressureLevel,
      fired: change.fired,
    };
    return;
  }
  if (change.kind === "world_event") {
    current.worldEvents.push({
      id: change.eventId,
      causeTurnId: change.causeTurnId,
      candidateId: change.candidateId,
      day: change.day,
      factionIds: [...change.factionIds],
      placeId: change.placeId,
      summary: change.summary.trim(),
      flavor: change.flavor.trim(),
      secret: change.secret,
    });
    return;
  }
  if (change.kind === "record_sim_tick") {
    current.simTicks.push(structuredClone(change.tick));
    return;
  }
  const existing = snapshot.knowledge.find(
    (item) => item.campaignId === campaignId && item.holderId === change.holderId &&
      item.statement === change.statement.trim(),
  );
  if (existing) {
    existing.believedTrue = change.believedTrue;
    existing.visibility = change.visibility;
    existing.subjectId = change.subjectId;
    return;
  }
  snapshot.knowledge.push({
    // Replay must recreate the same record without trusting a caller-supplied knowledge ID.
    id: `know-${eventId}`,
    campaignId,
    holderId: change.holderId,
    subjectId: change.subjectId,
    statement: change.statement.trim(),
    believedTrue: change.believedTrue,
    visibility: change.visibility,
  });
}

export function findCommittedTurn(
  turns: TurnRecord[],
  idempotencyKey: string,
): TurnRecord | undefined {
  return turns.find((turn) => turn.idempotencyKey === idempotencyKey && turn.status === "committed");
}

export function commitProposal(
  snapshot: EngineSnapshot,
  turns: TurnRecord[],
  proposal: TurnProposal,
  eventIdFor?: (index: number, change: ProposedChange) => string,
): { result: TurnResult; events: LedgerEvent[]; snapshot: EngineSnapshot; turns: TurnRecord[] } {
  const existing = findCommittedTurn(turns, proposal.idempotencyKey);
  if (existing) {
    return {
      result: { turn: existing, snapshot: structuredClone(snapshot), replayed: true },
      events: [],
      snapshot,
      turns,
    };
  }
  if (proposal.changes.length === 0) throw new EngineError("A turn needs at least one change.");
  const next = structuredClone(snapshot);
  const createdAt = new Date().toISOString();
  const events: LedgerEvent[] = [];
  for (const [index, change] of proposal.changes.entries()) {
    const eventId = eventIdFor?.(index, change) ?? newId("evt");
    applyChange(next, proposal.campaignId, change, eventId);
    validateSnapshot(next);
    events.push({
      id: eventId,
      turnId: proposal.turnId,
      campaignId: proposal.campaignId,
      idempotencyKey: proposal.idempotencyKey,
      kind: change.kind,
      payload: structuredClone(change) as unknown as Record<string, unknown>,
      createdAt,
    });
  }
  const turn: TurnRecord = {
    id: proposal.turnId,
    campaignId: proposal.campaignId,
    idempotencyKey: proposal.idempotencyKey,
    status: "committed",
    eventIds: events.map((event) => event.id),
    createdAt,
  };
  return {
    result: { turn, snapshot: structuredClone(next), replayed: false },
    events,
    snapshot: next,
    turns: [...turns, turn],
  };
}

export function replayEvents(start: EngineSnapshot, events: LedgerEvent[]): EngineSnapshot {
  const next = structuredClone(start);
  for (const event of events) {
    if (event.kind === "seed" || event.kind === "world_saved") continue;
    applyChange(next, event.campaignId, event.payload as unknown as ProposedChange, event.id);
  }
  return next;
}
