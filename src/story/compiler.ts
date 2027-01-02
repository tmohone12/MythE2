import { knowledgeFor } from "@/engine/knowledge";
import { knownDevelopments } from "@/engine/rumors";
import { EngineError, type Entity, type KnowledgeRecord } from "@/engine/types";
import type { EngineRecord } from "@/engine/types";
import { completeSentences, loreSummary } from "./text";
import { statusOf } from "@/engine/story-changes";
import { formatHealth, formatInventory, healthOf, inventoryOf } from "@/engine/sheet";
import { formatSkills, skillsOf } from "@/engine/skills";
import { bloodlineIdsOf, socialRankOf, WORLD_BLOODLINE_RULE } from "@/world/bloodline";
import { personaLeaksOtherPrivate } from "@/world/persona";
import {
  ancestorPlaces,
  formatPlacePath,
  nearbyPlaceNamesFromNodes,
  type PlaceNode,
} from "@/world/places";
import type { World, WorldFile } from "@/world/types";

export const MAX_PROMPT_CHARS = 16000;
export const MAX_KNOWLEDGE = 8;
export const MAX_DEFINITIONS = 10;
export const MAX_RELATIONS = 12;

export const PROMPT_SECTION_ORDER = [
  "role",
  "narration",
  "world",
  "scene",
  "player",
  "npcs",
  "lore",
  "beliefs",
  "developments",
  "story",
  "dialogue",
  "memories",
  "situational",
] as const;

export type PromptSectionId = (typeof PROMPT_SECTION_ORDER)[number];

export interface CompiledLayers {
  stable: string;
  scene: string;
  definitions: string;
  beliefs: string;
  player: string;
  npcs: string;
}

export interface CompiledScene {
  prompt: string;
  layers: CompiledLayers;
  sources: string[];
  omitted: number;
  omittedDetails: string[];
  participants: string[];
  locationId: string;
  sections: Record<"world" | "scene" | "player" | "npcs" | "lore" | "beliefs" | "developments", string>;
  identities: { name: string; id: string }[];
}

interface RelatedCandidate {
  entity: Entity;
  essential: boolean;
  score: number;
  recency: number;
}

interface RankedKnowledge {
  record: KnowledgeRecord;
  score: number;
  recency: number;
  index: number;
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "about", "what",
  "when", "where", "who", "whom", "will", "would", "should", "could", "have",
  "has", "had", "been", "are", "was", "were", "you", "your", "they", "them",
  "their", "his", "her", "its", "not", "but", "all", "any", "can", "did",
  "does", "done", "how", "out", "she", "him", "too", "use", "via", "tell",
  "show", "give", "make", "does", "did", "doing", "there", "here", "then",
]);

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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentions(text: string, name: string): boolean {
  const target = name.trim();
  if (target.length < 3) return false;
  return new RegExp(`(^|[^a-zA-Z0-9])${escapeRegex(target)}([^a-zA-Z0-9]|$)`, "i").test(text);
}

function mentionsPerson(text: string, name: string): boolean {
  if (mentions(text, name)) return true;
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first.length >= 3 && mentions(text, first);
}

function queryScore(text: string, queryTokens: Set<string>, phrase: string): number {
  if (queryTokens.size === 0 && !phrase) return 0;
  const haystack = text.toLowerCase();
  const haystackTokens = tokensOf(text);
  let score = 0;
  for (const token of queryTokens) {
    if (haystackTokens.has(token)) score += 12;
  }
  if (phrase.length >= 3 && haystack.includes(phrase)) score += 36;
  return score;
}

function stringField(entity: Entity, key: string): string {
  const value = entity.fields[key];
  return typeof value === "string" ? value.trim() : "";
}

type VisibleEntityLookup = (id: string) => Entity | undefined;
type FieldDefinition = EngineRecord["snapshot"]["types"][number]["fields"][number];

