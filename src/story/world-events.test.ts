import { expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { compileScene } from "./compiler";
import { restoreScene, stageChanges, stageClock } from "./journal";
import { evaluateClock, commitClockChanges, fallbackDecision } from "@/engine/world-clock";
import { knowledgeFor } from "@/engine/knowledge";
import { runScene } from "./run";

it("advances several days, boils a pressure into an event, and shows the rumor only to a hearing NPC", async () => {
  const world = createSampleWorld();
  const actor = "char-aurion";
  const storyId = "synthetic-world";
  let record = startSceneSafe(world, storyId, actor);
  const wait = stageChanges(record, "wait-2", actor, [{ kind: "advance_calendar", days: 2 }]);
  record = wait.record;
  const campaignId = record.snapshot.campaigns[0].id;
  const plan = evaluateClock(record, campaignId, "wait-2", 2);
  expect(plan.shortlist.length).toBeGreaterThan(0);
  const clocked = stageClock(record, wait.entry, commitClockChanges(plan, fallbackDecision(plan.shortlist), record, campaignId).changes);
  record = clocked.record;
  expect(record.snapshot.campaigns[0].worldEvents.length).toBeGreaterThan(0);

  const travel = stageChanges(record, "to-harbor", actor, [
    { kind: "move", entityId: actor, locationId: "place-harbor" },
    { kind: "advance_calendar", days: 1 },
  ]);
  const travelPlan = evaluateClock(travel.record, campaignId, "to-harbor", 1);
  const afterTravel = stageClock(travel.record, travel.entry, commitClockChanges(travelPlan, fallbackDecision(travelPlan.shortlist), travel.record, campaignId).changes);

  const restored = restoreScene(world, storyId, actor, "place-harbor", [clocked.entry, afterTravel.entry]);
  const harborEvent = restored.snapshot.campaigns[0].worldEvents.find((event) => !event.secret && event.placeId === "place-harbor");
  expect(harborEvent).toBeTruthy();
  expect(knowledgeFor(restored.snapshot, campaignId, "char-maera").some((item) =>
    item.statement.includes(harborEvent!.summary) || item.statement.includes(harborEvent!.flavor) || item.statement.includes("harvest"),
  )).toBe(true);
  expect(knowledgeFor(restored.snapshot, campaignId, "char-bren").some((item) =>
    item.statement.includes(harborEvent!.summary) || item.statement.includes("failed harvest"),
  )).toBe(false);

  const maeraView = compileScene(restored, campaignId, actor, "Ask Maera of the Docks about the harvest");
  expect(maeraView.prompt).toMatch(/harvest|Harbor Compact|stores|rumor/i);

  const asked = await runScene({
    world,
    storyId,
    replyId: "ask-maera",
    journal: [clocked.entry, afterTravel.entry],
    characterId: actor,
    characterSlug: "aurion",
    placeId: "place-harbor",
    history: [],
    kind: "turn",
    mode: "say",
    playerText: "Ask Maera of the Docks what happened to the harvest",
    provider: "standin",
  }, async (chat) => {
    const system = chat[0].content;
    expect(system).toMatch(/harvest|Harbor Compact|stores|rumor/i);
    expect(knowledgeFor(restored.snapshot, campaignId, "char-maera").some((item) => item.statement.includes("unpaid harbor levy"))).toBe(false);
    return "Maera lowers her voice. \"The river harvest failed. The Compact stores are thin.\"";
  });
  expect(asked.content).toContain("harvest");
});

function startSceneSafe(world: ReturnType<typeof createSampleWorld>, storyId: string, actor: string) {
  return restoreScene(world, storyId, actor, "place-emberhold", []);
}
