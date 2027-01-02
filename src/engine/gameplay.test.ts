import { describe, expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { createGM } from "@/engine/gm";
import { startScene, stageChanges, restoreScene } from "@/story/journal";
import { outcomeTier, resolveCheck } from "./checks";
import { candidateTravelDestination, parseGoToCommand, resolvePlaceName, travelCost, travelHint } from "./travel";
import { embeddingKey, encodeVector, decodeVector, EMBEDDING_DIMS } from "@/story/embeddings";
import { pruneEmbeddings, serializeEmbeddingCache, loadEmbeddingCache } from "@/story/embedding-store";
import { compilePrompt } from "@/story/prompt";
import { sceneTools } from "@/story/gm-tools";
import { runScene } from "@/story/run";

const world = createSampleWorld();
const actor = "char-aurion";

describe("ability checks", () => {
  it("rolls the same seeded check and undo removes it", () => {
    const start = startScene(world, "checks", actor, "place-emberhold");
    const campaign = start.snapshot.campaigns[0];
    const first = resolveCheck({
      snapshot: start.snapshot,
      campaign,
      actorId: actor,
      request: { skill: "Athletics", difficulty: "hard", stakes: "Climb the wet stair." },
      seed: "seed-a",
    });
    const again = resolveCheck({
      snapshot: start.snapshot,
      campaign,
      actorId: actor,
      request: { skill: "Athletics", difficulty: "hard", stakes: "Climb the wet stair." },
      seed: "seed-a",
    });
    expect(again).toEqual(first);
    expect(first.label).toMatch(/Athletics vs Hard \(16\): \d+ [+-] \d+ = \d+, /);
    const saved = stageChanges(start, "check-1", actor, [{ kind: "record_check", check: first }]);
    expect(saved.entry.events.some((event) => event.kind === "record_check")).toBe(true);
    const undone = restoreScene(world, "checks", actor, "place-emberhold", []);
    expect(undone.events.some((event) => event.kind === "record_check")).toBe(false);
  });

  it("reuses the same check seed after undo and resend of the same turn", () => {
    const start = startScene(world, "undo-seed", actor, "place-emberhold");
    const campaign = start.snapshot.campaigns[0];
    const turnIndex = 1;
    const seed = `undo-seed|${turnIndex}`;
    const first = resolveCheck({
      snapshot: start.snapshot,
      campaign,
      actorId: actor,
      request: { skill: "Athletics", difficulty: "hard", stakes: "Leap the gap." },
      seed,
    });
    const resent = resolveCheck({
      snapshot: start.snapshot,
      campaign,
      actorId: actor,
      request: { skill: "Athletics", difficulty: "hard", stakes: "Leap the gap." },
      seed: `undo-seed|${turnIndex}`,
    });
    expect(resent.roll).toBe(first.roll);
    expect(resent.total).toBe(first.total);
    expect(resent.label).toBe(first.label);
    const otherTurn = resolveCheck({
      snapshot: start.snapshot,
      campaign,
      actorId: actor,
      request: { skill: "Athletics", difficulty: "hard", stakes: "Leap the gap." },
      seed: `undo-seed|${turnIndex + 1}`,
    });
    expect(otherTurn.seed).not.toBe(first.seed);
  });

  it("maps totals onto the five outcome tiers", () => {
    expect(outcomeTier(1, 12, 12)).toBe("critical_failure");
    expect(outcomeTier(8, 10, 16)).toBe("failure");
    expect(outcomeTier(10, 14, 16)).toBe("mixed");
    expect(outcomeTier(12, 16, 16)).toBe("success");
    expect(outcomeTier(20, 22, 16)).toBe("critical");
  });
});

describe("travel time", () => {
  it("uses minutes, hours, and days from the place tree", () => {
    const start = startScene(world, "travel", actor, "place-emberhold");
    expect(travelCost(start.snapshot, "place-emberhold", "place-emberhold-hall").tier).toBe("local");
    expect(travelCost(start.snapshot, "place-emberhold", "place-emberhold-hall").minutes).toBeGreaterThan(0);
    expect(travelCost(start.snapshot, "place-emberhold", "place-harbor").days).toBe(1);
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    expect(gm.run_rule("go to The High Hall")).toEqual([
      { kind: "move", entityId: actor, locationId: "place-emberhold-hall" },
      { kind: "advance_time", minutes: 10, daysRolled: 0 },
    ]);
    const moved = stageChanges(start, "walk-1", actor, gm.run_rule("go to The High Hall"));
    expect(moved.record.snapshot.campaigns[0].calendarDay).toBe(1);
    expect(moved.record.snapshot.scenes[0].locationId).toBe("place-emberhold-hall");
    const journey = stageChanges(start, "sail-1", actor, gm.run_rule("go to The Glass Harbor"));
    expect(journey.record.snapshot.campaigns[0].calendarDay).toBe(2);
  });

  it("hints a candidate place and never treats refusal or questions as a shortcut", () => {
    const start = startScene(world, "expect-travel", actor, "place-emberhold");
    expect(candidateTravelDestination(start.snapshot, "place-emberhold", "I walk to The High Hall")?.id).toBe("place-emberhold-hall");
    expect(travelHint(start.snapshot, "place-emberhold", "I walk to The High Hall")).toContain("probably The High Hall");
    expect(candidateTravelDestination(start.snapshot, "place-emberhold", "After I finish, I go to find my dragon")).toBeNull();
    expect(parseGoToCommand("go to the High Hall")).toBe("the High Hall");
    expect(parseGoToCommand("I go to High Hall")).toBe("High Hall");
    expect(parseGoToCommand("I refuse to go to The High Hall")).toBeNull();
    expect(parseGoToCommand("go to the terrace?")).toBeNull();
    expect(parseGoToCommand("go to The High Hall?")).toBeNull();
    expect(resolvePlaceName(start.snapshot, "the hall", "place-emberhold")?.id).toBe("place-emberhold-hall");
  });

  it("does not move the player when the narrator skips the move tool", async () => {
    const stayed = await runScene({
      world, characterId: actor, characterSlug: "aurion", placeId: "place-emberhold",
      history: [], kind: "turn", playerText: "I walk to The High Hall", mode: "story",
      provider: "standin", storyId: "story-travel", replyId: "reply-travel", journal: [],
    }, async (chat) => {
      expect(chat[0].content).toContain("If the player is traveling now, the destination is probably The High Hall; call move_character.");
      return "You reach The High Hall.";
    });
    expect(stayed.locationId).toBe("place-emberhold");
    expect(stayed.entry.events.some((event) => event.kind === "move")).toBe(false);
  });

  it("does not invent a move when the travel phrase does not name a place", async () => {
    const stayed = await runScene({
      world, characterId: actor, characterSlug: "aurion", placeId: "place-emberhold",
      history: [], kind: "turn", playerText: "After I finish with them, I go to find my dragon", mode: "story",
      provider: "standin", storyId: "story-dragon", replyId: "reply-dragon", journal: [],
    }, async () => "You look for the dragon and stay in the hall.");
    expect(stayed.locationId).toBe("place-emberhold");
    expect(stayed.entry.events.some((event) => event.kind === "move")).toBe(false);
  });
});

describe("inventory and embeddings", () => {
  it("rejects losing an item the character does not hold", () => {
    const start = startScene(world, "inv", actor, "place-emberhold");
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    expect(() => gm.update([{ kind: "lose_item", characterId: actor, itemId: "item-compass", name: "Tide compass" }])).toThrow(/does not hold/);
    const gained = stageChanges(start, "gain-1", actor, gm.update([{
      kind: "gain_item", characterId: actor, itemId: "", slug: "", name: "Harbor rope", description: "A coil of wet rope.", quantity: 2,
    }]));
    expect(gained.record.snapshot.campaigns[0].heldItems?.[actor]?.some((item) => item.name === "Harbor rope" && item.quantity === 2)).toBe(true);
  });

  it("resolves the OpenRouter narrator key and prunes undone embeddings", async () => {
    expect(embeddingKey("", { provider: "compatible", baseUrl: "https://openrouter.ai/api/v1", keys: { compatible: "", openrouter: "" } })).toBe("");
    const previous = process.env.NARRATOR_API_KEY;
    process.env.NARRATOR_API_KEY = "narrator-openrouter-key";
    process.env.NARRATOR_PROVIDER = "compatible";
    process.env.NARRATOR_BASE_URL = "https://openrouter.ai/api/v1";
    expect(embeddingKey("")).toBe("narrator-openrouter-key");
    process.env.NARRATOR_API_KEY = previous;
    const packed = encodeVector([0.1234, -0.5, 1]);
    expect(decodeVector(packed)).toHaveLength(3);
    expect(EMBEDDING_DIMS).toBe(256);
    const cache = await loadEmbeddingCache(serializeEmbeddingCache([
      { id: "keep", model: "openai/text-embedding-3-small", hash: "abc", vector: [0.1, 0.2] },
      { id: "gone", model: "openai/text-embedding-3-small", hash: "def", vector: [0.3, 0.4] },
    ]));
    expect(pruneEmbeddings(cache, new Set(["keep"])).map((item) => item.id)).toEqual(["keep"]);
    expect(serializeEmbeddingCache(cache)).not.toContain("\n  ");
  });

  it("keeps the player sheet in the protected core", () => {
    const start = startScene(world, "sheet", actor, "place-emberhold");
    const compiled = compilePrompt({
      record: start,
      campaignId: start.snapshot.campaigns[0].id,
      actorId: actor,
      query: "",
      history: [],
      instructions: "Speak in short sentences.",
      situational: "No mechanical changes this turn.",
      toolMode: "native",
    });
    expect(compiled.sections.player).toContain("Condition:");
    expect(compiled.sections.player).toContain("Skills:");
    expect(compiled.sections.player).toContain("Carrying:");
    expect(compiled.sections.role).toContain("Speak in short sentences.");
    expect(compiled.sections.role).toContain("request_check");
  });

  it("lets the GM request a check through the tool surface", () => {
    const start = startScene(world, "tool-check", actor, "place-emberhold");
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    const tools = sceneTools(gm, gm, [], [], [actor], {}, {
      record: start,
      actorId: actor,
      seed: "tool-seed",
      enabled: true,
    });
    const result = tools.invoke({ tool: "request_check", skill: "Athletics", difficulty: "hard", stakes: "Climb." }) as { label: string; tier: string };
    expect(result.label).toMatch(/Athletics vs Hard/);
    expect(tools.proposed.some((change) => change.kind === "record_check")).toBe(true);
  });
});
