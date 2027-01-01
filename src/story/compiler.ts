import { knowledgeFor } from "@/engine/knowledge";
import { knownDevelopments } from "@/engine/rumors";
import { EngineError, type Entity, type KnowledgeRecord } from "@/engine/types";
import type { EngineRecord } from "@/engine/types";

export const MAX_PROMPT_CHARS = 6000;
export const MAX_KNOWLEDGE = 8;
export const MAX_DEFINITIONS = 10;
export const MAX_RELATIONS = 12;

export interface CompiledLayers {
  stable: string;
  scene: string;
  definitions: string;
  beliefs: string;
}

export interface CompiledScene {
  prompt: string;
  layers: CompiledLayers;
  sources: string[];
  omitted: number;
  participants: string[];
  locationId: string;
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

interface EvidenceItem {
  line: string;
  source: string;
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

function clip(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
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
    // Only resolve visible records. Never fall back to a raw id, which would
    // leak cross-layer identifiers through nested reference fields.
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

  // Resolve references only through entities visible in this campaign scene.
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
    return last >= 0
      ? (events.length + 1) * 1000 + last * 10 + index
      : index;
  };

  // Viewpoint is the player plus any present character named in the query.
  // Visibility is enforced before retrieval: only those holders' records, plus public records, are ranked.
  const viewpointIds = [
    actorId,
    ...participantEntities
      .filter((item) => item.id !== actorId && mentionsPerson(query, item.name))
      .map((item) => item.id),
  ];
  const seenKnowledge = new Set<string>();
  const visibleKnowledge = viewpointIds.flatMap((holderId) => knowledgeFor(snapshot, campaignId, holderId)).filter((item) => {
    if (!item.statement || !item.statement.trim()) return false;
    if (seenKnowledge.has(item.id)) return false;
    const holder = item.holderId ? visibleEntity(item.holderId) : undefined;
    if (!holder) return false;
    if (!viewpointIds.includes(item.holderId) && item.visibility !== "public") return false;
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
      return {
        record: item,
        score,
        recency: knowledgeRecency(item, index),
        index,
      };
    })
    .sort((left, right) =>
      right.score - left.score ||
      right.recency - left.recency ||
      right.index - left.index ||
      left.record.id.localeCompare(right.record.id),
    );

