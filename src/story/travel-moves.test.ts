import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as store } from "@/app/api/store/route";
import { createGM } from "@/engine/gm";
import { parseGoToCommand, resolvePlaceMatches, resolvePlaceName } from "@/engine/travel";
import { playTurn } from "@/server/turn";
import { startScene } from "@/story/journal";
import { runScene } from "@/story/run";
import { sceneTools } from "@/story/gm-tools";
import { createSampleWorld } from "@/world/seed";
import type { World } from "@/world/types";

const actor = "char-aurion";

function place(id: string, slug: string, name: string, parent: string, kind: string) {
  return {
    id,
    slug,
    typeId: "type-place",
    name,
    values: {
      explanation: `${name} is a sample place used to test travel.`,
      summary: `${name} is a sample travel place.`,
      parent,
      kind,
    },
  };
}

function travelWorld(extraTerrace = false): World {
  const world = createSampleWorld();
  world.files.push(
    place("place-chart-room", "chart-room", "The Chart Room", "place-emberhold", "room"),
    place("place-upper-terrace", "upper-dragon-terrace", "The Upper Dragon Terrace", "place-emberhold", "room"),
    place("place-lower-terrace", "lower-dragon-terrace", "The Lower Dragon Terrace", "place-harbor", "room"),
  );
  if (extraTerrace) {
    world.files.push(place("place-east-terrace", "east-dragon-terrace", "The East Dragon Terrace", "place-emberhold", "room"));
  }
  return world;
}

const refused = [
  "I refuse to go to the Upper Dragon Terrace",
  "I don't go to the Upper Dragon Terrace",
  "I ask Daenora whether we should go to the Upper Dragon Terrace",
  "Tomorrow I plan to go to the Upper Dragon Terrace",
  "Should I go to the Upper Dragon Terrace?",
  "go to the terrace?",
  "go to the Upper Dragon Terrace?",
  "I tell Naerys, \"Go to the Upper Dragon Terrace\"",
  "I watch Daenora go to the Upper Dragon Terrace",
];

describe("travel resolution", () => {
  it("resolves articles, a leading I, and a unique partial name in the current place tree", () => {
    const start = startScene(travelWorld(), "resolve", actor, "place-chart-room");
    expect(parseGoToCommand("go to the Upper Dragon Terrace")).toBe("the Upper Dragon Terrace");
    expect(parseGoToCommand("I go to the Upper Dragon Terrace")).toBe("the Upper Dragon Terrace");
    expect(parseGoToCommand("go to Upper Dragon Terrace")).toBe("Upper Dragon Terrace");
    expect(resolvePlaceName(start.snapshot, "the Upper Dragon Terrace", "place-chart-room")?.id).toBe("place-upper-terrace");
    expect(resolvePlaceName(start.snapshot, "Upper Dragon Terrace", "place-chart-room")?.id).toBe("place-upper-terrace");
    expect(resolvePlaceName(start.snapshot, "the terrace", "place-chart-room")?.id).toBe("place-upper-terrace");
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    for (const command of ["go to the Upper Dragon Terrace", "I go to the Upper Dragon Terrace", "go to Upper Dragon Terrace", "go to the terrace"]) {
      expect(gm.run_rule(command)[0], command).toMatchObject({ kind: "move", locationId: "place-upper-terrace" });
    }
    for (const phrase of refused) {
      expect(parseGoToCommand(phrase), phrase).toBeNull();
      expect(gm.run_rule(phrase), phrase).toEqual([]);
    }
  });

  it("leaves an ambiguous partial name unresolved so the GM can ask", () => {
    const start = startScene(travelWorld(true), "ambiguous", actor, "place-chart-room");
    expect(resolvePlaceName(start.snapshot, "the terrace", "place-chart-room")).toBeNull();
    expect(resolvePlaceMatches(start.snapshot, "the terrace", "place-chart-room").map((item) => item.id).sort()).toEqual([
      "place-east-terrace",
      "place-upper-terrace",
    ]);
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    expect(gm.run_rule("go to the terrace")).toEqual([]);
    const tools = sceneTools(gm, gm, [], [], start.snapshot.scenes[0].participantIds, {}, {
      record: start,
      actorId: actor,
      seed: "ambiguous",
    });
    expect(tools.invoke({ tool: "move_character", character: actor, place: "the terrace" })).toMatchObject({
      error: expect.stringContaining("ambiguous"),
      options: expect.arrayContaining(["The Upper Dragon Terrace", "The East Dragon Terrace"]),
    });
  });
});

