import { describe, expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { startScene, stageChanges, stageClock, restoreScene } from "@/story/journal";
import { compileScene } from "@/story/compiler";
import { knowledgeFor } from "./knowledge";
import { evaluateClock, commitClockChanges, fallbackDecision, constrainDecision } from "./world-clock";
import { directPlot } from "@/story/plot-director";

const world = createSampleWorld();
const actor = "char-aurion";

function afterWait(days: number, storyId = "clock-story") {
  const start = startScene(world, storyId, actor, "place-emberhold");
  return stageChanges(start, "wait-turn", actor, [{ kind: "advance_calendar", days }]);
}

describe("world clock", () => {
  it("gives the same seed the same candidates and dice", () => {
    const first = afterWait(3, "same-seed");
    const second = afterWait(3, "same-seed");
    const left = evaluateClock(first.record, first.record.snapshot.campaigns[0].id, "wait-turn", 3);
    const right = evaluateClock(second.record, second.record.snapshot.campaigns[0].id, "wait-turn", 3);
    expect(left.shortlist.map((item) => item.id)).toEqual(right.shortlist.map((item) => item.id));
    expect(left.days.map((day) => day.dice)).toEqual(right.days.map((day) => day.dice));
  });

  it("does not create a second world event when the same time advance is retried", () => {
    const waited = afterWait(3, "retry-seed");
    const campaignId = waited.record.snapshot.campaigns[0].id;
    const plan = evaluateClock(waited.record, campaignId, "wait-turn", 3);
    const decision = fallbackDecision(plan.shortlist);
    const committed = commitClockChanges(plan, decision, waited.record, campaignId);
    const first = stageClock(waited.record, waited.entry, committed.changes);
    const retry = stageClock(first.record, first.entry, committed.changes);
    expect(retry.replayed).toBe(true);
    expect(first.record.snapshot.campaigns[0].worldEvents).toHaveLength(first.entry.events.filter((event) => event.kind === "world_event").length);
    expect(retry.record.snapshot.campaigns[0].worldEvents).toEqual(first.record.snapshot.campaigns[0].worldEvents);
    const restored = restoreScene(world, "retry-seed", actor, "place-emberhold", [first.entry]);
    expect(restored.snapshot.campaigns[0].worldEvents).toEqual(first.record.snapshot.campaigns[0].worldEvents);
  });

  it("keeps the director on the shortlist and falls back when the model fails", async () => {
    const waited = afterWait(3, "director-seed");
    const campaignId = waited.record.snapshot.campaigns[0].id;
    const plan = evaluateClock(waited.record, campaignId, "wait-turn", 3);
    expect(plan.shortlist.length).toBeGreaterThan(0);
    const rogue = constrainDecision(plan.shortlist, {
      candidateIds: ["cand-invented", plan.shortlist[0].id],
      flavor: { "cand-invented": "Nope", [plan.shortlist[0].id]: "Harbor talk turns sharp." },
      why: "tried to invent",
      source: "model",
    });
    expect(rogue.candidateIds).toEqual([plan.shortlist[0].id]);
    expect(rogue.candidateIds).not.toContain("cand-invented");

    const failed = await directPlot({
      shortlist: plan.shortlist,
      generate: async () => {
        throw new Error("model down");
      },
    });
    expect(failed.source).toBe("fallback");
    expect(failed.candidateIds.every((id) => plan.shortlist.some((item) => item.id === id))).toBe(true);

    const invalid = await directPlot({
      shortlist: plan.shortlist,
      generate: async () => JSON.stringify({ candidateIds: ["not-on-the-list"], flavor: {}, why: "no" }),
    });
    expect(invalid.candidateIds.every((id) => plan.shortlist.some((item) => item.id === id))).toBe(true);
  });

  it("lets a town NPC hear a harbor rumor while a distant NPC does not, and never gives the wrong NPC a secret", async () => {
    const waited = afterWait(2, "rumor-seed");
    const campaignId = waited.record.snapshot.campaigns[0].id;
    const plan = evaluateClock(waited.record, campaignId, "wait-turn", 2);
    const committed = commitClockChanges(plan, fallbackDecision(plan.shortlist), waited.record, campaignId);
    const clocked = stageClock(waited.record, waited.entry, committed.changes);
    const snapshot = clocked.record.snapshot;
    expect(snapshot.campaigns[0].worldEvents.length).toBeGreaterThan(0);

    const harbor = snapshot.campaigns[0].worldEvents.find((event) => event.placeId === "place-harbor" && !event.secret);
    expect(harbor).toBeTruthy();
    expect(snapshot.entities.some((entity) => entity.id === harbor!.placeId && entity.typeId === "type-place")).toBe(true);
    expect(snapshot.entities.some((entity) => entity.id === "place-harbor-quay")).toBe(true);

    const maera = knowledgeFor(snapshot, campaignId, "char-maera");
    const bren = knowledgeFor(snapshot, campaignId, "char-bren");
    expect(maera.some((item) => item.statement.includes(harbor!.summary) || item.statement.includes(harbor!.flavor))).toBe(true);
    expect(bren.some((item) => item.statement.includes(harbor!.summary) || item.statement.includes("harvest") || item.statement.includes("Harbor Compact"))).toBe(false);

    const later = afterWait(3, "secret-seed");
    const laterPlan = evaluateClock(later.record, later.record.snapshot.campaigns[0].id, "wait-turn", 3);
    const secretPick = laterPlan.shortlist.find((item) => item.secret)!;
    const laterClock = stageClock(later.record, later.entry, commitClockChanges(laterPlan, {
      candidateIds: [secretPick.id],
      flavor: { [secretPick.id]: secretPick.summary },
      why: "test selects the secret debt candidate",
      source: "fallback",
    }, later.record, later.record.snapshot.campaigns[0].id).changes);
    const secret = laterClock.record.snapshot.campaigns[0].worldEvents.find((event) => event.secret);
    expect(secret).toBeTruthy();
    expect(knowledgeFor(laterClock.record.snapshot, later.record.snapshot.campaigns[0].id, "char-maera").some((item) => item.statement.includes(secret!.summary))).toBe(false);
    expect(knowledgeFor(laterClock.record.snapshot, later.record.snapshot.campaigns[0].id, "char-lysara").some((item) => item.statement.includes(secret!.summary) || item.statement.includes(secret!.flavor))).toBe(true);

    const asked = compileScene(clocked.record, campaignId, actor, "Ask Maera of the Docks what the harbor is saying");
    // Aurion is still in Emberhold, so Maera is not a viewpoint participant.
    expect(asked.prompt).not.toContain(harbor!.summary);

    const traveled = stageChanges(clocked.record, "go-harbor", actor, [
      { kind: "move", entityId: actor, locationId: "place-harbor" },
      { kind: "advance_calendar", days: 1 },
    ]);
    const askedThere = compileScene(traveled.record, campaignId, actor, "Ask Maera of the Docks what the harbor is saying");
    expect(askedThere.prompt).toMatch(/harvest|Harbor Compact|Glass Harbor|rumor|stores/i);

    const askedBren = compileScene(traveled.record, campaignId, actor, "Ask Bren of Highcairn what he heard");
    expect(askedBren.layers.beliefs).not.toContain(harbor!.flavor);
    expect(askedBren.layers.npcs).toContain(harbor!.flavor);
    expect(askedBren.prompt).not.toContain("Bren of Highcairn believes");
  });
});