  const selectedKnowledge = rankedKnowledge.slice(0, MAX_KNOWLEDGE);
  let omitted = rankedKnowledge.length - selectedKnowledge.length;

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
    const score = queryScore(
      `${entity.name} ${typeNameOf(entity)} ${entity.lore} ${summary}`,
      queryTokens,
      phrase,
    );
    related.set(entityId, {
      entity,
      essential,
      score,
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

    const keyText = keyNpcFields(participant, typeById, visibleEntity)
      .map((field) => field.text)
      .join(" ");
    const text = [
      participant.lore,
      stringField(participant, "bio"),
      stringField(participant, "appearance"),
      stringField(participant, "explanation"),
      keyText,
    ]
      .filter(Boolean)
      .join(" ");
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
    )
    .slice(0, MAX_DEFINITIONS);

  const relations = Array.from(related.values())
    .filter((item) => designationOf(item.entity) !== "definition")
    .sort((left, right) =>
      (right.essential ? 1 : 0) - (left.essential ? 1 : 0) ||
      right.score - left.score ||
      right.recency - left.recency ||
      left.entity.id.localeCompare(right.entity.id),
    )
    .slice(0, MAX_RELATIONS);

  // Account for related evidence cut by the per-section caps.
  omitted += related.size - definitions.length - relations.length;

  const actorBio =
    stringField(actor, "bio") ||
    actor.lore ||
    stringField(actor, "explanation");
  const actorAppearance = stringField(actor, "appearance");

  const resourceEntries = Object.entries(campaign.resources[actorId] ?? {})
    .filter(([, amount]) => typeof amount === "number")
    .sort(([left], [right]) => left.localeCompare(right));
  const balance = resourceEntries.length
    ? resourceEntries.map(([name, amount]) => `${amount} ${name}`).join(", ")
    : "none";

  const stableLines = [
    "You are the GM and narrator for a player-facing roleplaying scene. Narrate from the player character's viewpoint. Use authoritative world truth, treat scoped beliefs as fallible, and never reveal another character's private knowledge.",
    `World: ${clip(snapshot.worldName || "Unnamed world", 160)}`,
    `World premise: ${clip(snapshot.worldSummary || "(none recorded)", 700)}`,
  ];

  const sceneLines = [
    `Scene: ${scene.id}`,
    `Location: ${clip(location.name, 120)} (${location.id})`,
    `Calendar: Day ${campaign.calendarDay}`,
    `Scene time: ${clip(scene.timeLabel, 120)}`,
    `Active participants: ${participantEntities.map((item) => `${clip(item.name, 80)} (${item.id})`).join(", ")}`,
    "",
    `Player character: ${clip(actor.name, 120)} (${actor.id})`,
    `Player bio: ${clip(actorBio || "(none recorded)", 650)}`,
    `Player appearance: ${clip(actorAppearance || "(none recorded)", 500)}`,
  ];
  for (const field of keyNpcFields(actor, typeById, visibleEntity)) {
    sceneLines.push(`Player ${field.label.toLowerCase()}: ${clip(field.text, 180)}`);
  }
  sceneLines.push(`Player balance: ${clip(balance, 240)}`);

  const others = participantEntities.filter((item) => item.id !== actorId);
  if (others.length > 0) {
    sceneLines.push("", "Active participants present:");
    for (const other of others) {
      sceneLines.push(`- ${clip(other.name, 100)} (${other.id})`);
      const bio = stringField(other, "bio") || other.lore;
      if (bio) sceneLines.push(`  Bio: ${clip(bio, 280)}`);
      const appearance = stringField(other, "appearance");
      if (appearance) sceneLines.push(`  Appearance: ${clip(appearance, 200)}`);
      for (const field of keyNpcFields(other, typeById, visibleEntity)) {
        sceneLines.push(`  ${field.label}: ${clip(field.text, 180)}`);
      }
    }
  }

  const parts: string[] = [];
  const layers: CompiledLayers = { stable: "", scene: "", definitions: "", beliefs: "" };
  const currentPrompt = (): string => parts.join("\n\n");
  const appendLayer = (key: keyof CompiledLayers, block: string): void => {
    if (!block) return;
    const current = currentPrompt();
    const separator = current.length > 0 ? 2 : 0;
    const available = MAX_PROMPT_CHARS - current.length - separator;
    if (available <= 0) return;
    const text = block.length > available ? clip(block, available) : block;
    if (!text) return;
    parts.push(text);
    layers[key] = text;
  };

  appendLayer("stable", stableLines.join("\n"));
  appendLayer("scene", sceneLines.join("\n"));

  const appendEvidenceSection = (
    key: keyof CompiledLayers,
    title: string,
    items: EvidenceItem[],
  ): void => {
    const accepted: EvidenceItem[] = [];
    for (const item of items) {
      const candidate = [title, ...accepted.map((entry) => entry.line), item.line].join("\n");
      const current = currentPrompt();
      const next = current.length > 0 ? `${current}\n\n${candidate}` : candidate;
      if (next.length <= MAX_PROMPT_CHARS) {
        accepted.push(item);
      } else {
        omitted += 1;
      }
    }
    if (accepted.length > 0) {
      appendLayer(key, [title, ...accepted.map((entry) => entry.line)].join("\n"));
      for (const item of accepted) sources.add(item.source);
    }
  };

  const definitionItems: EvidenceItem[] = definitions.map((item) => ({
    line: entityLine(item.entity, typeNameOf(item.entity), designationOf(item.entity), typeById, visibleEntity),
    source: item.entity.id,
  }));

  const relationItems: EvidenceItem[] = relations.map((item) => ({
    line: entityLine(item.entity, typeNameOf(item.entity), designationOf(item.entity), typeById, visibleEntity),
    source: item.entity.id,
  }));

  appendEvidenceSection(
    "definitions",
    "Key relations and definitions (authoritative world truth):",
    [...definitionItems, ...relationItems],
  );

  const knowledgeItems: EvidenceItem[] = selectedKnowledge.map((item) => {
    const knowledge = item.record;
    const holder = visibleEntity(knowledge.holderId);
    const subject = knowledge.subjectId ? visibleEntity(knowledge.subjectId) : undefined;
    const belief = knowledge.believedTrue ? "believed true" : "believed false";
    const visibility = knowledge.visibility === "public" ? "public" : "holder-scoped";
    const about = subject ? ` (about ${clip(subject.name, 100)})` : "";
    return {
      line: `- [${belief}; ${visibility}] ${clip(holder?.name ?? "Unknown holder", 100)}: ${clip(knowledge.statement, 300)}${about}`,
      source: knowledge.id,
    };
  });

  appendEvidenceSection(
    "beliefs",
    `Scoped beliefs for ${clip(actor.name, 100)} (may be false; not world truth; other holders' private knowledge is excluded):`,
    knowledgeItems,
  );

  const developments = knownDevelopments(snapshot, campaignId, viewpointIds).slice(-4);
  if (developments.length > 0) {
    const lines = [
      "Recent world developments known to the scene viewpoint (not unknown secrets):",
      ...developments.map((event) => `- Day ${event.day}: ${clip(event.flavor || event.summary, 240)}`),
    ];
    appendLayer("beliefs", lines.join("\n"));
    for (const event of developments) sources.add(event.id);
  }

  return {
    prompt: currentPrompt(),
    layers,
    sources: Array.from(sources).sort(),
    omitted,
    participants,
    locationId: scene.locationId,
  };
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
  for (const field of type?.fields ?? []) {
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
    if (field.key === "explanation" || field.key === "bio" || field.key === "appearance") continue;
    if (field.kind !== "reference" && field.kind !== "referenceList" && field.kind !== "text" && field.kind !== "number") {
      continue;
    }
    const text = fieldValueText(entity, field, visibleEntity);
    if (!text) continue;
    parts.push(`${field.label}: ${clip(text, 80)}`);
  }
  return parts.join("; ");
}

function explanationFor(
  entity: Entity,
  typeById: Map<string, EngineRecord["snapshot"]["types"][number]>,
): string {
  const explanation = stringField(entity, "explanation");
  if (explanation) return explanation;
  const type = typeById.get(entity.typeId);
  const bioField = type?.fields.find((field) => field.role === "bio" || field.key === "bio");
  if (bioField) {
    const value = entity.fields[bioField.key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return entity.lore.trim();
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
  let line = `- ${label} — ${clip(entity.name, 120)} (${typeName})`;
  if (summary) line += `: ${clip(summary, 200)}`;
  if (explanation) line += ` — ${clip(explanation, designation === "definition" ? 280 : 220)}`;
  return clip(line, 500);
}
