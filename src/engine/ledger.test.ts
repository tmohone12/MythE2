import { describe, expect, it } from "vitest";
import { commitProposal, replayEvents } from "./apply";
import { createSampleEngine, SAMPLE_CAMPAIGN_ID } from "./migrate";
import { createMemoryEngineRepository } from "./memory";

describe("event ledger", () => {
  it("keeps the same character's promise independent in two campaigns", () => {
    const snapshot = createSampleEngine();
    const promise = snapshot.knowledge.find((item) => item.id === "know-lysara-promise")!;
    const campaignId = "second-playthrough";
    snapshot.campaigns.push({ ...structuredClone(snapshot.campaigns[0]), id: campaignId });
    const committed = commitProposal(snapshot, [], {
      campaignId, turnId: "turn-promise", idempotencyKey: "second:promise",
      changes: [{
        kind: "set_knowledge", holderId: promise.holderId, subjectId: promise.subjectId,
        statement: promise.statement, believedTrue: false, visibility: "public",
      }],
    });
    expect(committed.snapshot.knowledge).toContainEqual(promise);
    expect(replayEvents(snapshot, committed.events)).toEqual(committed.snapshot);
    expect(committed.snapshot.knowledge).toContainEqual(expect.objectContaining({
      campaignId, statement: promise.statement, believedTrue: false, visibility: "public",
    }));
  });

  it("does not duplicate a transfer or advance the calendar twice when a turn is retried", async () => {
    const repo = createMemoryEngineRepository();
    const before = await repo.load();
    const campaign = before.snapshot.campaigns.find((item) => item.id === SAMPLE_CAMPAIGN_ID)!;
    expect(campaign.resources["char-aurion"]?.marks).toBe(10);
    expect(campaign.resources["char-lysara"]?.marks).toBe(4);
    expect(campaign.calendarDay).toBe(1);

    const proposal = {
      turnId: "turn-pay-and-wait",
      idempotencyKey: "story-1:turn-pay-and-wait",
      campaignId: SAMPLE_CAMPAIGN_ID,
      changes: [
        { kind: "transfer" as const, fromId: "char-aurion", toId: "char-lysara", resource: "marks", amount: 3 },
        { kind: "advance_calendar" as const, days: 1 },
      ],
    };

    const first = await repo.commitTurn(proposal);
    expect(first.replayed).toBe(false);
    expect(first.snapshot.campaigns[0]?.resources["char-aurion"]?.marks).toBe(7);
    expect(first.snapshot.campaigns[0]?.resources["char-lysara"]?.marks).toBe(7);
    expect(first.snapshot.campaigns[0]?.calendarDay).toBe(2);

    const retry = await repo.commitTurn(proposal);
    expect(retry.replayed).toBe(true);
    expect(retry.turn.id).toBe(first.turn.id);
    expect(retry.snapshot.campaigns[0]?.resources["char-aurion"]?.marks).toBe(7);
    expect(retry.snapshot.campaigns[0]?.resources["char-lysara"]?.marks).toBe(7);
    expect(retry.snapshot.campaigns[0]?.calendarDay).toBe(2);

    const after = await repo.load();
    const transferEvents = after.events.filter((event) => event.kind === "transfer");
    const calendarEvents = after.events.filter((event) => event.kind === "advance_calendar");
    expect(transferEvents).toHaveLength(1);
    expect(calendarEvents).toHaveLength(1);
    expect(transferEvents[0]?.turnId).toBe("turn-pay-and-wait");
  });

  it("replays later events from a checkpoint", async () => {
    const repo = createMemoryEngineRepository();
    await repo.commitTurn({
      turnId: "turn-day-2",
      idempotencyKey: "day-2",
      campaignId: SAMPLE_CAMPAIGN_ID,
      changes: [{ kind: "advance_calendar", days: 1 }],
    });
    await repo.checkpoint(SAMPLE_CAMPAIGN_ID);
    await repo.commitTurn({
      turnId: "turn-day-3",
      idempotencyKey: "day-3",
      campaignId: SAMPLE_CAMPAIGN_ID,
      changes: [{ kind: "advance_calendar", days: 1 }],
    });
    const replayed = await repo.replay(SAMPLE_CAMPAIGN_ID);
    expect(replayed.campaigns[0]?.calendarDay).toBe(3);
  });
});
