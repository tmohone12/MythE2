import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createSampleEngine, SAMPLE_CAMPAIGN_ID } from "@/engine/migrate";
import { emptyRecord } from "@/engine/record";
import { compileScene } from "./compiler";
import { compilePrompt, narrationFromStory, sectionOrder } from "./prompt";
import { containsDebugLeak } from "./text";

function sample() {
  return emptyRecord(createSampleEngine());
}

const SAMPLE_HISTORY = [
  {
    id: "reply-open",
    role: "narrator" as const,
    content: "Evening settles over Emberhold. You find Lysara in the long gallery, gold pins catching the forge-light.",
    action_mode: null,
  },
  {
    id: "player-say",
    role: "player" as const,
    content: "You say \"They will learn my name will not be left off a letter, but not worth blood just yet.\"",
    action_mode: "say" as const,
  },
];

describe("compiled GM prompt", () => {
  it("keeps a stable section order with static parts first", () => {
    const compiled = compilePrompt({
      record: sample(),
      campaignId: SAMPLE_CAMPAIGN_ID,
      actorId: "char-aurion",
      query: "Lysara",
      history: SAMPLE_HISTORY,
      situational: "Spoken words only.",
      toolMode: "native",
      narration: narrationFromStory({
        specVersion: 1,
        premise: "A dragonblood heir walks the Ember Coast.",
        tone: "Proud, formal, and coastal.",
        genre: "Dragonblood fantasy",
        pov: "second person, from the player character's viewpoint",
        tense: "present",
        contentStyle: "Close, grounded, and restrained.",
        rules: { principles: [], situational: [] },
        factionIds: [],
        start: { playerCharacterId: "char-aurion", locationId: "place-emberhold", timeLabel: "Day 1, evening", participantIds: ["char-aurion", "char-lysara"], knowledge: [] },
      }, "fallback"),
    });
    expect(sectionOrder(compiled.prompt)).toEqual([
      "role", "narration", "world", "scene", "player", "npcs", "lore", "beliefs", "dialogue", "situational",
    ]);
    expect(compiled.prompt.indexOf("## Game Master")).toBeLessThan(compiled.prompt.indexOf("## Current scene"));
    expect(compiled.prompt.indexOf("## Recent dialogue")).toBeLessThan(compiled.prompt.indexOf("## This turn"));
  });

  it("includes recent dialogue verbatim and does not repeat it in memories", () => {
    const compiled = compilePrompt({
      record: sample(),
      campaignId: SAMPLE_CAMPAIGN_ID,
      actorId: "char-aurion",
      query: "Lysara gallery",
      history: SAMPLE_HISTORY,
      situational: "Spoken words only.",
      toolMode: "native",
    });
    expect(compiled.sections.dialogue).toContain("You find Lysara in the long gallery, gold pins catching the forge-light.");
    expect(compiled.sections.dialogue).not.toContain("You find Lys…");
    expect(compiled.sections.memories).not.toContain("You find Lysara in the long gallery");
  });

  it("keeps lore summaries as complete sentences and hides debug strings", () => {
    const compiled = compilePrompt({
      record: sample(),
      campaignId: SAMPLE_CAMPAIGN_ID,
      actorId: "char-aurion",
      query: "High Valyrian",
      history: SAMPLE_HISTORY,
      situational: "Spoken words only.",
      toolMode: "native",
    });
    expect(compiled.prompt).toContain("High Valyrian houses claim dragonlord descent and treat rule as a birthright written in blood.");
    expect(compiled.prompt.split("Premise:").length - 1).toBe(1);
    expect(compiled.sections.lore).not.toContain("Relation: Emberhold");
    expect(compiled.sections.npcs.split("Knowledge boundaries").length - 1).toBe(1);
    expect(compiled.sections.npcs.split("Emberglass blade").length - 1).toBe(1);
    expect(compiled.prompt).not.toContain("Maera's false belief");
    expect(compiled.prompt).not.toContain("Lysara's private Compact promise");
    expect(compiled.prompt).not.toContain("for…");
    expect(compiled.prompt).not.toContain("claim…");
    expect(containsDebugLeak(compiled.prompt)).toBe(false);
    expect(compiled.prompt).not.toMatch(/reply-|player-|scene:story-/);
    const withoutTools = compiled.prompt.split("## This turn")[0];
    expect(withoutTools).not.toContain("char-aurion");
    expect(withoutTools).not.toContain("place-emberhold");
  });

  it("includes personas only for present NPCs and isolates secrets", () => {
    const record = sample();
    const scene = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "");
    expect(scene.layers.npcs).toContain("Lysara Vael");
    expect(scene.layers.npcs).toContain("Memory is cheaper than dragons");
    expect(scene.layers.npcs).not.toContain("Maera of the Docks");
    expect(scene.layers.npcs).not.toContain("Bren of Highcairn");
    expect(scene.layers.npcs).toContain("She promised the Emberglass blade to the Harbor Compact");
    expect(scene.layers.player).not.toContain("She promised the Emberglass blade to the Harbor Compact");
    expect(scene.layers.beliefs).not.toContain("promised to the Harbor Compact");

    record.snapshot.scenes[0].participantIds = ["char-aurion", "char-maera"];
    record.snapshot.campaigns[0].locations["char-maera"] = "place-emberhold";
    const harbor = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "");
    expect(harbor.layers.npcs).toContain("Maera of the Docks");
    expect(harbor.layers.npcs).toContain("The tide pays");
    expect(harbor.layers.npcs).not.toContain("She promised the Emberglass blade to the Harbor Compact");
    const maeraBlock = harbor.layers.npcs.split("## ").find((block) => block.startsWith("Maera of the Docks")) ?? "";
    expect(maeraBlock).not.toContain("She promised the Emberglass blade to the Harbor Compact");
  });

  it("drops lower-priority sections first when the budget is tight", () => {
    const record = sample();
    const history = Array.from({ length: 30 }, (_, index) => ({
      id: `msg-${index}`,
      role: (index % 2 === 0 ? "player" : "narrator") as "player" | "narrator",
      content: `Older beat ${index}. ${"The hall stays quiet. ".repeat(40)}`,
      action_mode: null,
    }));
    const compiled = compilePrompt({
      record,
      campaignId: SAMPLE_CAMPAIGN_ID,
      actorId: "char-aurion",
      query: "hall",
      history,
      situational: "No mechanical changes this turn.",
      toolMode: "native",
    });
    expect(compiled.prompt).toContain("## Game Master");
    expect(compiled.prompt).toContain("## Current scene");
    expect(compiled.prompt).toContain("## This turn");
    expect(compiled.prompt.length).toBeLessThanOrEqual(32000);
    expect(compiled.prompt).toContain("## Present characters");
    expect(compiled.prompt).toContain("## Player character");
    expect(compiled.sections.dialogue).toBeTruthy();
    if (compiled.omittedDetails.some((item) => item.startsWith("section:"))) {
      expect(compiled.omittedDetails.some((item) => item === "section:memories" || item === "section:story" || item === "section:lore")).toBe(true);
    }
  });

  it("matches the golden compiled prompt for the sample Emberhold scene", () => {
    const compiled = compilePrompt({
      record: sample(),
      campaignId: SAMPLE_CAMPAIGN_ID,
      actorId: "char-aurion",
      query: "They will learn my name",
      history: SAMPLE_HISTORY,
      situational: "Spoken words only; respond through NPCs without performing a command. No mechanical changes this turn.",
      toolMode: "json",
      narration: narrationFromStory({
        specVersion: 1,
        premise: "A narrow sea of black cliffs, dragon-forges, and river harbors. Old bloodlines keep their gods, and every character carries those shared truths with them.",
        tone: "Proud, formal, and coastal.",
        genre: "Dragonblood fantasy",
        pov: "second person, from the player character's viewpoint",
        tense: "present",
        contentStyle: "Close, grounded, and restrained. Violence stays consequential, never gleeful.",
        rules: { principles: [], situational: [] },
        factionIds: [],
        start: { playerCharacterId: "char-aurion", locationId: "place-emberhold", timeLabel: "Day 1, evening", participantIds: ["char-aurion", "char-lysara"], knowledge: [] },
      }, ""),
    });
    const golden = readFileSync(path.resolve("src/story/fixtures/sample-scene.prompt.txt"), "utf8");
    expect(compiled.prompt.trim()).toBe(golden.trim());
  });
});
