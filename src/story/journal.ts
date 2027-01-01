import { replayEvents } from "@/engine/apply";
import { engineFromWorld } from "@/engine/migrate";
import { commitRecord, emptyRecord } from "@/engine/record";
import { EngineError, type CampaignState, type SceneState, type KnowledgeRecord, type EngineRecord, type LedgerEvent, type ProposedChange, type TurnRecord } from "@/engine/types";
import { validateSnapshot } from "@/engine/validate";
import type { World } from "@/world/types";

export interface Receipt {
  version: string;
  model: string;
  calls: number;
  elapsedMs: number;
  sources: string[];
  omitted: number;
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

// Rebuild only from this playthrough's accepted events. Never rerun a text command on reload.
export function restoreScene(world: World, storyId: string, actor: string, place: string | null, entries: JournalEntry[], initial?: InitialState) {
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
      if (!(event.kind === "move" && p.entityId === actor ||
            event.kind === "transfer" && p.fromId === actor && p.resource === "marks" && Number.isSafeInteger(p.amount) &&
            p.toId !== actor && record.snapshot.scenes[0].participantIds.includes(String(p.toId)) ||
            event.kind === "advance_calendar" && Number.isSafeInteger(p.days))) throw invalid();
      record.snapshot = replayEvents(record.snapshot, [event]);
      record.events.push(event);
    }
    record.turns.push(turn);
  }
  validateSnapshot(record.snapshot);
  return record;
}