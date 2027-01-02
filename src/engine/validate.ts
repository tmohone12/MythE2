import type { FieldDef } from "@/world/types";
import { ensureCampaignPlayState, isCharacterStatus, isRelationshipType } from "./story-changes";
import { isHealthState } from "./sheet";
import { EngineError, type EngineSnapshot, type Entity } from "./types";

function entityById(snapshot: EngineSnapshot, id: string): Entity | undefined {
  return snapshot.entities.find((item) => item.id === id);
}

function assertTarget(snapshot: EngineSnapshot, field: FieldDef, targetId: string, selfId: string): void {
  const target = entityById(snapshot, targetId);
  if (!target) {
    throw new EngineError(`${field.label} points at a record that does not exist.`);
  }
  if (field.targetTypeId && target.typeId !== field.targetTypeId) {
    throw new EngineError(`${field.label} points at the wrong kind of record.`);
  }
  if (targetId === selfId && field.targetTypeId === target.typeId) {
    throw new EngineError(`${field.label} cannot point at the same record.`);
  }
}

export function validateSnapshot(snapshot: EngineSnapshot): void {
  const ids = new Set<string>();
  for (const entity of snapshot.entities) {
    if (!entity.id.trim()) throw new EngineError("Every record needs a stable id.");
    if (ids.has(entity.id)) throw new EngineError("Two records cannot share an id.");
    ids.add(entity.id);
    const type = snapshot.types.find((item) => item.id === entity.typeId);
    if (!type) throw new EngineError(`${entity.name} uses a type that does not exist.`);
    if (entity.layer === "world" && (entity.campaignId || entity.sceneId)) {
      throw new EngineError("World records cannot belong to a campaign or scene.");
    }
    if (entity.layer === "campaign" && !entity.campaignId) {
      throw new EngineError("Campaign records need a campaign id.");
    }
    if (entity.layer === "scene" && (!entity.campaignId || !entity.sceneId)) {
      throw new EngineError("Scene records need a campaign and a scene.");
    }
    for (const field of type.fields) {
      const value = entity.fields[field.key];
      if (field.kind === "reference" && typeof value === "string" && value) {
        assertTarget(snapshot, field, value, entity.id);
      }
      if (field.kind === "referenceList" && Array.isArray(value)) {
        for (const targetId of value) assertTarget(snapshot, field, targetId, entity.id);
      }
    }
  }

  for (const campaign of snapshot.campaigns) {
    if (!campaign.id.trim()) throw new EngineError("Every campaign needs a stable id.");
    if (!Number.isSafeInteger(campaign.calendarDay) || campaign.calendarDay < 1) throw new EngineError("Invalid campaign day.");
    for (const [owner, items] of Object.entries(campaign.inventory)) {
      if (!entityById(snapshot, owner) || !Array.isArray(items) || items.some(id => entityById(snapshot,id)?.typeId !== "type-item")) {
        throw new EngineError("Inventory contains a missing owner or item.");
      }
    }
    for (const [owner, links] of Object.entries(campaign.relationships)) {
      const character = entityById(snapshot,owner);
      const type = snapshot.types.find(item => item.id === character?.typeId);
      if (type?.designation !== "character") throw new EngineError("Missing relationship owner.");
      for (const [key, value] of Object.entries(links)) {
        const field = type.fields.find(item => item.key === key);
        if (!field || field.kind !== (Array.isArray(value) ? "referenceList" : "reference")) throw new EngineError("Invalid relationship.");
        for (const target of Array.isArray(value) ? value : [value]) assertTarget(snapshot,field,target,owner);
      }
    }
    for (const [entityId, locationId] of Object.entries(campaign.locations)) {
      if (!entityById(snapshot, entityId)) {
        throw new EngineError("A campaign location points at a missing character.");
      }
      const place = entityById(snapshot, locationId);
      const placeType = place ? snapshot.types.find((item) => item.id === place.typeId) : undefined;
      if (!place || placeType?.designation !== "place") {
        throw new EngineError("A campaign location must point at a real place.");
      }
    }
    for (const entityId of Object.keys(campaign.resources)) {
      if (!entityById(snapshot, entityId)) {
        throw new EngineError("A campaign resource belongs to a missing record.");
      }
    }
    campaign.simSeed ||= campaign.id;
    campaign.factions ??= {};
    campaign.worldEvents ??= [];
    campaign.simTicks ??= [];
    ensureCampaignPlayState(campaign);
    if (campaign.playerCharacterId) {
      const player = entityById(snapshot, campaign.playerCharacterId);
      const playerType = player ? snapshot.types.find((item) => item.id === player.typeId) : undefined;
      if (!player || playerType?.designation !== "character") {
        throw new EngineError("A campaign player must be a real character.");
      }
    }
    for (const [entityId, status] of Object.entries(campaign.statuses ?? {})) {
      if (!entityById(snapshot, entityId)) throw new EngineError("A campaign status points at a missing character.");
      if (!isCharacterStatus(status)) throw new EngineError("A campaign status is not allowed.");
    }
    for (const bond of campaign.bonds ?? []) {
      if (!entityById(snapshot, bond.fromId) || !entityById(snapshot, bond.toId)) {
        throw new EngineError("A relationship points at a missing character.");
      }
      if (!isRelationshipType(bond.type) || !bond.disposition.trim()) {
        throw new EngineError("A relationship needs a type and disposition.");
      }
    }
    for (const createdId of campaign.createdIds ?? []) {
      if (!entityById(snapshot, createdId)) throw new EngineError("A narrator-created record is missing.");
    }
    for (const thread of campaign.threads ?? []) {
      if (!thread.id.trim() || !thread.title.trim()) throw new EngineError("A thread needs a stable id and title.");
      for (const characterId of thread.characterIds) {
        if (!entityById(snapshot, characterId)) throw new EngineError("A thread points at a missing character.");
      }
      if (thread.placeId && entityById(snapshot, thread.placeId)?.typeId !== "type-place") {
        throw new EngineError("A thread points at a missing place.");
      }
    }
    for (const promise of campaign.promises ?? []) {
      if (!promise.id.trim() || !promise.what.trim()) throw new EngineError("A promise needs a stable id and text.");
      if (!entityById(snapshot, promise.fromId) || !entityById(snapshot, promise.toId)) {
        throw new EngineError("A promise points at a missing character.");
      }
    }
    for (const [owner, items] of Object.entries(campaign.heldItems ?? {})) {
      if (!entityById(snapshot, owner) || !Array.isArray(items)) throw new EngineError("Held items belong to a missing character.");
      for (const item of items) {
        if (!item?.itemId || entityById(snapshot, item.itemId)?.typeId !== "type-item") {
          throw new EngineError("Held items must point at real item records.");
        }
        if (item.quantity !== undefined && (!Number.isInteger(item.quantity) || item.quantity < 1)) {
          throw new EngineError("Held item quantity must be a positive whole number.");
        }
      }
    }
    for (const [entityId, health] of Object.entries(campaign.health ?? {})) {
      if (!entityById(snapshot, entityId) || !isHealthState(health)) {
        throw new EngineError("A campaign health state is not allowed.");
      }
    }
    if (campaign.clockMinutes !== undefined && (!Number.isInteger(campaign.clockMinutes) || campaign.clockMinutes < 0 || campaign.clockMinutes >= 1440)) {
      throw new EngineError("Campaign clock minutes must be within a day.");
    }
    for (const [factionId, runtime] of Object.entries(campaign.factions)) {
      const faction = entityById(snapshot, factionId);
      if (!faction || faction.typeId !== "type-faction") {
        throw new EngineError("Campaign faction state points at a missing faction.");
      }
      if (!Number.isInteger(runtime.pressureLevel) || runtime.pressureLevel < 0) {
        throw new EngineError("Faction pressure must be a whole number.");
      }
    }
    for (const event of campaign.worldEvents) {
      if (!event.id.trim() || !event.causeTurnId.trim()) throw new EngineError("A world event needs stable ids.");
      if (event.placeId && entityById(snapshot, event.placeId)?.typeId !== "type-place") {
        throw new EngineError("A world event points at a missing place.");
      }
    }
  }

  for (const scene of snapshot.scenes) {
    if (!snapshot.campaigns.some((campaign) => campaign.id === scene.campaignId)) {
      throw new EngineError("A scene must belong to a campaign.");
    }
    const place = entityById(snapshot, scene.locationId);
    const placeType = place ? snapshot.types.find((item) => item.id === place.typeId) : undefined;
    if (!place || placeType?.designation !== "place") {
      throw new EngineError("A scene must take place in a real place.");
    }
    for (const participantId of scene.participantIds) {
      if (!entityById(snapshot, participantId)) {
        throw new EngineError("A scene participant does not exist.");
      }
    }
  }

  for (const record of snapshot.knowledge) {
    if (!entityById(snapshot, record.holderId)) {
      throw new EngineError("Knowledge must belong to a real character.");
    }
    if (record.subjectId && !entityById(snapshot, record.subjectId)) {
      throw new EngineError("Knowledge points at a record that does not exist.");
    }
    if (!snapshot.campaigns.some((campaign) => campaign.id === record.campaignId)) {
      throw new EngineError("Knowledge must belong to a campaign.");
    }
  }
}