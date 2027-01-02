import { describe, expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { createGM } from "@/engine/gm";
import { startScene, stageChanges, restoreScene, applyPlayOverlay } from "./journal";
import { runScene } from "./run";
import { sceneTools } from "./gm-tools";
import { namesAreClose } from "@/engine/story-changes";
import { chipsFromEntry, saveSceneFiles, readScene } from "@/storage/story-files";
import type { StoryMessage } from "@/storage/types";

const world = createSampleWorld();
const actor = "char-aurion";

function toolsFor() {
  const record = startScene(world, "story-changes", actor, "place-emberhold");
  const gm = createGM(record, record.snapshot.campaigns[0].id, actor);
  return { record, gm, tools: sceneTools(gm, gm, [], [], ["char-aurion", "char-lysara"]) };
}

describe("lasting story changes", () => {
  it("rejects a duplicate character name and a missing place", () => {
    const { tools } = toolsFor();
    expect(() => tools.invoke({
      tool: "introduce_character",
      name: "Lysara",
      description: "A cousin already here.",
      appearance: "Silver hair.",
      place: "Emberhold",
    })).toThrow(/close to existing character|unauthorized|Invalid/i);
    expect(() => tools.invoke({
      tool: "introduce_place",
      name: "The Hidden Stair",
      parent: "Nowhere Keep",
      description: "A stair that is not in the world.",
    })).toThrow();
  });

  it("creates a character, restores it, and undo drops it", async () => {
    const first = await runScene({
      world, characterId: actor, characterSlug: "aurion", placeId: "place-emberhold",
      history: [], kind: "turn", playerText: "I meet Daenora.", mode: "do",
      provider: "standin", storyId: "undo-story", replyId: "reply-1", journal: [],
    }, async (chat) => {
      if (chat.some((item) => item.role === "tool" || item.content.includes("Tool result"))) {
        return "Daenora steps into the gallery.";
      }
      return JSON.stringify({
        tool: "introduce_character",
        name: "Daenora",
        description: "A harbor scout with a quiet step.",
        appearance: "Short dark hair and a salt-stained coat.",
        role: "Scout",
        place: "Emberhold",
        persona: "Watches before she speaks.",
      });
    });
    expect(first.entry.events.some((event) => event.kind === "create_character")).toBe(true);
    const restored = restoreScene(world, "undo-story", actor, "place-emberhold", [first.entry]);
    expect(restored.snapshot.entities.some((item) => item.name === "Daenora")).toBe(true);
    const undone = restoreScene(world, "undo-story", actor, "place-emberhold", []);
    expect(undone.snapshot.entities.some((item) => item.name === "Daenora")).toBe(false);
  });

  it("refuses speech or action from a dead character", () => {
    const { record, gm, tools } = toolsFor();
    const killed = gm.update([{ kind: "set_status", entityId: "char-lysara", status: "dead" }]);
    const after = stageChanges(record, "death-1", actor, killed);
    const deadGm = createGM(after.record, after.record.snapshot.campaigns[0].id, actor);
    const deadTools = sceneTools(deadGm, deadGm, [], [], after.record.snapshot.scenes[0].participantIds);
    expect(() => deadTools.invoke({ tool: "move_character", character: "Lysara Vael", place: "The High Hall" })).toThrow(/dead/i);
    expect(after.record.snapshot.campaigns[0].statuses?.["char-lysara"]).toBe("dead");
    void tools;
  });

  it("fuzzy-matches names before creating a place", () => {
    expect(namesAreClose("Emberhold", "ember hold")).toBe(true);
    expect(namesAreClose("Daenora", "Lysara Vael")).toBe(false);
    const { tools } = toolsFor();
    expect(() => tools.invoke({
      tool: "introduce_place",
      name: "Emberhold",
      parent: "The Ember Coast",
      description: "A second citadel with the same name.",
    })).toThrow(/close to existing place|unauthorized|Invalid/i);
  });

  it("gives each new character a unique id across turns", () => {
    const first = startScene(world, "ids-story", actor, "place-emberhold");
    const gm1 = createGM(first, first.snapshot.campaigns[0].id, actor);
    const created = gm1.update([{
      kind: "create_character", id: "", slug: "", name: "Daenora", description: "A scout.",
      appearance: "A salt coat.", role: "", placeId: "place-emberhold", persona: "", voice: "", motives: "",
      raceId: "", cultureId: "", bloodlineIds: [],
    }]);
    const afterFirst = stageChanges(first, "t1", actor, created);
    const gm2 = createGM(afterFirst.record, afterFirst.record.snapshot.campaigns[0].id, actor);
    const second = gm2.update([{
      kind: "create_character", id: "", slug: "", name: "Pell", description: "A porter.",
      appearance: "A rope belt.", role: "", placeId: "place-emberhold", persona: "", voice: "", motives: "",
      raceId: "", cultureId: "", bloodlineIds: [],
    }]);
    expect(created[0].kind === "create_character" && second[0].kind === "create_character" && created[0].id !== second[0].id).toBe(true);
  });

  it("leaves omitted or unknown race, culture, and bloodlines blank instead of copying the player", () => {
    const { tools, record } = toolsFor();
    const omitted = tools.invoke({
      tool: "introduce_character",
      name: "Daenora",
      description: "A harbor scout.",
      appearance: "A salt-stained coat.",
      place: "Emberhold",
    }) as { approved: { raceId: string; cultureId: string; bloodlineIds: string[] }[] };
    expect(omitted.approved[0].raceId).toBe("");
    expect(omitted.approved[0].cultureId).toBe("");
    expect(omitted.approved[0].bloodlineIds).toEqual([]);
    const player = record.snapshot.entities.find((item) => item.id === actor);
    expect(player?.fields.race).toBe("race-valyrian");
    expect(player?.fields.culture).toBe("culture-high-valyrian");

    const unknown = tools.invoke({
      tool: "introduce_character",
      name: "Pell",
      description: "A porter.",
      appearance: "A rope belt.",
      place: "Emberhold",
      race: "Moonfolk",
      culture: "Unknown Compact",
      bloodlines: ["Skyborn"],
    }) as { approved: { raceId: string; cultureId: string; bloodlineIds: string[] }[] };
    expect(unknown.approved[0].raceId).toBe("");
    expect(unknown.approved[0].cultureId).toBe("");
    expect(unknown.approved[0].bloodlineIds).toEqual([]);
    expect(record.snapshot.entities.some((item) => item.typeId === "type-race" && item.name === "Moonfolk")).toBe(false);
  });

  it("resolves existing race, culture, and bloodline names without inventing records", () => {
    const { tools } = toolsFor();
    const resolved = tools.invoke({
      tool: "introduce_character",
      name: "Sera",
      description: "A forge clerk.",
      appearance: "Ink on both sleeves.",
      place: "Emberhold",
      race: "valyrian",
      culture: "High Valyrian",
      bloodlines: ["Dragonblood"],
    }) as { approved: { raceId: string; cultureId: string; bloodlineIds: string[] }[] };
    expect(resolved.approved[0]).toMatchObject({
      raceId: "race-valyrian",
      cultureId: "culture-high-valyrian",
      bloodlineIds: ["bloodline-dragonblood"],
    });
  });

  function sceneOf(record: ReturnType<typeof startScene>) {
    return record.snapshot.scenes[0];
  }

  it("keeps the scene with the player when an NPC moves away, and undo restores the NPC", () => {
    const start = startScene(world, "npc-away", actor, "place-emberhold");
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    const moved = stageChanges(start, "away-1", actor, gm.update([
      { kind: "move", entityId: "char-lysara", locationId: "place-harbor" },
    ]));
    expect(sceneOf(moved.record).locationId).toBe("place-emberhold");
    expect(sceneOf(moved.record).participantIds).toContain(actor);
    expect(sceneOf(moved.record).participantIds).not.toContain("char-lysara");
    expect(moved.record.snapshot.campaigns[0].locations["char-lysara"]).toBe("place-harbor");
    const restored = restoreScene(world, "npc-away", actor, "place-emberhold", [moved.entry]);
    expect(restored.snapshot.scenes[0].locationId).toBe("place-emberhold");
    expect(restored.snapshot.scenes[0].participantIds).toContain(actor);
    const undone = restoreScene(world, "npc-away", actor, "place-emberhold", []);
    expect(undone.snapshot.scenes[0].locationId).toBe("place-emberhold");
    expect(undone.snapshot.scenes[0].participantIds).toContain("char-lysara");
    expect(undone.snapshot.campaigns[0].locations["char-lysara"]).toBe("place-emberhold");
  });

  it("adds an NPC who moves into the player's place, and undo removes them again", () => {
    const start = startScene(world, "npc-in", actor, "place-emberhold");
    expect(sceneOf(start).participantIds).not.toContain("char-maera");
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    const moved = stageChanges(start, "in-1", actor, gm.update([
      { kind: "move", entityId: "char-maera", locationId: "place-emberhold" },
    ]));
    expect(sceneOf(moved.record).locationId).toBe("place-emberhold");
    expect(sceneOf(moved.record).participantIds).toEqual(expect.arrayContaining([actor, "char-lysara", "char-maera"]));
    const undone = restoreScene(world, "npc-in", actor, "place-emberhold", []);
    expect(undone.snapshot.scenes[0].participantIds).not.toContain("char-maera");
    expect(undone.snapshot.campaigns[0].locations["char-maera"]).toBe("place-harbor");
  });

  it("moves the scene only when the player moves, and undo returns the player", () => {
    const start = startScene(world, "player-move", actor, "place-emberhold");
    const moved = stageChanges(start, "player-1", actor, [
      { kind: "move", entityId: actor, locationId: "place-harbor" },
    ]);
    expect(sceneOf(moved.record).locationId).toBe("place-harbor");
    expect(sceneOf(moved.record).participantIds).toContain(actor);
    expect(sceneOf(moved.record).participantIds).toContain("char-maera");
    expect(sceneOf(moved.record).participantIds).not.toContain("char-lysara");
    const restored = restoreScene(world, "player-move", actor, "place-emberhold", [moved.entry]);
    expect(restored.snapshot.scenes[0].locationId).toBe("place-harbor");
    const undone = restoreScene(world, "player-move", actor, "place-emberhold", []);
    expect(undone.snapshot.scenes[0].locationId).toBe("place-emberhold");
    expect(undone.snapshot.campaigns[0].locations[actor]).toBe("place-emberhold");
    expect(undone.snapshot.scenes[0].participantIds).toContain("char-lysara");
  });

  it("removes an NPC who moves from the current room to a parent place", () => {
    const start = startScene(world, "chart-leave", actor, "place-emberhold-hall");
    start.snapshot.scenes[0].locationId = "place-emberhold-hall";
    start.snapshot.campaigns[0].locations[actor] = "place-emberhold-hall";
    start.snapshot.campaigns[0].locations["char-lysara"] = "place-emberhold-hall";
    start.snapshot.scenes[0].participantIds = [actor, "char-lysara"];
    const moved = stageChanges(start, "leave-1", actor, createGM(start, start.snapshot.campaigns[0].id, actor).update([
      { kind: "move", entityId: "char-lysara", locationId: "place-emberhold" },
    ]));
    expect(moved.record.snapshot.scenes[0].participantIds).toContain(actor);
    expect(moved.record.snapshot.scenes[0].participantIds).not.toContain("char-lysara");
  });

  it("keeps authored participants whose stored location is a parent place", () => {
    const start = startScene(world, "chart-room", actor, "place-emberhold-hall");
    start.snapshot.scenes[0].locationId = "place-emberhold-hall";
    start.snapshot.campaigns[0].locations[actor] = "place-emberhold-hall";
    start.snapshot.campaigns[0].locations["char-lysara"] = "place-emberhold";
    start.snapshot.campaigns[0].locations["char-maera"] = "place-emberhold";
    start.snapshot.scenes[0].participantIds = [actor, "char-lysara", "char-maera"];
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    const introduced = stageChanges(start, "intro-1", actor, gm.update([{
      kind: "create_character", id: "", slug: "", name: "Daenora", description: "A scout.",
      appearance: "A salt coat.", role: "", placeId: "place-emberhold-hall", persona: "", voice: "", motives: "",
      raceId: "", cultureId: "", bloodlineIds: [],
    }]));
    expect(introduced.record.snapshot.scenes[0].participantIds).toEqual(expect.arrayContaining([actor, "char-lysara", "char-maera"]));
    const statusGm = createGM(introduced.record, introduced.record.snapshot.campaigns[0].id, actor);
    const injured = stageChanges(introduced.record, "status-1", actor, statusGm.update([
      { kind: "set_status", entityId: actor, status: "injured" },
    ]));
    expect(injured.record.snapshot.scenes[0].locationId).toBe("place-emberhold-hall");
    expect(injured.record.snapshot.scenes[0].participantIds).toEqual(expect.arrayContaining([actor, "char-lysara", "char-maera"]));
  });

  it("adds only exact-location characters on arrival, and caps a crowded city", () => {
    const nested = structuredClone(world);
    nested.files.push(
      { id: "place-region", slug: "region", typeId: "type-place", name: "The Region", values: { explanation: "A region.", parent: null, kind: "region" } },
      { id: "place-city", slug: "city", typeId: "type-place", name: "The City", values: { explanation: "A city.", parent: "place-region", kind: "city" } },
      { id: "place-building", slug: "building", typeId: "type-place", name: "The Building", values: { explanation: "A building.", parent: "place-city", kind: "building" } },
      { id: "place-room", slug: "room", typeId: "type-place", name: "The Room", values: { explanation: "A room.", parent: "place-building", kind: "room" } },
      { id: "place-terrace", slug: "terrace", typeId: "type-place", name: "The Terrace", values: { explanation: "A terrace.", parent: "place-building", kind: "room" } },
    );
    const levels = ["place-region", "place-city", "place-building", "place-room", "place-terrace"];
    for (let index = 0; index < 28; index += 1) {
      nested.files.push({
        id: `char-extra-${index}`,
        slug: `extra-${index}`,
        typeId: "type-character",
        name: `Extra ${index}`,
        values: {
          bio: "A local.",
          appearance: "Plain clothes.",
          race: "race-valyrian",
          culture: "culture-high-valyrian",
          home: index < 12 ? "place-city" : levels[index % levels.length],
        },
      });
    }
    const start = startScene(nested, "nested-arrival", actor, "place-room");
    start.snapshot.scenes[0].locationId = "place-room";
    start.snapshot.campaigns[0].locations[actor] = "place-room";
    start.snapshot.scenes[0].participantIds = [actor];
    const roomMove = stageChanges(start, "to-terrace", actor, [
      { kind: "move", entityId: actor, locationId: "place-terrace" },
    ]);
    const terraceIds = roomMove.record.snapshot.scenes[0].participantIds;
    expect(terraceIds).toContain(actor);
    expect(terraceIds.every((id) => id === actor || roomMove.record.snapshot.campaigns[0].locations[id] === "place-terrace")).toBe(true);
    expect(terraceIds.length).toBeLessThanOrEqual(8);
    expect(terraceIds.length).toBeGreaterThan(1);
    const cityMove = stageChanges(roomMove.record, "to-city", actor, [
      { kind: "move", entityId: actor, locationId: "place-city" },
    ]);
    const cityIds = cityMove.record.snapshot.scenes[0].participantIds;
    expect(cityIds).toContain(actor);
    expect(cityIds.every((id) => id === actor || cityMove.record.snapshot.campaigns[0].locations[id] === "place-city")).toBe(true);
    expect(cityIds.length).toBe(8);
  });

  it("keeps the player in the scene if their status changes, and lets a returned character rejoin", () => {
    const start = startScene(world, "status-return", actor, "place-emberhold");
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    const playerDead = stageChanges(start, "player-status", actor, gm.update([
      { kind: "set_status", entityId: actor, status: "dead" },
    ]));
    expect(playerDead.record.snapshot.scenes[0].participantIds).toContain(actor);
    expect(playerDead.record.snapshot.campaigns[0].statuses?.[actor]).toBe("dead");
    const living = startScene(world, "status-return-2", actor, "place-emberhold");
    const missing = stageChanges(living, "missing-1", actor, createGM(living, living.snapshot.campaigns[0].id, actor).update([
      { kind: "set_status", entityId: "char-lysara", status: "missing" },
    ]));
    expect(missing.record.snapshot.scenes[0].participantIds).not.toContain("char-lysara");
    const returned = stageChanges(missing.record, "alive-1", actor, createGM(missing.record, missing.record.snapshot.campaigns[0].id, actor).update([
      { kind: "set_status", entityId: "char-lysara", status: "alive" },
    ]));
    expect(returned.record.snapshot.scenes[0].participantIds).toContain("char-lysara");
  });

  it("labels a deleted record chip without a link", () => {
    const start = startScene(world, "chip-deleted", actor, "place-emberhold");
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    const gained = stageChanges(start, "gain-chip", actor, gm.update([{
      kind: "gain_item", characterId: actor, itemId: "", slug: "", name: "Chart glass", description: "A small lens.",
    }]));
    const itemId = gained.record.snapshot.campaigns[0].heldItems?.[actor]?.find((item) => item.name === "Chart glass")?.itemId;
    const cleaned = applyPlayOverlay(gained.record, { edits: {}, deleted: [itemId!] });
    const chips = chipsFromEntry(gained.entry, cleaned.snapshot, actor, "chip-deleted");
    expect(chips[0]?.label).toContain("(deleted)");
    expect(chips[0]?.href).toBeNull();
  });

  it("cascade-cleans a deleted held item so the story still loads", () => {
    const start = startScene(world, "delete-item", actor, "place-emberhold");
    const gm = createGM(start, start.snapshot.campaigns[0].id, actor);
    const gained = stageChanges(start, "gain-1", actor, gm.update([{
      kind: "gain_item", characterId: actor, itemId: "", slug: "", name: "Chart glass", description: "A small lens.",
    }]));
    const itemId = gained.record.snapshot.campaigns[0].heldItems?.[actor]?.find((item) => item.name === "Chart glass")?.itemId;
    expect(itemId).toBeTruthy();
    const cleaned = applyPlayOverlay(gained.record, { edits: {}, deleted: [itemId!] });
    expect(cleaned.snapshot.campaigns[0].inventory[actor] ?? []).not.toContain(itemId);
    expect((cleaned.snapshot.campaigns[0].heldItems?.[actor] ?? []).some((item) => item.itemId === itemId)).toBe(false);
    expect(cleaned.snapshot.entities.some((item) => item.id === itemId)).toBe(false);
  });

  it("saves story changes with the turn so a later restore matches", async () => {
    const files = new Map<string, string>();
    const tx = {
      async read(key: string) { return files.get(key) ?? null; },
      write(key: string, text: string) { files.set(key, text); },
      append(key: string, entry: unknown) { files.set(key, (files.get(key) ?? "") + JSON.stringify(entry) + "\n"); },
    };
    const first = await runScene({
      world, characterId: actor, characterSlug: "aurion", placeId: "place-emberhold",
      history: [], kind: "open", provider: "standin", storyId: "save-story", replyId: "open-save", journal: [],
    }, async (chat) => {
      if (chat.some((item) => item.role === "tool" || item.content.includes("Tool result"))) {
        return "A scout named Daenora waits by the door.";
      }
      return JSON.stringify({
        tool: "introduce_character",
        name: "Daenora",
        description: "A harbor scout.",
        appearance: "A salt-stained coat.",
        place: "Emberhold",
      });
    });
    const story = {
      id: "save-story", character_id: actor, character_name: "Aurion", character_slug: "aurion",
      updated_at: new Date().toISOString(), place_id: "place-emberhold", journal: [first.entry],
    };
    const messages: StoryMessage[] = [{ id: "open-save", role: "narrator", content: "A scout named Daenora waits by the door.", action_mode: null }];
    await saveSceneFiles(tx, world, story, messages, null);
    expect(files.get("stories/save-story/changes.jsonl")).toContain("Daenora");
    const saved = await readScene(tx, "save-story");
    const restored = restoreScene(world, "save-story", actor, "place-emberhold", saved?.story.journal ?? []);
    expect(restored.snapshot.entities.some((item) => item.name === "Daenora")).toBe(true);
    await saveSceneFiles(tx, world, { ...story, journal: [] }, [], "open-save");
    expect(files.get("stories/save-story/changes.jsonl")).toContain("\"reverted\":true");
    const afterUndo = restoreScene(world, "save-story", actor, "place-emberhold", []);
    expect(afterUndo.snapshot.entities.some((item) => item.name === "Daenora")).toBe(false);
  });
});