describe("travel turns", () => {
  it.each(refused)("does not move the player for %s unless the GM calls move", async (playerText) => {
    const world = travelWorld();
    const stayed = await runScene({
      world, characterId: actor, characterSlug: "aurion", placeId: "place-chart-room",
      history: [], kind: "turn", playerText, mode: "do",
      provider: "standin", storyId: "refuse-travel", replyId: `reply-${playerText.length}`, journal: [],
    }, async () => "You stay in the Chart Room.");
    expect(stayed.locationId).toBe("place-chart-room");
    expect(stayed.entry.events.some((event) => event.kind === "move")).toBe(false);
  });

  it.each(["do", "say", "story"] as const)("saves a %s-mode move when the GM calls the move tool", async (mode) => {
    const world = travelWorld();
    const moved = await runScene({
      world, characterId: actor, characterSlug: "aurion", placeId: "place-chart-room",
      history: [], kind: "turn", playerText: "I walk to the terrace", mode,
      provider: "standin", storyId: `tool-${mode}`, replyId: `reply-${mode}`, journal: [],
    }, async (chat) => {
      if (chat.some((item) => item.role === "tool" || item.content.includes("Tool result"))) {
        return "You climb to the Upper Dragon Terrace.";
      }
      return JSON.stringify({ tool: "move_character", character: actor, place: "the terrace" });
    });
    expect(moved.locationId).toBe("place-upper-terrace");
    expect(moved.entry.receipt?.tools).toContain("move_character");
  });

  it("lets the GM ask when a move name is ambiguous instead of failing the turn", async () => {
    const asked = await runScene({
      world: travelWorld(true), characterId: actor, characterSlug: "aurion", placeId: "place-chart-room",
      history: [], kind: "turn", playerText: "I walk to the terrace", mode: "do",
      provider: "standin", storyId: "ask-terrace", replyId: "reply-ask", journal: [],
    }, async (chat) => {
      const result = chat.find((item) => item.role === "tool" || item.content.includes("Tool result"));
      if (result) {
        expect(result.content).toMatch(/ambiguous/i);
        return "Which terrace do you mean, the Upper Dragon Terrace or the East Dragon Terrace?";
      }
      return JSON.stringify({ tool: "move_character", character: actor, place: "the terrace" });
    });
    expect(asked.locationId).toBe("place-chart-room");
    expect(asked.content).toContain("Which terrace");
  });
});

describe("saved travel turns", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "mythe2-travel-"));
    vi.stubEnv("MYTHE2_DATA_DIR", dir);
    for (const key of ["GOOGLE", "GEMINI", "OPENAI", "XAI", "ANTHROPIC", "OPENROUTER", "NANOGPT"]) vi.stubEnv(`${key}_API_KEY`, "");
    vi.stubEnv("NARRATOR_API_KEY", "");
    vi.stubEnv("NARRATOR_BASE_URL", "");
    vi.stubEnv("NARRATOR_MODEL", "");
    vi.stubEnv("NARRATOR_PROVIDER", "");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  async function open() {
    const request = new Request("http://localhost/api", { method: "POST", body: JSON.stringify({ op: "start", id: "demo", characterId: actor }) });
    expect((await store(request)).status).toBe(200);
    return playTurn({ kind: "open", storyId: "demo", requestId: "opening", revision: 1 }, async () => "The hall is quiet.");
  }

  it("saves a Do-mode refusal as a normal turn", async () => {
    const opened = await open();
    const saved = await playTurn({
      kind: "turn", storyId: "demo", requestId: "refuse", revision: opened.revision, mode: "do",
      text: "I refuse to go to The High Hall",
    }, async () => "You stay where you are.");
    expect(saved.story.place_id).toBe("place-emberhold");
    expect(saved.latest?.events.some((event) => event.kind === "move")).toBe(false);
  });

  it.each(["do", "say", "story"] as const)("saves a %s-mode GM move without a story conflict", async (mode) => {
    const opened = await open();
    const saved = await playTurn({
      kind: "turn", storyId: "demo", requestId: `move-${mode}`, revision: opened.revision, mode,
      text: "I walk to The High Hall",
    }, async (chat) => {
      if (chat.some((item) => item.role === "tool" || item.content.includes("Tool result"))) {
        return "You step into The High Hall.";
      }
      return JSON.stringify({ tool: "move_character", character: actor, place: "The High Hall" });
    });
    expect(saved.story.place_id).toBe("place-emberhold-hall");
    expect(saved.latest?.receipt?.tools).toContain("move_character");
  });
});