function fieldValueText(
  entity: Entity,
  field: FieldDefinition,
  visibleEntity: VisibleEntityLookup,
): string {
  const raw = entity.fields[field.key];
  if (raw == null || raw === "" || (Array.isArray(raw) && raw.length === 0)) return "";
  if (field.kind === "reference" && typeof raw === "string") {
    return visibleEntity(raw)?.name.trim() ?? "";
  }
  if (field.kind === "referenceList" && Array.isArray(raw)) {
    return raw
      .map((id) => visibleEntity(String(id))?.name.trim() ?? "")
      .filter(Boolean)
      .join(", ");
  }
  if (Array.isArray(raw)) return raw.join(", ");
  return String(raw);
}

function addLine(lines: string[], label: string, text: string, max = 420): void {
  const value = completeSentences(text, max);
  if (value) lines.push(`${label}: ${value}`);
}

export function compileScene(
  record: EngineRecord,
  campaignId: string,
  actorId: string,
  query: string,
): CompiledScene {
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

  const isVisible = (entity: Entity, sceneId: string): boolean => {
    if (entity.layer === "world") return !entity.campaignId && !entity.sceneId;
    if (entity.layer === "campaign") return entity.campaignId === campaignId;
    if (entity.layer === "scene") return entity.campaignId === campaignId && entity.sceneId === sceneId;
    return false;
  };

  const scene =
    campaignScenes.find((item) => item.participantIds.includes(actorId)) ??
    (campaignScenes.length === 1 ? campaignScenes[0] : null);
  if (!scene) throw new EngineError("The actor is not in an active scene for this campaign.");
  if (scene.campaignId !== campaignId) throw new EngineError("The active scene belongs to another campaign.");

  const location = entityById.get(scene.locationId);
  if (!location) throw new EngineError("The active scene location does not exist.");
  if (typeById.get(location.typeId)?.designation !== "place") {
    throw new EngineError("The active scene must take place in a real place.");
  }
  if (!isVisible(location, scene.id)) throw new EngineError("The active scene location belongs to another campaign.");

  const isCharacter = (entity: Entity): boolean =>
    typeById.get(entity.typeId)?.designation === "character";
  if (!isCharacter(actor)) throw new EngineError("That actor is not a playable character.");
  if (!isVisible(actor, scene.id)) throw new EngineError("That actor belongs to another campaign.");

  for (const participantId of scene.participantIds) {
    const participant = entityById.get(participantId);
    if (!participant) throw new EngineError("The active scene has a missing participant.");
    if (!isCharacter(participant)) throw new EngineError("The active scene has a non-character participant.");
    if (!isVisible(participant, scene.id)) {
      throw new EngineError("The active scene participant belongs to another campaign.");
    }
  }
  if (!scene.participantIds.includes(actorId)) {
    throw new EngineError("That actor is not an active participant in the scene.");
  }

  const participants = scene.participantIds.slice();
  const participantEntities = participants
    .map((id) => entityById.get(id))
    .filter((item): item is Entity => item !== undefined);

  const visibleEntity = (id: string): Entity | undefined => {
    const entity = entityById.get(id);
    return entity && isVisible(entity, scene.id) ? entity : undefined;
  };

  const queryTokens = tokensOf(query);
  const phrase = normalizedPhrase(query);
  const typeNameOf = (entity: Entity): string => typeById.get(entity.typeId)?.name ?? "Record";
  const designationOf = (entity: Entity): string | null =>
    typeById.get(entity.typeId)?.designation ?? null;

  const entityRecency = (entityId: string): number => {
    const events = record.events ?? [];
    let last = -1;
    for (let index = 0; index < events.length; index += 1) {
      const event = events[index];
      if (event.campaignId !== campaignId) continue;
      const payload = event.payload as Record<string, unknown>;
      if (
        (event.kind === "update_entity" || event.kind === "move") &&
        payload.entityId === entityId
      ) {
        last = index;
      } else if (event.kind === "set_knowledge" && payload.subjectId === entityId) {
        last = index;
      }
    }
    return last >= 0 ? (events.length + 1) * 1000 + last * 10 : 0;
  };

  const knowledgeRecency = (knowledge: KnowledgeRecord, index: number): number => {
    const events = record.events ?? [];
    let last = -1;
    for (let eventIndex = 0; eventIndex < events.length; eventIndex += 1) {
      const event = events[eventIndex];
      if (event.campaignId !== campaignId || event.kind !== "set_knowledge") continue;
      const payload = event.payload as Record<string, unknown>;
      if (
        payload.holderId === knowledge.holderId &&
        typeof payload.statement === "string" &&
        payload.statement.trim() === knowledge.statement.trim()
      ) {
        last = eventIndex;
      }
    }
    return last >= 0 ? (events.length + 1) * 1000 + last * 10 + index : index;
  };

  // Viewpoint is the player plus any present character named in the query.
  // Player beliefs stay scoped to the player. Developments use the wider viewpoint.
  const viewpointIds = [
    actorId,
    ...participantEntities
      .filter((item) => item.id !== actorId && mentionsPerson(query, item.name))
      .map((item) => item.id),
  ];
  const seenKnowledge = new Set<string>();
  const visibleKnowledge = knowledgeFor(snapshot, campaignId, actorId).filter((item) => {
    if (!item.statement || !item.statement.trim()) return false;
    if (seenKnowledge.has(item.id)) return false;
    const holder = item.holderId ? visibleEntity(item.holderId) : undefined;
    if (!holder) return false;
    if (item.subjectId && !visibleEntity(item.subjectId)) return false;
    seenKnowledge.add(item.id);
    return true;
  });

  const rankedKnowledge: RankedKnowledge[] = visibleKnowledge
    .map((item, index) => {
      const holder = visibleEntity(item.holderId);
      const subject = item.subjectId ? visibleEntity(item.subjectId) : undefined;
      let score = queryScore(
        `${item.statement} ${holder?.name ?? ""} ${subject?.name ?? ""}`,
        queryTokens,
        phrase,
      );
      if (item.holderId === actorId) score += 4;
      if (item.subjectId && (participants.includes(item.subjectId) || item.subjectId === scene.locationId)) {
        score += 6;
      }
      return { record: item, score, recency: knowledgeRecency(item, index), index };
    })
    .sort((left, right) =>
      right.score - left.score ||
      right.recency - left.recency ||
      right.index - left.index ||
      left.record.id.localeCompare(right.record.id),
    );

  const selectedKnowledge = rankedKnowledge.slice(0, MAX_KNOWLEDGE);
  const omittedDetails: string[] = [];
  let omitted = rankedKnowledge.length - selectedKnowledge.length;
  for (const item of rankedKnowledge.slice(MAX_KNOWLEDGE)) {
    omittedDetails.push(`belief:${item.record.id}`);
  }

  const sources = new Set<string>();
  sources.add(campaign.id);
  sources.add(scene.id);
  if (snapshot.worldId) sources.add(snapshot.worldId);
  sources.add(location.id);
  for (const participant of participantEntities) sources.add(participant.id);

  const related = new Map<string, RelatedCandidate>();
  const addRelated = (entityId: string, essential: boolean): void => {
    if (!entityId || entityId === actorId) return;
    if (participants.includes(entityId)) return;
    const entity = visibleEntity(entityId);
    if (!entity) return;
    const existing = related.get(entityId);
    if (existing) {
      existing.essential = existing.essential || essential;
      return;
    }
    const summary = entitySummary(entity, typeById, visibleEntity);
    related.set(entityId, {
      entity,
      essential,
      score: queryScore(`${entity.name} ${typeNameOf(entity)} ${entity.lore} ${summary}`, queryTokens, phrase),
      recency: entityRecency(entityId),
    });
  };

  addRelated(scene.locationId, true);

  for (const participant of participantEntities) {
    const type = typeById.get(participant.typeId);
    for (const field of type?.fields ?? []) {
      if (field.kind !== "reference" && field.kind !== "referenceList") continue;
      const raw = participant.fields[field.key];
      if (field.kind === "reference" && typeof raw === "string" && raw) addRelated(raw, true);
      if (field.kind === "referenceList" && Array.isArray(raw)) {
        for (const targetId of raw) {
          if (typeof targetId === "string" && targetId) addRelated(targetId, true);
        }
      }
    }
    const text = [
      participant.lore,
      stringField(participant, "bio"),
      stringField(participant, "appearance"),
      stringField(participant, "persona"),
      stringField(participant, "motives"),
      stringField(participant, "disposition"),
    ].filter(Boolean).join(" ");
    if (!text) continue;
    for (const entity of snapshot.entities) {
      if (entity.id === participant.id) continue;
      if (!isVisible(entity, scene.id)) continue;
      if (mentions(text, entity.name)) addRelated(entity.id, entity.id === scene.locationId);
    }
  }

  for (const item of selectedKnowledge) {
    if (item.record.subjectId) addRelated(item.record.subjectId, true);
  }

  const definitions = Array.from(related.values())
    .filter((item) => designationOf(item.entity) === "definition")
    .sort((left, right) =>
      (right.essential ? 1 : 0) - (left.essential ? 1 : 0) ||
      right.score - left.score ||
      right.recency - left.recency ||
      left.entity.id.localeCompare(right.entity.id),
    );
  const selectedDefinitions = definitions.slice(0, MAX_DEFINITIONS);
  for (const item of definitions.slice(MAX_DEFINITIONS)) omittedDetails.push(`lore:${item.entity.id}`);

  const relations = Array.from(related.values())
    .filter((item) => designationOf(item.entity) !== "definition")
    .sort((left, right) =>
      (right.essential ? 1 : 0) - (left.essential ? 1 : 0) ||
      right.score - left.score ||
      right.recency - left.recency ||
      left.entity.id.localeCompare(right.entity.id),
    );
  const selectedRelations = relations.slice(0, MAX_RELATIONS);
  for (const item of relations.slice(MAX_RELATIONS)) omittedDetails.push(`lore:${item.entity.id}`);
  omitted += related.size - selectedDefinitions.length - selectedRelations.length;

  const actorBio = stringField(actor, "bio") || actor.lore || stringField(actor, "explanation");
  const actorAppearance = stringField(actor, "appearance");
  const resourceEntries = Object.entries(campaign.resources[actorId] ?? {})
    .filter(([, amount]) => typeof amount === "number")
    .sort(([left], [right]) => left.localeCompare(right));
  const balance = resourceEntries.length
    ? resourceEntries.map(([name, amount]) => `${amount} ${name}`).join(", ")
    : "none";

  const worldLines = [
    `World: ${completeSentences(snapshot.worldName || "Unnamed world", 160)}`,
    `Premise: ${completeSentences(snapshot.worldSummary || "No premise is recorded.", 700)}`,
    `World rules: ${WORLD_BLOODLINE_RULE}`,
  ];

  const locationSummary = loreSummary(stringField(location, "summary"), stringField(location, "explanation") || location.lore, 280);
  const placeNodes: PlaceNode[] = snapshot.entities
    .filter((entity) => designationOf(entity) === "place" && isVisible(entity, scene.id))
    .map((entity) => ({
      id: entity.id,
      name: entity.name,
      parentId: typeof entity.fields.parent === "string" && entity.fields.parent ? entity.fields.parent : null,
      kind: typeof entity.fields.kind === "string" ? entity.fields.kind : "",
    }));
  const placeLookup = (id: string) => placeNodes.find((node) => node.id === id);
  const placePath = formatPlacePath(ancestorPlaces(placeLookup, location.id)) || location.name;
  const nearbyPlaces = nearbyPlaceNamesFromNodes(placeNodes, location.id);
  const placeKind = typeof location.fields.kind === "string" ? location.fields.kind.trim() : "";
  const sceneLines = [
    `Place: ${placePath}`,
    placeKind ? `Place kind: ${placeKind}` : "",
    locationSummary ? `Place summary: ${locationSummary}` : "",
    nearbyPlaces.length ? `Nearby places: ${nearbyPlaces.join(", ")}` : "",
    `Calendar: Day ${campaign.calendarDay}`,
    `Time: ${scene.timeLabel}`,
    `Present: ${participantEntities.map((item) => {
      const status = statusOf(campaign, item.id);
      const place = campaign.locations[item.id];
      const placeName = place ? visibleEntity(place)?.name : "";
      return `${item.name} (${status}${placeName ? `, ${placeName}` : ""})`;
    }).join(", ")}`,
    compactBonds(campaign, actorId, visibleEntity),
  ].filter(Boolean);

  const shownBloodlineIds = new Set<string>();
  const playerLines = [`Name: ${actor.name}`];
  addLine(playerLines, "Bio", actorBio || "No biography is recorded.", 650);
  addLine(playerLines, "Appearance", actorAppearance || "No appearance is recorded.", 500);
  addBloodlineLines(playerLines, actor, visibleEntity, shownBloodlineIds);
  for (const id of shownBloodlineIds) sources.add(id);
  addLine(playerLines, "Social rank", socialRankOf({ values: actor.fields }), 120);
  addPersonaLines(playerLines, actor, { includeSecrets: true, viewpoint: true, snapshot, campaignId, visibleEntity });
  playerLines.push(`Balance: ${balance}`);
  playerLines.push(`Condition: ${formatHealth(healthOf(campaign, actorId))}${campaign.injuries?.[actorId]?.length ? `; ${campaign.injuries[actorId].slice(0, 2).join(", ")}` : ""}${campaign.effects?.[actorId]?.length ? `; ${campaign.effects[actorId].slice(0, 2).join(", ")}` : ""}`);
  playerLines.push(`Skills: ${formatSkills(skillsOf(actor, campaign.skillCatalog))}`);
  playerLines.push(`Carrying: ${formatInventory(inventoryOf(campaign, actorId).map((item) => ({ ...item, name: visibleEntity(item.itemId)?.name ?? item.name })))}`);
  for (const field of keyNpcFields(actor, typeById, visibleEntity)) {
    addLine(playerLines, field.label, field.text, 180);
  }

  const others = participantEntities.filter((item) => item.id !== actorId);
  const npcBlocks: string[] = [];
  if (others.length === 0) {
    npcBlocks.push("No other characters are present.");
  } else {
    for (const other of others) {
      const lines = [`## ${other.name}`];
      addLine(lines, "Bio", stringField(other, "bio") || other.lore, 360);
      addLine(lines, "Appearance", stringField(other, "appearance"), 280);
      addBloodlineLines(lines, other, visibleEntity, shownBloodlineIds);
      for (const id of bloodlineIdsOf({ values: other.fields })) {
        if (visibleEntity(id)) sources.add(id);
      }
      addLine(lines, "Social rank", socialRankOf({ values: other.fields }), 120);
      const otherStatus = statusOf(campaign, other.id);
      if (otherStatus !== "alive") lines.push(`Status: ${otherStatus}${otherStatus === "dead" ? ". This character cannot speak or act." : ""}`);
      addPersonaLines(lines, other, { includeSecrets: true, viewpoint: false, snapshot, campaignId, visibleEntity });
      for (const field of keyNpcFields(other, typeById, visibleEntity)) {
        addLine(lines, field.label, field.text, 180);
      }
      const bounds = knowledgeBoundsFor(snapshot, campaignId, other, visibleEntity);
      if (bounds.length) {
        if (!stringField(other, "knowledgeBounds")) lines.push("Knowledge boundaries:");
        lines.push(...bounds);
      }
      npcBlocks.push(lines.join("\n"));
      sources.add(other.id);
      for (const record of snapshot.knowledge) {
        if (record.campaignId !== campaignId || record.holderId !== other.id) continue;
        if (!record.statement.trim()) continue;
        if (record.subjectId && !visibleEntity(record.subjectId)) continue;
        sources.add(record.id);
      }
    }
  }

  const loreLines: string[] = [];
  for (const item of [...selectedDefinitions, ...selectedRelations]) {
    if (item.entity.id === scene.locationId) continue;
    if (shownBloodlineIds.has(item.entity.id)) continue;
    loreLines.push(entityLine(item.entity, typeNameOf(item.entity), designationOf(item.entity), typeById, visibleEntity));
    sources.add(item.entity.id);
  }

  const beliefLines: string[] = [];
  for (const item of selectedKnowledge) {
    const knowledge = item.record;
    const holder = visibleEntity(knowledge.holderId);
    const subject = knowledge.subjectId ? visibleEntity(knowledge.subjectId) : undefined;
    const belief = knowledge.believedTrue ? "believed true" : "believed false";
    const visibility = knowledge.visibility === "public" ? "public" : "known to this character";
    const about = subject ? ` About ${subject.name}.` : "";
    beliefLines.push(`- [${belief}; ${visibility}] ${holder?.name ?? "Unknown"}: ${completeSentences(knowledge.statement, 300)}${about}`);
    sources.add(knowledge.id);
  }

  const identities = [
    { name: location.name, id: location.id },
    ...participantEntities.map((item) => ({ name: item.name, id: item.id })),
  ];

  const sections = {
    world: ["## World premise", ...worldLines].join("\n"),
    scene: ["## Current scene", ...sceneLines].join("\n"),
    player: ["## Player character", ...playerLines].join("\n"),
    npcs: ["## Present characters", ...npcBlocks].join("\n\n"),
    lore: loreLines.length ? ["## Relevant lore", ...loreLines].join("\n") : "",
    beliefs: beliefLines.length
      ? [`## ${actor.name}'s beliefs`, "These may be false. They are not world truth. Other characters' private knowledge is excluded here.", ...beliefLines].join("\n")
      : "",
    developments: "",
  };

  const layers: CompiledLayers = {
    stable: sections.world,
    scene: [sections.scene, sections.player, sections.npcs].join("\n\n"),
    definitions: sections.lore,
    beliefs: sections.beliefs,
    player: sections.player,
    npcs: sections.npcs,
  };

  const developments = knownDevelopments(snapshot, campaignId, viewpointIds).slice(-4);
  const developmentLines = developments.map((event) => `- Day ${event.day}: ${completeSentences(event.flavor || event.summary, 240)}`);
  for (const event of developments) sources.add(event.id);
  sections.developments = developmentLines.length
    ? ["## World developments", "Known to the people in this scene. Unknown secrets stay out.", ...developmentLines].join("\n")
    : "";

  const prompt = [sections.world, sections.scene, sections.player, sections.npcs, sections.lore, sections.beliefs, sections.developments]
    .filter(Boolean)
    .join("\n\n");

  return {
    prompt,
    layers,
    sources: Array.from(sources).sort(),
    omitted,
    omittedDetails,
    participants,
    locationId: scene.locationId,
    sections,
    identities,
  };
}

