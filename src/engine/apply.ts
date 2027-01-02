import { newId } from "@/world/ids";
import {
  canSpeakOrAct,
  ensureCampaignPlayState,
  statusOf,
  findCloseName,
  findPromise,
  findThread,
  namesAreClose,
  isCharacterStatus,
  isPromiseStatus,
  isRelationshipType,
  isThreadKind,
  addParticipant,
  characterLocatedExactlyAt,
  npcMoveRemovesFromScene,
  participantsAfterPlayerArrival,
  removeParticipant,
} from "./story-changes";
import { EngineError, type EngineSnapshot, type LedgerEvent, type ProposedChange, type TurnProposal, type TurnRecord, type TurnResult } from "./types";
import { validateSnapshot } from "./validate";
import { formatClock } from "./travel";
import { healthFromStatus, isHealthState, statusFromHealth } from "./sheet";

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
  ensureCampaignPlayState(found);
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
  if (change.kind === "advance_time") {
    if (!Number.isInteger(change.minutes) || change.minutes <= 0 || change.minutes > 24 * 60) {
      throw new EngineError("Time can only move forward by 1 to 1440 minutes.");
    }
    return;
  }
  if (change.kind === "move") {
    const mover = entity(snapshot, change.entityId);
    const moverType = snapshot.types.find((item) => item.id === mover.typeId);
    if (moverType?.designation !== "character") throw new EngineError("Only a character can move.");
    if (!canSpeakOrAct(current, change.entityId)) throw new EngineError("A dead character cannot move or act.");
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
    if (change.attitudeToPlayer !== undefined && (!Number.isInteger(change.attitudeToPlayer) || change.attitudeToPlayer < -100 || change.attitudeToPlayer > 100)) {
      throw new EngineError("Faction attitude must be a whole number from -100 to 100.");
    }
    return;
  }
  if (change.kind === "queue_news") {
    if (!change.item?.id?.trim() || !change.item.text?.trim()) throw new EngineError("News needs a stable id and text.");
    return;
  }
  if (change.kind === "set_offscreen_npc") {
    entity(snapshot, change.npc.characterId);
    if (change.npc.targetPlaceId) entity(snapshot, change.npc.targetPlaceId);
    return;
  }
  if (change.kind === "set_price") {
    if (!change.key.trim() || !Number.isInteger(change.amount) || change.amount < 0) {
      throw new EngineError("A price needs a key and a whole amount.");
    }
    return;
  }
  if (change.kind === "set_event_cooldown") {
    if (!change.templateId.trim() || !Number.isInteger(change.atMinutes) || change.atMinutes < 0) {
      throw new EngineError("An event cooldown needs a template id and time.");
    }
    return;
  }
  if (change.kind === "set_sim_minutes") {
    if (!Number.isInteger(change.minutes) || change.minutes < 0) throw new EngineError("Simulation minutes must be a whole number.");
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
  if (change.kind === "create_character") {
    if (!change.id.trim() || !change.slug.trim() || !change.name.trim()) throw new EngineError("A new character needs a stable id, slug, and name.");
    if (snapshot.entities.some((item) => item.id === change.id || item.slug === change.slug)) {
      throw new EngineError("That character id or slug is already used.");
    }
    const close = findCloseName(snapshot, change.name, "character");
    if (close) throw new EngineError(`"${change.name}" is too close to existing character ${close.name}. Use that record.`);
    const place = entity(snapshot, change.placeId);
    if (snapshot.types.find((item) => item.id === place.typeId)?.designation !== "place") {
      throw new EngineError("A new character needs a real place.");
    }
    if (change.raceId) {
      const race = entity(snapshot, change.raceId);
      if (race.typeId !== "type-race") throw new EngineError("A new character's race must be an existing race.");
    }
    if (change.cultureId) {
      const culture = entity(snapshot, change.cultureId);
      if (culture.typeId !== "type-culture") throw new EngineError("A new character's culture must be an existing culture.");
    }
    for (const bloodlineId of change.bloodlineIds ?? []) {
      const bloodline = entity(snapshot, bloodlineId);
      if (bloodline.typeId !== "type-bloodline") throw new EngineError("A new character's bloodline must be an existing bloodline.");
    }
    if (!change.description.trim() || !change.appearance.trim()) throw new EngineError("A new character needs a description and appearance.");
    return;
  }
  if (change.kind === "create_place") {
    if (!change.id.trim() || !change.slug.trim() || !change.name.trim()) throw new EngineError("A new place needs a stable id, slug, and name.");
    if (snapshot.entities.some((item) => item.id === change.id || item.slug === change.slug)) {
      throw new EngineError("That place id or slug is already used.");
    }
    const close = findCloseName(snapshot, change.name, "place");
    if (close) throw new EngineError(`"${change.name}" is too close to existing place ${close.name}. Use that record.`);
    const parent = entity(snapshot, change.parentId);
    if (snapshot.types.find((item) => item.id === parent.typeId)?.designation !== "place") {
      throw new EngineError("A new place needs an existing parent place.");
    }
    if (!change.description.trim()) throw new EngineError("A new place needs a description.");
    return;
  }
  if (change.kind === "set_status") {
    const target = entity(snapshot, change.entityId);
    if (snapshot.types.find((item) => item.id === target.typeId)?.designation !== "character") {
      throw new EngineError("Status belongs to a character.");
    }
    if (!isCharacterStatus(change.status)) throw new EngineError("Status must be alive, injured, dead, missing, or imprisoned.");
    return;
  }
  if (change.kind === "set_relationship") {
    const from = entity(snapshot, change.fromId);
    const to = entity(snapshot, change.toId);
    if (snapshot.types.find((item) => item.id === from.typeId)?.designation !== "character") {
      throw new EngineError("A relationship needs a real character.");
    }
    if (snapshot.types.find((item) => item.id === to.typeId)?.designation !== "character") {
      throw new EngineError("A relationship needs a real character.");
    }
    if (change.fromId === change.toId) throw new EngineError("A character cannot form a relationship with themselves.");
    if (!isRelationshipType(change.type)) throw new EngineError("That relationship type is not allowed.");
    if (!change.disposition.trim()) throw new EngineError("A relationship needs disposition text.");
    return;
  }
  if (change.kind === "gain_item") {
    const holder = entity(snapshot, change.characterId);
    if (snapshot.types.find((item) => item.id === holder.typeId)?.designation !== "character") {
      throw new EngineError("Only a character can gain an item.");
    }
    if (!canSpeakOrAct(current, change.characterId)) throw new EngineError("A dead character cannot gain an item.");
    if (!change.itemId.trim() || !change.name.trim()) throw new EngineError("A gained item needs a stable id and name.");
    if (change.quantity !== undefined && (!Number.isInteger(change.quantity) || change.quantity < 1 || change.quantity > 999)) {
      throw new EngineError("Item quantity must be a whole number from 1 to 999.");
    }
    const existing = snapshot.entities.find((item) => item.id === change.itemId);
    if (existing && existing.typeId !== "type-item") throw new EngineError("That item id belongs to another kind of record.");
    if (!existing) {
      const close = findCloseName(snapshot, change.name, null, "type-item");
      if (close && close.id !== change.itemId) throw new EngineError(`"${change.name}" is too close to existing item ${close.name}. Use that record.`);
    }
    return;
  }
  if (change.kind === "lose_item") {
    const holder = entity(snapshot, change.characterId);
    if (snapshot.types.find((item) => item.id === holder.typeId)?.designation !== "character") {
      throw new EngineError("Only a character can lose an item.");
    }
    const held = current.heldItems?.[change.characterId] ?? [];
    const inventory = current.inventory[change.characterId] ?? [];
    if (!held.some((item) => item.itemId === change.itemId) && !inventory.includes(change.itemId)) {
      throw new EngineError("That character does not hold that item.");
    }
    if (change.quantity !== undefined && (!Number.isInteger(change.quantity) || change.quantity < 1)) {
      throw new EngineError("A lost quantity must be a positive whole number.");
    }
    return;
  }
  if (change.kind === "equip_item") {
    const holder = entity(snapshot, change.characterId);
    if (snapshot.types.find((item) => item.id === holder.typeId)?.designation !== "character") {
      throw new EngineError("Only a character can equip an item.");
    }
    const held = current.heldItems?.[change.characterId] ?? [];
    if (!held.some((item) => item.itemId === change.itemId) && !(current.inventory[change.characterId] ?? []).includes(change.itemId)) {
      throw new EngineError("That character does not hold that item.");
    }
    return;
  }
  if (change.kind === "set_condition") {
    const target = entity(snapshot, change.entityId);
    if (snapshot.types.find((item) => item.id === target.typeId)?.designation !== "character") {
      throw new EngineError("Condition belongs to a character.");
    }
    if (!isHealthState(change.health)) throw new EngineError("Health must be healthy, hurt, badly hurt, incapacitated, or dead.");
    return;
  }
  if (change.kind === "record_check") {
    if (!change.check?.label || !Number.isInteger(change.check.roll)) throw new EngineError("A check needs a rolled result.");
    return;
  }
  if (change.kind === "open_thread") {
    if (!change.id.trim() || !change.title.trim() || !change.summary.trim()) {
      throw new EngineError("A new thread needs a stable id, title, and summary.");
    }
    if (!isThreadKind(change.threadKind)) throw new EngineError("A thread kind must be quest, mystery, goal, or other.");
    if (current.threads!.some((item) => item.id === change.id || namesAreClose(item.title, change.title))) {
      throw new EngineError("That thread is already open or too close to an existing thread.");
    }
    for (const characterId of change.characterIds) {
      const person = entity(snapshot, characterId);
      if (snapshot.types.find((item) => item.id === person.typeId)?.designation !== "character") {
        throw new EngineError("A thread must name real characters.");
      }
    }
    if (change.placeId) {
      const place = entity(snapshot, change.placeId);
      if (snapshot.types.find((item) => item.id === place.typeId)?.designation !== "place") {
        throw new EngineError("A thread place must be a real place.");
      }
    }
    return;
  }
  if (change.kind === "update_thread") {
    const thread = findThread(current, change.threadId);
    if (!thread) throw new EngineError("That thread does not exist.");
    if (thread.status !== "open") throw new EngineError("A resolved thread cannot be updated.");
    if (change.summary !== undefined && !change.summary.trim()) throw new EngineError("A thread update needs summary text.");
    for (const characterId of change.characterIds ?? []) entity(snapshot, characterId);
    if (change.placeId) entity(snapshot, change.placeId);
    return;
  }
  if (change.kind === "resolve_thread") {
    const thread = findThread(current, change.threadId);
    if (!thread) throw new EngineError("That thread does not exist.");
    if (thread.status === "resolved") throw new EngineError("That thread is already resolved.");
    return;
  }
  if (change.kind === "record_promise") {
    if (!change.id.trim() || !change.what.trim()) throw new EngineError("A promise needs a stable id and what was promised.");
    const from = entity(snapshot, change.fromId);
    const to = entity(snapshot, change.toId);
    if (snapshot.types.find((item) => item.id === from.typeId)?.designation !== "character") {
      throw new EngineError("A promise needs a real character who promised.");
    }
    if (snapshot.types.find((item) => item.id === to.typeId)?.designation !== "character") {
      throw new EngineError("A promise needs a real character who received it.");
    }
    if (change.fromId === change.toId) throw new EngineError("A character cannot promise themselves.");
    if (change.dueDay !== null && (!Number.isInteger(change.dueDay) || change.dueDay < 1)) {
      throw new EngineError("A promise due day must be a whole campaign day.");
    }
    if (current.promises!.some((item) => item.id === change.id)) throw new EngineError("That promise is already recorded.");
    return;
  }
  if (change.kind === "resolve_promise") {
    const promise = findPromise(current, change.promiseId);
    if (!promise) throw new EngineError("That promise does not exist.");
    if (promise.status !== "open") throw new EngineError("That promise is already closed.");
    if (!isPromiseStatus(change.status)) {
      throw new EngineError("A promise can be kept, broken, or released.");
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
    current.clockMinutes ??= 8 * 60;
    for (const scene of snapshot.scenes.filter((item) => item.campaignId === campaignId)) {
      scene.timeLabel = formatClock(current.calendarDay, current.clockMinutes);
    }
    return;
  }
  if (change.kind === "advance_time") {
    current.clockMinutes = (current.clockMinutes ?? 8 * 60) + change.minutes;
    while (current.clockMinutes >= 1440) {
      current.clockMinutes -= 1440;
      current.calendarDay += 1;
    }
    for (const scene of snapshot.scenes.filter((item) => item.campaignId === campaignId)) {
      scene.timeLabel = formatClock(current.calendarDay, current.clockMinutes);
    }
    return;
  }
  if (change.kind === "move") {
    current.locations[change.entityId] = change.locationId;
    const scene = snapshot.scenes.find((item) => item.campaignId === campaignId);
    // Only the player character carries the scene. An NPC move changes who is present.
    if (scene && current.playerCharacterId && change.entityId === current.playerCharacterId) {
      scene.locationId = change.locationId;
      scene.participantIds = participantsAfterPlayerArrival(snapshot, campaignId);
    } else if (scene) {
      if (change.locationId === scene.locationId && characterLocatedExactlyAt(snapshot, campaignId, change.entityId, scene.locationId)) {
        addParticipant(snapshot, campaignId, change.entityId);
      } else if (npcMoveRemovesFromScene(snapshot, scene.locationId, change.locationId)) {
        removeParticipant(snapshot, campaignId, change.entityId);
      }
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
      strength: change.strength ?? current.factions[change.factionId]?.strength,
      attitudeToPlayer: change.attitudeToPlayer ?? current.factions[change.factionId]?.attitudeToPlayer,
      attitudes: change.attitudes ?? current.factions[change.factionId]?.attitudes,
      projects: change.projects ?? current.factions[change.factionId]?.projects,
    };
    return;
  }
  if (change.kind === "queue_news") {
    current.newsQueue ??= [];
    if (!current.newsQueue.some((item) => item.id === change.item.id)) {
      current.newsQueue.push(structuredClone(change.item));
    }
    return;
  }
  if (change.kind === "set_offscreen_npc") {
    current.offscreen ??= {};
    current.offscreen[change.npc.characterId] = structuredClone(change.npc);
    return;
  }
  if (change.kind === "set_price") {
    current.prices ??= {};
    current.prices[change.key] = change.amount;
    return;
  }
  if (change.kind === "set_event_cooldown") {
    current.eventCooldowns ??= {};
    current.eventCooldowns[change.templateId] = change.atMinutes;
    return;
  }
  if (change.kind === "set_sim_minutes") {
    current.simMinutes = change.minutes;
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
  if (change.kind === "create_character") {
    snapshot.entities.push({
      id: change.id,
      typeId: "type-character",
      layer: "campaign",
      campaignId,
      sceneId: null,
      slug: change.slug,
      name: change.name.trim(),
      fields: {
        inventory: [],
        bio: change.description.trim(),
        appearance: change.appearance.trim(),
        race: change.raceId || null,
        culture: change.cultureId || null,
        bloodlines: [...(change.bloodlineIds ?? [])],
        gods: [],
        home: change.placeId,
        socialRank: change.role.trim(),
        persona: change.persona.trim(),
        voice: change.voice.trim(),
        motives: change.motives.trim(),
      },
      lore: [change.description.trim(), change.appearance.trim()].filter(Boolean).join("\n\n"),
    });
    current.locations[change.id] = change.placeId;
    current.inventory[change.id] = [];
    current.relationships[change.id] = {};
    current.resources[change.id] = { marks: 0 };
    current.statuses![change.id] = "alive";
    current.heldItems![change.id] = [];
    current.createdIds!.push(change.id);
    const scene = snapshot.scenes.find((item) => item.campaignId === campaignId);
    if (scene && change.placeId === scene.locationId) {
      addParticipant(snapshot, campaignId, change.id);
    }
    return;
  }
  if (change.kind === "create_place") {
    snapshot.entities.push({
      id: change.id,
      typeId: "type-place",
      layer: "campaign",
      campaignId,
      sceneId: null,
      slug: change.slug,
      name: change.name.trim(),
      fields: {
        explanation: change.description.trim(),
        parent: change.parentId,
        kind: change.placeKind.trim() || "other",
        summary: change.description.trim(),
      },
      lore: change.description.trim(),
    });
    current.createdIds!.push(change.id);
    return;
  }
  if (change.kind === "set_status") {
    current.statuses![change.entityId] = change.status;
    current.health![change.entityId] = healthFromStatus(change.status, current.health?.[change.entityId] ?? "healthy");
    const playerId = current.playerCharacterId;
    if (change.entityId === playerId) return;
    if (change.status === "missing" || change.status === "dead" || change.status === "imprisoned") {
      removeParticipant(snapshot, campaignId, change.entityId);
      return;
    }
    const scene = snapshot.scenes.find((item) => item.campaignId === campaignId);
    if (scene && current.locations[change.entityId] === scene.locationId) {
      addParticipant(snapshot, campaignId, change.entityId);
    }
    return;
  }
  if (change.kind === "set_relationship") {
    const bonds = current.bonds!;
    const existingBond = bonds.find((item) => item.fromId === change.fromId && item.toId === change.toId);
    if (existingBond) {
      existingBond.type = change.type;
      existingBond.disposition = change.disposition.trim();
    } else {
      bonds.push({
        fromId: change.fromId,
        toId: change.toId,
        type: change.type,
        disposition: change.disposition.trim(),
      });
    }
    return;
  }
  if (change.kind === "gain_item") {
    if (!snapshot.entities.some((item) => item.id === change.itemId)) {
      snapshot.entities.push({
        id: change.itemId,
        typeId: "type-item",
        layer: "campaign",
        campaignId,
        sceneId: null,
        slug: change.slug,
        name: change.name.trim(),
        fields: {
          explanation: change.description.trim() || change.name.trim(),
          properties: change.properties?.trim() || "",
        },
        lore: change.description.trim() || change.name.trim(),
      });
      current.createdIds!.push(change.itemId);
    }
    current.inventory[change.characterId] ??= [];
    if (!current.inventory[change.characterId].includes(change.itemId)) {
      current.inventory[change.characterId].push(change.itemId);
    }
    current.heldItems![change.characterId] ??= [];
    const existingHeld = current.heldItems![change.characterId].find((item) => item.itemId === change.itemId);
    if (existingHeld) {
      existingHeld.quantity = (existingHeld.quantity ?? 1) + (change.quantity ?? 1);
      if (change.description) existingHeld.description = change.description;
      if (change.properties) existingHeld.properties = change.properties;
      if (change.equipped) existingHeld.equipped = true;
    } else {
      current.heldItems![change.characterId].push({
        itemId: change.itemId,
        name: change.name.trim(),
        description: change.description.trim(),
        quantity: change.quantity ?? 1,
        equipped: Boolean(change.equipped),
        properties: change.properties?.trim() || "",
      });
    }
    return;
  }
  if (change.kind === "lose_item") {
    const held = current.heldItems![change.characterId] ?? [];
    const currentItem = held.find((item) => item.itemId === change.itemId);
    const remaining = (currentItem?.quantity ?? 1) - (change.quantity ?? currentItem?.quantity ?? 1);
    if (currentItem && remaining > 0) {
      currentItem.quantity = remaining;
      return;
    }
    current.inventory[change.characterId] = (current.inventory[change.characterId] ?? []).filter((id) => id !== change.itemId);
    current.heldItems![change.characterId] = held.filter((item) => item.itemId !== change.itemId);
    return;
  }
  if (change.kind === "equip_item") {
    current.heldItems![change.characterId] ??= [];
    const item = current.heldItems![change.characterId].find((entry) => entry.itemId === change.itemId);
    if (item) item.equipped = change.equipped;
    return;
  }
  if (change.kind === "set_condition") {
    current.health![change.entityId] = change.health;
    if (change.injuries) current.injuries![change.entityId] = change.injuries.map((item) => item.trim()).filter(Boolean).slice(0, 6);
    if (change.effects) current.effects![change.entityId] = change.effects.map((item) => item.trim()).filter(Boolean).slice(0, 6);
    current.statuses![change.entityId] = statusFromHealth(change.health, statusOf(current, change.entityId));
    return;
  }
  if (change.kind === "record_check") {
    return;
  }
  if (change.kind === "open_thread") {
    current.threads!.push({
      id: change.id,
      title: change.title.trim(),
      kind: change.threadKind,
      status: "open",
      summary: change.summary.trim(),
      characterIds: [...change.characterIds],
      placeId: change.placeId,
      openedTurnId: eventId,
      updatedTurnId: eventId,
    });
    return;
  }
  if (change.kind === "update_thread") {
    const thread = findThread(current, change.threadId);
    if (!thread) throw new EngineError("That thread does not exist.");
    if (change.summary?.trim()) thread.summary = change.summary.trim();
    if (change.characterIds) thread.characterIds = [...change.characterIds];
    if (change.placeId !== undefined) thread.placeId = change.placeId;
    thread.updatedTurnId = eventId;
    return;
  }
  if (change.kind === "resolve_thread") {
    const thread = findThread(current, change.threadId);
    if (!thread) throw new EngineError("That thread does not exist.");
    thread.status = "resolved";
    if (change.outcome.trim()) thread.summary = change.outcome.trim();
    thread.updatedTurnId = eventId;
    return;
  }
  if (change.kind === "record_promise") {
    current.promises!.push({
      id: change.id,
      fromId: change.fromId,
      toId: change.toId,
      what: change.what.trim(),
      dueLabel: change.dueLabel.trim(),
      dueDay: change.dueDay,
      status: "open",
      recordedTurnId: eventId,
    });
    return;
  }
  if (change.kind === "resolve_promise") {
    const promise = findPromise(current, change.promiseId);
    if (!promise) throw new EngineError("That promise does not exist.");
    promise.status = change.status;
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
