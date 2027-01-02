import { describe, expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { createGM } from "@/engine/gm";
import { startScene, stageChanges, restoreScene } from "./journal";
import { sceneTools, GM_CORE_RULES, withCoreRules, styleFromSavedInstructions } from "./gm-tools";
import { composeNarratorInstructions } from "@/authoring/manifest";
import { compilePrompt } from "./prompt";
import { buildArchive } from "./archive";
import { retrieveMemories, rankMemories, itemsFromMessages } from "./retrieval";
import { npcMemories } from "./npc-memory";
import { formatThreadsAndPromises } from "./threads";
import { runScene } from "./run";

const world = createSampleWorld();
const actor = "char-aurion";

describe("protected core GM rules", () => {
  it("keeps core rules when custom style replaces the defaults", () => {
    const composed = composeNarratorInstructions("Speak in short sentences.", null);
    expect(composed).toContain(GM_CORE_RULES);
    expect(composed).toContain("Speak in short sentences.");
    expect(composed).toContain("Never default to the player's race");
    expect(composed).toContain("Any change to the player's location, including falls and consequences of a check, requires move_character before narrating it.");
    const compiled = compilePrompt({
      record: startScene(world, "core", actor, "place-emberhold"),
      campaignId: "story:core",
      actorId: actor,
      query: "",
      history: [],
      instructions: "Speak in short sentences.",
      situational: "No mechanical changes this turn.",
      toolMode: "native",
    });
    expect(compiled.sections.role).toContain("Leave player choices to the player.");
    expect(compiled.sections.role).toContain("Speak in short sentences.");
    expect(compiled.sections.player).toContain("Aurion");
  });

  it("keeps older full default instructions working", () => {
    const legacy = styleFromSavedInstructions(`${GM_CORE_RULES}\nKeep the tone close and quiet.`);
    expect(withCoreRules(legacy)).toContain("Keep the tone close and quiet.");
    expect(withCoreRules("Speak in short sentences.")).toContain(GM_CORE_RULES);
  });
});

describe("introduce character guidance", () => {
  it("fills an obvious role and warns when race and culture copy the player unnamed", () => {
    const record = startScene(world, "intro", actor, "place-emberhold");
    const gm = createGM(record, record.snapshot.campaigns[0].id, actor);
    const player = record.snapshot.entities.find((item) => item.id === actor)!;
    const raceId = String(player.fields.race);
    const cultureId = String(player.fields.culture);
    const tools = sceneTools(gm, gm, [], [], ["char-aurion"], {
      playerRaceId: raceId,
      playerCultureId: cultureId,
      playerRaceName: record.snapshot.entities.find((item) => item.id === raceId)?.name,
      playerCultureName: record.snapshot.entities.find((item) => item.id === cultureId)?.name,
      mentionedText: "I meet a guard.",
    });
    const result = tools.invoke({
      tool: "introduce_character",
      name: "Harbor Guard",
      description: "A guard at the gate.",
      appearance: "A dented helm.",
      place: "Emberhold",
      race: raceId,
      culture: cultureId,
    }) as { approved: { role: string }[]; warning?: string };
    expect(result.approved[0].role).toBe("Guard");
    expect(result.warning).toMatch(/match the player/i);
  });
});

describe("NPC scene exit", () => {
  it("removes an NPC who moves to a parent place", () => {
    const start = startScene(world, "parent-move", actor, "place-emberhold-hall");
    start.snapshot.scenes[0].locationId = "place-emberhold-hall";
    start.snapshot.campaigns[0].locations[actor] = "place-emberhold-hall";
    start.snapshot.campaigns[0].locations["char-lysara"] = "place-emberhold-hall";
    start.snapshot.scenes[0].participantIds = [actor, "char-lysara"];
    const moved = stageChanges(start, "up-1", actor, createGM(start, start.snapshot.campaigns[0].id, actor).update([
      { kind: "move", entityId: "char-lysara", locationId: "place-emberhold" },
    ]));
    expect(moved.record.snapshot.scenes[0].locationId).toBe("place-emberhold-hall");
    expect(moved.record.snapshot.scenes[0].participantIds).not.toContain("char-lysara");
  });
});

describe("summaries, retrieval, threads, and promises", () => {
  it("writes compact chapter summaries after enough turns", () => {
    const start = startScene(world, "chapters", actor, "place-emberhold");
    const messages = Array.from({ length: 10 }, (_, index) => ({
      id: `r${index}`,
      role: "narrator" as const,
      content: `Turn ${index}. Lysara promised to keep the gallery quiet.`,
      action_mode: null,
    }));
    const journal = messages.map((message) => stageChanges(start, message.id, actor, []).entry);
    const archive = buildArchive("chapters", actor, journal, messages);
    expect(archive.layered.chapters.length).toBeGreaterThan(0);
    expect(archive.chaptersMarkdown).toContain("Chapter 1");
    expect(archive.layered.arcSummary.length).toBeGreaterThan(0);
  });

  it("ranks memories by relevance, recency, and importance", () => {
    const items = itemsFromMessages([
      { id: "old", role: "narrator", content: "The hall was empty.", action_mode: null },
      { id: "promise", role: "narrator", content: "Lysara promised the Emberglass blade.", action_mode: null },
      { id: "recent", role: "narrator", content: "Rain on the harbor stones.", action_mode: null },
    ]);
    const ranked = rankMemories(items, "Lysara promised the blade", ["Lysara Vael"]);
    expect(ranked[0]?.id).toBe("promise");
    const retrieved = retrieveMemories({
      archived: [
        { id: "promise", role: "narrator", content: "Lysara promised the Emberglass blade.", action_mode: null },
        { id: "other", role: "narrator", content: "A gull crossed the yard.", action_mode: null },
      ],
      query: "What did Lysara promise?",
      relatedNames: ["Lysara Vael"],
    });
    expect(retrieved[0]?.id).toBe("promise");
  });

  it("validates threads and promises, shows overdue ones, and undo reverts them", async () => {
    const first = await runScene({
      world, characterId: actor, characterSlug: "aurion", placeId: "place-emberhold",
      history: [], kind: "turn", playerText: "I ask Lysara for a promise.", mode: "do",
      provider: "standin", storyId: "threads", replyId: "reply-thread", journal: [],
    }, async (chat) => {
      if (chat.some((item) => item.role === "tool" || item.content.includes("Tool result"))) {
        return "Lysara agrees to keep the gallery watch.";
      }
      return JSON.stringify({
        tool: "open_thread",
        title: "Gallery watch",
        kind: "quest",
        summary: "Keep the gallery quiet tonight.",
        characters: ["Lysara Vael"],
        place: "Emberhold",
      });
    });
    expect(first.entry.events.some((event) => event.kind === "open_thread")).toBe(true);
    const opened = restoreScene(world, "threads", actor, "place-emberhold", [first.entry]);
    expect(opened.snapshot.campaigns[0].threads?.[0]?.title).toBe("Gallery watch");
    const gm = createGM(opened, opened.snapshot.campaigns[0].id, actor);
    expect(() => gm.update([{
      kind: "record_promise", id: "", fromId: actor, toId: actor, what: "Impossible", dueLabel: "", dueDay: null,
    }])).toThrow(/themselves/);
    const promised = stageChanges(opened, "promise-1", actor, gm.update([{
      kind: "record_promise", id: "", fromId: "char-lysara", toId: actor, what: "Keep the gallery watch", dueLabel: "Day 1", dueDay: 1,
    }]));
    promised.record.snapshot.campaigns[0].calendarDay = 3;
    const text = formatThreadsAndPromises(promised.record.snapshot, ["char-aurion", "char-lysara"], "place-emberhold");
    expect(text).toContain("Gallery watch");
    expect(text).toContain("OVERDUE");
    const undone = restoreScene(world, "threads", actor, "place-emberhold", []);
    expect(undone.snapshot.campaigns[0].threads ?? []).toEqual([]);
    expect(undone.snapshot.campaigns[0].promises ?? []).toEqual([]);
  });

  it("keeps a compact NPC memory for a present character", () => {
    const start = startScene(world, "npc-mem", actor, "place-emberhold");
    const entry = stageChanges(start, "mem-1", actor, []).entry;
    const memory = npcMemories(start.snapshot, [entry], [
      { id: "ask-1", role: "player", content: "You ask Lysara to keep the gallery quiet.", action_mode: "do" },
      { id: "mem-1", role: "narrator", content: "The hall stays dim. Lysara promised to keep the gallery quiet.", action_mode: null },
    ], actor);
    expect(memory.get("char-lysara")).toContain("Lysara promised");
    expect(memory.get("char-lysara")).not.toContain("The hall stays dim");
  });
});