function compactBonds(
  campaign: EngineRecord["snapshot"]["campaigns"][number],
  actorId: string,
  visibleEntity: VisibleEntityLookup,
): string {
  const bonds = (campaign.bonds ?? []).filter((bond) => bond.fromId === actorId || bond.toId === actorId).slice(0, 6);
  if (!bonds.length) return "";
  return `Toward you: ${bonds.map((bond) => {
    const otherId = bond.fromId === actorId ? bond.toId : bond.fromId;
    const other = visibleEntity(otherId)?.name ?? "someone";
    return `${other} (${bond.type}: ${completeSentences(bond.disposition, 80)})`;
  }).join("; ")}`;
}

function worldFromSnapshot(snapshot: EngineRecord["snapshot"], visibleEntity: VisibleEntityLookup): World {
  return {
    id: snapshot.worldId,
    name: snapshot.worldName,
    summary: snapshot.worldSummary,
    types: snapshot.types,
    files: snapshot.entities.filter((entity) => visibleEntity(entity.id)).map((entity) => ({
      id: entity.id,
      slug: entity.slug,
      typeId: entity.typeId,
      name: entity.name,
      values: entity.fields,
    })),
  };
}

function safeField(
  entity: Entity,
  key: string,
  snapshot: EngineRecord["snapshot"],
  campaignId: string,
  visibleEntity: VisibleEntityLookup,
): string {
  const value = stringField(entity, key);
  if (!value || key === "secrets") return value;
  const world = worldFromSnapshot(snapshot, visibleEntity);
  const file: WorldFile = {
    id: entity.id,
    slug: entity.slug,
    typeId: entity.typeId,
    name: entity.name,
    values: { ...entity.fields, persona: "", voice: "", motives: "", fears: "", values: "", mood: "", currentGoal: "", disposition: "", knowledgeBounds: "", [key]: value },
  };
  const knowledge = snapshot.knowledge.filter((record) => record.campaignId === campaignId);
  return personaLeaksOtherPrivate(world, file, knowledge) ? "" : value;
}

