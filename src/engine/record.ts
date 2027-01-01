import { newId } from "@/world/ids";
import { commitProposal, replayEvents } from "./apply";
import { createSampleEngine } from "./migrate";
import type { Checkpoint, EngineRecord, TurnProposal, TurnResult } from "./types";

export function emptyRecord(snapshot = createSampleEngine()): EngineRecord {
  const createdAt = new Date().toISOString();
  const campaignId = snapshot.campaigns[0]?.id ?? "campaign";
  const seedEventId = newId("evt");
  return {
    snapshot,
    events: [
      {
        id: seedEventId,
        turnId: "turn-seed",
        campaignId,
        idempotencyKey: "seed",
        kind: "seed",
        payload: { worldId: snapshot.worldId },
        createdAt,
      },
    ],
    turns: [],
    checkpoints: [
      {
        id: newId("ckpt"),
        campaignId,
        afterEventId: seedEventId,
        snapshot: structuredClone(snapshot),
        createdAt,
      },
    ],
  };
}

export function commitRecord(
  record: EngineRecord,
  proposal: TurnProposal,
  eventIdFor?: (index: number, change: import("./types").ProposedChange) => string,
): { record: EngineRecord; result: TurnResult } {
  const committed = commitProposal(record.snapshot, record.turns, proposal, eventIdFor);
  if (committed.result.replayed) {
    return { record, result: committed.result };
  }
  return {
    record: {
      ...record,
      snapshot: committed.snapshot,
      events: [...record.events, ...committed.events],
      turns: committed.turns,
    },
    result: committed.result,
  };
}

export function checkpointRecord(record: EngineRecord, campaignId: string): { record: EngineRecord; checkpoint: Checkpoint } {
  const checkpoint: Checkpoint = {
    id: newId("ckpt"),
    campaignId,
    afterEventId: record.events.at(-1)?.id ?? null,
    snapshot: structuredClone(record.snapshot),
    createdAt: new Date().toISOString(),
  };
  return {
    checkpoint,
    record: { ...record, checkpoints: [...record.checkpoints, checkpoint] },
  };
}

export function replayRecord(record: EngineRecord, campaignId: string): EngineRecord["snapshot"] {
  const checkpoint = [...record.checkpoints].reverse().find((item) => item.campaignId === campaignId);
  if (!checkpoint) return structuredClone(record.snapshot);
  const startIndex = checkpoint.afterEventId
    ? record.events.findIndex((event) => event.id === checkpoint.afterEventId)
    : -1;
  const later = record.events.slice(startIndex + 1).filter((event) => event.campaignId === campaignId);
  return replayEvents(checkpoint.snapshot, later);
}
