import { describe, expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { startScene, stageChanges, stageClock, restoreScene } from "@/story/journal";
import { compilePrompt } from "@/story/prompt";
import { evaluateClock, commitClockChanges, fallbackDecision } from "./world-clock";
import { cooldownReady, DAY_MINUTES } from "./event-templates";
import { parseFaction } from "@/world/factions";
import { getFile } from "@/world/lookup";

const world = createSampleWorld();
const actor = "char-aurion";

function afterWait(days: number, storyId: string) {
  const start = startScene(world, storyId, actor, "place-emberhold");
  return stageChanges(start, "wait-turn", actor, [{ kind: "advance_calendar", days }]);
}

describe("living world", () => {
  it("upgrades old faction records with agenda defaults", () => {
    const compact = parseFaction(getFile(world, "faction-compact")!);
    expect(compact.projects.length).toBeGreaterThan(0);
    expect(compact.strength).toBeGreaterThan(0);
    const older = parseFaction({
      ...getFile(world, "faction-compact")!,
      values: {
        explanation: "Old compact.",
        goals: "Keep the river open.",
        holdings: ["place-harbor"],
        members: ["char-maera"],
        rivals: ["faction-vael"],
        allies: [],
        pressure_kind: "failed_harvest",
        pressure_level: 1,
        pressure_threshold: 3,
      },
    });
    expect(older.attitudePlayer).toBe(0);
    expect(older.projects[0]?.title).toContain("Keep the river open");
  });

  it("advances projects on a sub-day tick with the same seed", () => {
    const start = startScene(world, "subday", actor, "place-emberhold");
    const moved = stageChanges(start, "walk", actor, [
      { kind: "move", entityId: actor, locationId: "place-emberhold-hall" },
      { kind: "advance_time", minutes: 90, daysRolled: 0 },
    ]);
    const campaignId = moved.record.snapshot.campaigns[0].id;
    const left = evaluateClock(moved.record, campaignId, "walk", { days: 0, minutes: 90 });
    const right = evaluateClock(moved.record, campaignId, "walk", { days: 0, minutes: 90 });
    expect(left.days[0]?.dice).toEqual(right.days[0]?.dice);
    const before = moved.record.snapshot.campaigns[0].factions["faction-compact"]?.projects?.[0]?.progress ?? 0;
    const committed = commitClockChanges(left, fallbackDecision(left.shortlist), moved.record, campaignId);
    const clocked = stageClock(moved.record, moved.entry, committed.changes);
    const after = clocked.record.snapshot.campaigns[0].factions["faction-compact"]?.projects?.[0]?.progress ?? 0;
    expect(after).toBeGreaterThanOrEqual(before);
  });

  it("honors event cooldowns so a template does not fire twice in a row", () => {
    const waited = afterWait(3, "cooldown");
    const campaignId = waited.record.snapshot.campaigns[0].id;
    const plan = evaluateClock(waited.record, campaignId, "wait-turn", 3);
    const first = stageClock(waited.record, waited.entry, commitClockChanges(plan, fallbackDecision(plan.shortlist), waited.record, campaignId).changes);
    const fired = first.record.snapshot.campaigns[0].worldEvents[0];
    expect(fired).toBeTruthy();
    const later = stageChanges(first.record, "wait-again", actor, [{ kind: "advance_calendar", days: 1 }]);
    const nextPlan = evaluateClock(later.record, campaignId, "wait-again", 1);
    if (fired?.templateId) {
      expect(nextPlan.shortlist.some((item) => item.templateId === fired.templateId)).toBe(false);
      expect(cooldownReady(later.record.snapshot.campaigns[0], fired.templateId, 3 * DAY_MINUTES, later.record.snapshot.campaigns[0].simMinutes ?? 0)).toBe(false);
    }
  });

  it("reacts to a broken promise and reverts faction attitude on undo", () => {
    const start = startScene(world, "promise-react", actor, "place-harbor");
    const promised = stageChanges(start, "promise", actor, [{
      kind: "record_promise",
      id: "prom-tide",
      fromId: actor,
      toId: "char-maera",
      what: "Pay the tide-price",
      dueLabel: "today",
      dueDay: 1,
    }]);
    const broken = stageChanges(promised.record, "break", actor, [{
      kind: "resolve_promise",
      promiseId: "prom-tide",
      status: "broken",
    }]);
    const campaignId = broken.record.snapshot.campaigns[0].id;
    const plan = evaluateClock(broken.record, campaignId, "break", { days: 0, minutes: 0 });
    const clocked = stageClock(broken.record, broken.entry, commitClockChanges(plan, fallbackDecision(plan.shortlist), broken.record, campaignId).changes);
    const attitude = clocked.record.snapshot.campaigns[0].factions["faction-compact"]?.attitudeToPlayer ?? 0;
    expect(attitude).toBeLessThan(5);
    const undone = restoreScene(world, "promise-react", actor, "place-harbor", [promised.entry]);
    expect(undone.snapshot.campaigns[0].factions["faction-compact"]?.attitudeToPlayer ?? 5).toBe(5);
    const retried = evaluateClock(broken.record, campaignId, "break", { days: 0, minutes: 0 });
    expect(retried.reactionChanges).toEqual(plan.reactionChanges);
  });

  it("caps events per tick and keeps the world pulse small", () => {
    const waited = afterWait(3, "pulse");
    const campaignId = waited.record.snapshot.campaigns[0].id;
    const plan = evaluateClock(waited.record, campaignId, "wait-turn", 3);
    const decision = fallbackDecision(plan.shortlist);
    expect(decision.candidateIds.length).toBeLessThanOrEqual(2);
    const clocked = stageClock(waited.record, waited.entry, commitClockChanges(plan, decision, waited.record, campaignId).changes);
    const compiled = compilePrompt({
      record: clocked.record,
      campaignId,
      actorId: actor,
      query: "What news?",
      history: [],
      situational: "",
      toolMode: "native",
    });
    const pulse = compiled.sections.developments;
    const lines = pulse.split("\n").filter((line) => line.startsWith("- "));
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(compiled.prompt.length).toBeLessThanOrEqual(32000);
    const held = compilePrompt({
      record: clocked.record,
      campaignId,
      actorId: actor,
      query: "I ask Lysara about the levy",
      history: [{ id: "p", role: "player", content: "You say \"What of the levy?\"", action_mode: "say" }],
      situational: "",
      toolMode: "native",
      holdWorldPulse: true,
    });
    expect(held.sections.developments).toBe("");
  });

  it("ticks many factions and NPCs quickly", () => {
    const big = createSampleWorld();
    for (let index = 0; index < 40; index += 1) {
      big.files.push({
        id: `faction-extra-${index}`,
        slug: `extra-${index}`,
        typeId: "type-faction",
        name: `Extra ${index}`,
        values: {
          explanation: "A minor power.",
          goals: "Keep a quiet watch.",
          holdings: ["place-emberhold"],
          members: [],
          rivals: [],
          allies: [],
          pressure_kind: "levy",
          pressure_level: 0,
          pressure_threshold: 8,
        },
      });
    }
    for (let index = 0; index < 80; index += 1) {
      big.files.push({
        id: `char-extra-${index}`,
        slug: `extra-npc-${index}`,
        typeId: "type-character",
        name: `Watcher ${index}`,
        values: {
          bio: "A quiet watcher.",
          appearance: "Plain clothes.",
          race: "race-tidefolk",
          culture: "culture-harbor-compact",
          home: "place-highcairn",
          offscreenGoal: "move:place-harbor",
        },
      });
      const faction = big.files.find((file) => file.id === "faction-compact");
      if (faction && Array.isArray(faction.values.members)) {
        faction.values.members = [...faction.values.members, `char-extra-${index}`];
      }
    }
    const start = startScene(big, "perf", actor, "place-emberhold");
    const waited = stageChanges(start, "wait-perf", actor, [{ kind: "advance_calendar", days: 7 }]);
    const started = Date.now();
    const plan = evaluateClock(waited.record, waited.record.snapshot.campaigns[0].id, "wait-perf", 7);
    const elapsed = Date.now() - started;
    expect(plan.days).toHaveLength(7);
    expect(elapsed).toBeLessThan(250);
  });
});