function compactBloodline(entity: Entity): string {
  const parts = [entity.name];
  const summary = loreSummary(stringField(entity, "summary"), stringField(entity, "explanation") || entity.lore, 180);
  if (summary && summary !== entity.name) parts.push(summary);
  const traits = stringField(entity, "inheritedTraits");
  if (traits) parts.push(`Inherited traits: ${completeSentences(traits, 140)}`);
  const affinities = stringField(entity, "affinities");
  if (affinities) parts.push(`Affinities: ${completeSentences(affinities, 140)}`);
  return parts.join(". ").replace(/\.\./g, ".");
}

function addBloodlineLines(
  lines: string[],
  entity: Entity,
  visibleEntity: VisibleEntityLookup,
  shownBloodlineIds: Set<string>,
): void {
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const id of bloodlineIdsOf({ values: entity.fields })) {
    if (seen.has(id)) continue;
    seen.add(id);
    const bloodline = visibleEntity(id);
    if (!bloodline) continue;
    const compact = compactBloodline(bloodline);
    if (!compact) continue;
    texts.push(compact);
    shownBloodlineIds.add(bloodline.id);
  }
  if (texts.length === 0) return;
  addLine(lines, texts.length === 1 ? "Bloodline" : "Bloodlines", texts.join(" "), 360);
}

