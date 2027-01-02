import { getType } from "@/world/lookup";
import { factionRuntimeFromWorld } from "@/world/factions";
import { createSampleWorld, SAMPLE_WORLD_ID } from "@/world/seed";
import type { World, WorldFile } from "@/world/types";
import type { CampaignState, EngineSnapshot, Entity, KnowledgeRecord, SceneState } from "./types";
import { validateSnapshot } from "./validate";

export const SAMPLE_CAMPAIGN_ID = "campaign-ember-coast";
export const SAMPLE_SCENE_ID = "scene-emberhold";

function loreOf(file: WorldFile): string {
  const explanation = file.values.explanation;
  if (typeof explanation === "string" && explanation.trim()) return explanation;
  const bio = typeof file.values.bio === "string" ? file.values.bio : "";
  const appearance = typeof file.values.appearance === "string" ? file.values.appearance : "";
  return [bio, appearance].filter(Boolean).join("\n\n");
}

export function entityFromFile(file: WorldFile, layer: Entity["layer"] = "world"): Entity {
  return {
    id: file.id,
    typeId: file.typeId,
    layer,
    campaignId: null,
    sceneId: null,
    slug: file.slug,
    name: file.name,
    fields: structuredClone(file.values),
    lore: loreOf(file),
  };
}

export function engineFromWorld(world: World): EngineSnapshot {
  const entities = world.files.map((file) => entityFromFile(file, "world"));
  const campaign = sampleCampaign(world);
  const scene = sampleScene(world, campaign);
  return {
    worldId: world.id || SAMPLE_WORLD_ID,
    worldName: world.name,
    worldSummary: world.summary,
    types: structuredClone(world.types),
    entities,
    knowledge: sampleKnowledge(campaign.id, new Set(entities.map((entity) => entity.id))),
    campaigns: [campaign],
    scenes: [scene],
  };
}

function sampleCampaign(world: World): CampaignState {
  const locations: Record<string, string> = {};
  const resources: Record<string, Record<string, number>> = {};
  const inventory: CampaignState["inventory"] = {};
  const relationships: CampaignState["relationships"] = {};
  for (const file of world.files) {
    const type = getType(world, file.typeId);
    if (type?.designation !== "character") continue;
    if (typeof file.values.home === "string" && file.values.home) locations[file.id] = file.values.home;
    inventory[file.id] = [];
    relationships[file.id] = {};
    for (const field of type.fields) {
      const value = file.values[field.key];
      if (field.kind === "referenceList" && field.targetTypeId === "type-item" && Array.isArray(value)) {
        inventory[file.id].push(...value);
      } else if (field.key !== "home" && (field.kind === "reference" || field.kind === "referenceList") &&
                 (typeof value === "string" || Array.isArray(value)) && value.length) {
        relationships[file.id][field.key] = structuredClone(value);
      }
    }
    resources[file.id] = { marks: file.id === "char-aurion" ? 10 : file.id === "char-lysara" ? 4 : 3 };
  }
  return {
    id: SAMPLE_CAMPAIGN_ID,
    worldId: world.id || SAMPLE_WORLD_ID,
    name: "Ember Coast playthrough",
    calendarDay: 1,
    resources,
    inventory,
    relationships,
    locations,
    simSeed: SAMPLE_CAMPAIGN_ID,
    factions: factionRuntimeFromWorld(world),
    worldEvents: [],
    simTicks: [],
    statuses: {},
    bonds: [],
    createdIds: [],
    heldItems: {},
    threads: [],
    promises: [],
    clockMinutes: 18 * 60,
    health: {},
    injuries: {},
    effects: {},
  };
}

function sampleScene(world: World, campaign: CampaignState): SceneState {
  const places = world.files.filter((file) => getType(world, file.typeId)?.designation === "place");
  const locationId =
    places.find((file) => file.id === "place-emberhold")?.id ??
    places[0]?.id ??
    world.files[0]?.id ??
    "place-unknown";
  const participants = world.files
    .filter((file) => campaign.locations[file.id] === locationId)
    .map((file) => file.id);
  return {
    id: SAMPLE_SCENE_ID,
    campaignId: campaign.id,
    locationId,
    participantIds: participants,
    timeLabel: "Day 1, evening",
  };
}

function sampleKnowledge(campaignId: string, entityIds: Set<string>): KnowledgeRecord[] {
  const records: KnowledgeRecord[] = [
    {
      id: "know-lysara-promise",
      campaignId,
      holderId: "char-lysara",
      subjectId: "item-blade",
      statement: "The Emberglass blade was promised to the Harbor Compact.",
      believedTrue: true,
      visibility: "holder",
    },
    {
      id: "know-maera-motto",
      campaignId,
      holderId: "char-maera",
      subjectId: "house-vael",
      statement: "House Vael's motto is \"The tide pays.\"",
      believedTrue: false,
      visibility: "holder",
    },
    {
      id: "know-aurion-home",
      campaignId,
      holderId: "char-aurion",
      subjectId: "place-emberhold",
      statement: "Aurion was raised in Emberhold.",
      believedTrue: true,
      visibility: "public",
    },
  ];
  return records.filter(
    (record) => entityIds.has(record.holderId) && (!record.subjectId || entityIds.has(record.subjectId)),
  );
}

export function createSampleEngine(): EngineSnapshot {
  const snapshot = engineFromWorld(createSampleWorld());
  snapshot.campaigns[0].playerCharacterId = "char-aurion";
  validateSnapshot(snapshot);
  return snapshot;
}

export function projectWorld(snapshot: EngineSnapshot): World {
  return {
    id: snapshot.worldId,
    name: snapshot.worldName,
    summary: snapshot.worldSummary,
    types: structuredClone(snapshot.types),
    files: snapshot.entities
      .filter((entity) => entity.layer === "world")
      .map((entity) => ({
        id: entity.id,
        slug: entity.slug,
        typeId: entity.typeId,
        name: entity.name,
        values: structuredClone(entity.fields),
      })),
  };
}

export function isEngineSnapshot(value: unknown): value is EngineSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as EngineSnapshot;
  return (
    typeof snapshot.worldId === "string" &&
    typeof snapshot.worldName === "string" &&
    Array.isArray(snapshot.types) &&
    Array.isArray(snapshot.entities) &&
    Array.isArray(snapshot.knowledge) &&
    Array.isArray(snapshot.campaigns) &&
    Array.isArray(snapshot.scenes)
  );
}