import { knowledgeFor } from "./knowledge";
import { describe, expect, it } from "vitest";
import { SAMPLE_CAMPAIGN_ID } from "./migrate";
import { createMemoryEngineRepository } from "./memory";

describe("canonical ledger", () => {
  it("retains scoped beliefs through serialization and replay", async () => {
    const repo = createMemoryEngineRepository();
    const proposal = {
      turnId: "turn-pay",
      idempotencyKey: "pay-and-wait",
      campaignId: SAMPLE_CAMPAIGN_ID,
      changes: [
        { kind: "transfer" as const, fromId: "char-aurion", toId: "char-lysara", resource: "marks", amount: 2 },
        { kind: "advance_calendar" as const, days: 1 },
        { kind: "set_knowledge" as const, holderId: "char-lysara", subjectId: "place-harbor",
          statement: "The courier is hiding at the harbor.", visibility: "holder" as const, believedTrue: true },
        { kind: "move" as const, entityId: "char-aurion", locationId: "place-harbor" },
      ],
    };
    const first = await repo.commitTurn(proposal);
    const reopened = createMemoryEngineRepository(JSON.parse(JSON.stringify(await repo.load())));
    const retry = await reopened.commitTurn(proposal);
    expect(retry.snapshot).toEqual(first.snapshot);
    expect(await reopened.replay(proposal.campaignId)).toEqual(first.snapshot);
    expect(retry.snapshot.scenes[0]).toMatchObject({
      locationId: "place-harbor", participantIds: expect.arrayContaining(["char-aurion", "char-maera"]),
    });
    expect(retry.snapshot.scenes[0].participantIds).not.toContain("char-lysara");
    const visible = (holder: string) => knowledgeFor(retry.snapshot, proposal.campaignId, holder)
      .map((record) => record.statement);
    const privateFacts = ["The Emberglass blade was promised to the Harbor Compact.",
      "The courier is hiding at the harbor."];
    expect(visible("char-lysara")).toEqual(expect.arrayContaining(privateFacts));
    for (const fact of privateFacts) expect(visible("char-maera")).not.toContain(fact);
    expect(first.replayed).toBe(false);
    expect(retry.replayed).toBe(true);
    expect(retry.snapshot.campaigns[0]?.resources["char-aurion"]?.marks).toBe(8);
    expect(retry.snapshot.campaigns[0]?.resources["char-lysara"]?.marks).toBe(6);
    expect(retry.snapshot.campaigns[0]?.calendarDay).toBe(2);

    const events = (await reopened.load()).events.filter(row => row.idempotencyKey === proposal.idempotencyKey);
    expect(events.map(row => row.kind)).toEqual(["transfer", "advance_calendar", "set_knowledge", "move"]);
  });
});