function addPersonaLines(
  lines: string[],
  entity: Entity,
  options: {
    includeSecrets: boolean;
    viewpoint: boolean;
    snapshot: EngineRecord["snapshot"];
    campaignId: string;
    visibleEntity: VisibleEntityLookup;
  },
): void {
  const field = (key: string) => safeField(entity, key, options.snapshot, options.campaignId, options.visibleEntity);
  addLine(lines, "Persona", field("persona"), 360);
  addLine(lines, "Voice", field("voice"), 360);
  addLine(lines, "Motives", field("motives"), 360);
  addLine(lines, "Fears and flaws", field("fears"), 280);
  addLine(lines, "Values", field("values"), 280);
  addLine(lines, "Mood", field("mood"), 160);
  addLine(lines, "Current goal", field("currentGoal"), 280);
  addLine(lines, "Disposition", field("disposition"), 360);
  addLine(lines, "Knowledge boundaries", field("knowledgeBounds"), 280);
  const secrets = stringField(entity, "secrets");
  if (options.includeSecrets && secrets) {
    const label = options.viewpoint
      ? "Private knowledge (do not narrate unless the player reveals it)"
      : "Private direction (use for how they act; never narrate this secret or give it to another character)";
    addLine(lines, label, secrets, 360);
  }
}

function overlapsPrivate(left: string, right: string): boolean {
  const tokens = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []));
  const a = tokens(left);
  const b = tokens(right);
  if (a.size === 0 || b.size === 0) return false;
  let shared = 0;
  for (const token of b) if (a.has(token)) shared += 1;
  return shared >= 3 || left.toLowerCase().includes(right.trim().toLowerCase());
}

function knowledgeBoundsFor(
  snapshot: EngineRecord["snapshot"],
  campaignId: string,
  holder: Entity,
  visibleEntity: VisibleEntityLookup,
): string[] {
  const lines: string[] = [];
  for (const record of snapshot.knowledge) {
    if (record.campaignId !== campaignId || record.holderId !== holder.id) continue;
    if (!record.statement.trim()) continue;
    if (record.subjectId && !visibleEntity(record.subjectId)) continue;
    const already = `${stringField(holder, "secrets")} ${stringField(holder, "knowledgeBounds")}`;
    if (overlapsPrivate(already, record.statement)) continue;
    const belief = record.believedTrue ? "believes" : "wrongly believes";
    const scope = record.visibility === "holder"
      ? "private; use for how they act; never narrate or tell another character"
      : "public";
    lines.push(`- ${holder.name} ${belief}: ${completeSentences(record.statement, 240)} (${scope})`);
  }
  return lines;
}

const KEY_NPC_FIELD_PATTERN =
  /(motivations?|motives?|goals?|relationships?|relations?|bonds?)/i;

function keyNpcFields(
  entity: Entity,
  typeById: Map<string, EngineRecord["snapshot"]["types"][number]>,
  visibleEntity: VisibleEntityLookup,
): { label: string; text: string }[] {
  const type = typeById.get(entity.typeId);
  const result: { label: string; text: string }[] = [];
  const reserved = new Set([
    "persona", "voice", "motives", "fears", "values", "secrets", "mood",
    "currentGoal", "disposition", "knowledgeBounds", "bio", "appearance",
  ]);
  for (const field of type?.fields ?? []) {
    if (reserved.has(field.key)) continue;
    if (!KEY_NPC_FIELD_PATTERN.test(field.key) && !KEY_NPC_FIELD_PATTERN.test(field.label)) continue;
    if (
      field.kind !== "text" &&
      field.kind !== "longtext" &&
      field.kind !== "number" &&
      field.kind !== "reference" &&
      field.kind !== "referenceList"
    ) {
      continue;
    }
    const text = fieldValueText(entity, field, visibleEntity);
    if (!text.trim()) continue;
    result.push({ label: field.label || field.key, text: text.trim() });
  }
  return result;
}

function entitySummary(
  entity: Entity,
  typeById: Map<string, EngineRecord["snapshot"]["types"][number]>,
  visibleEntity: VisibleEntityLookup,
): string {
  const type = typeById.get(entity.typeId);
  const parts: string[] = [];
  for (const field of type?.fields ?? []) {
    if (field.key === "explanation" || field.key === "bio" || field.key === "appearance" || field.key === "summary" || field.key === "secrets") {
      continue;
    }
    if (field.kind !== "reference" && field.kind !== "referenceList" && field.kind !== "text" && field.kind !== "number") {
      continue;
    }
    const text = fieldValueText(entity, field, visibleEntity);
    if (!text) continue;
    parts.push(`${field.label}: ${completeSentences(text, 80)}`);
  }
  return parts.join("; ");
}

function explanationFor(
  entity: Entity,
  typeById: Map<string, EngineRecord["snapshot"]["types"][number]>,
): string {
  const summary = stringField(entity, "summary");
  const explanation = stringField(entity, "explanation");
  if (summary || explanation) return loreSummary(summary, explanation || entity.lore, 280);
  const type = typeById.get(entity.typeId);
  const bioField = type?.fields.find((field) => field.role === "bio" || field.key === "bio");
  if (bioField) {
    const value = entity.fields[bioField.key];
    if (typeof value === "string" && value.trim()) return completeSentences(value, 280);
  }
  return completeSentences(entity.lore, 280);
}

function entityLine(
  entity: Entity,
  typeName: string,
  designation: string | null,
  typeById: Map<string, EngineRecord["snapshot"]["types"][number]>,
  visibleEntity: VisibleEntityLookup,
): string {
  const summary = entitySummary(entity, typeById, visibleEntity);
  const explanation = explanationFor(entity, typeById);
  const label = designation === "definition" ? "Definition" : "Relation";
  let line = `- ${label}: ${entity.name} (${typeName})`;
  if (summary) line += `. ${summary}`;
  if (explanation) line += `. ${explanation}`;
  return line;
}
