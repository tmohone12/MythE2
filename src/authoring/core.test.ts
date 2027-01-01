import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXAMPLE_STORY, INVALID_STORY_MISSING_REFERENCE } from "./example";
import {
  createRecord,
  exportStory,
  getStory,
  importStory,
  initStory,
  startCampaign,
  updateRecord,
  validateStory,
} from "./core";
import { loadCampaign } from "@/storage/story-files";
import { withVault } from "@/storage/transaction";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mythe2-authoring-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function vaultText(rel: string): Promise<string | null> {
  try {
    return await readFile(join(dir, rel), "utf8");
  } catch {
    return null;
  }
}

describe("authoring core", () => {
  it("round-trips JSON and Markdown import/export", async () => {
    await initStory(dir, "blank");
    await importStory(dir, EXAMPLE_STORY);
    const exported = await exportStory(dir, join(dir, "export"));
    expect(exported.world.id).toBe("lantern-archive");
    expect(exported.story.start.knowledge).toHaveLength(2);
    expect(await readFile(join(dir, "export/world/files/char-ioren/bio.md"), "utf8")).toContain("Lantern Archive");
    const other = await mkdtemp(join(tmpdir(), "mythe2-roundtrip-"));
    try {
      const imported = await importStory(other, join(dir, "export"));
      expect(imported.story.world.files.map((file) => file.id).sort()).toEqual(exported.world.files.map((file) => file.id).sort());
      expect((await getStory(other)).story.start.playerCharacterId).toBe("char-maera");
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  it("leaves the vault unchanged when an invalid package is rejected", async () => {
    await importStory(dir, EXAMPLE_STORY);
    const beforeWorld = await vaultText("world/world.json");
    const beforeStory = await vaultText("world/story.json");
    const beforeLog = await vaultText("world/changes.jsonl");
    await expect(importStory(dir, INVALID_STORY_MISSING_REFERENCE)).rejects.toThrow(/invalid|exist|Culture/i);
    expect(await vaultText("world/world.json")).toBe(beforeWorld);
    expect(await vaultText("world/story.json")).toBe(beforeStory);
    expect(await vaultText("world/changes.jsonl")).toBe(beforeLog);
    await expect(updateRecord(dir, "char-maera", { values: { culture: "culture-missing" } })).rejects.toThrow();
    expect(await vaultText("world/world.json")).toBe(beforeWorld);
  });

  it("re-imports the same package without a second write", async () => {
    const first = await importStory(dir, EXAMPLE_STORY);
    expect(first.unchanged).toBe(false);
    const log = await vaultText("world/changes.jsonl");
    const second = await importStory(dir, structuredClone(EXAMPLE_STORY));
    expect(second.unchanged).toBe(true);
    expect(await vaultText("world/changes.jsonl")).toBe(log);
  });

  it("starts a campaign from the authored scene and knowledge", async () => {
    await importStory(dir, EXAMPLE_STORY);
    const started = await startCampaign(dir, { id: "archive-night" });
    expect(started).toMatchObject({ id: "archive-night", characterId: "char-maera", placeId: "place-archive" });
    const again = await startCampaign(dir, { id: "archive-night" });
    expect(again.id).toBe("archive-night");
    await withVault(dir, async (tx) => {
      const campaign = await loadCampaign(tx, "archive-night");
      expect(campaign?.initial.scene.locationId).toBe("place-archive");
      expect(campaign?.initial.knowledge.some((item) => item.id === "know-ioren-lamp" && item.visibility === "holder")).toBe(true);
    });
  });

  it("starts a non-default character with the authored knowledge", async () => {
    await importStory(dir, EXAMPLE_STORY);
    await startCampaign(dir, { id: "clerk-night", characterId: "char-ioren" });
    await withVault(dir, async (tx) => {
      const campaign = await loadCampaign(tx, "clerk-night");
      expect(campaign?.initial.knowledge.some((item) => item.id === "know-ioren-lamp")).toBe(true);
    });
  });

  it("records old and new story settings in the ledger", async () => {
    await importStory(dir, EXAMPLE_STORY);
    const log = await vaultText("world/changes.jsonl");
    expect(log).toContain("\"kind\":\"story_saved\"");
    expect(log).toContain("\"previous\"");
    expect(log).toContain("\"next\"");
    expect(log).toContain("know-ioren-lamp");
  });

  it("creates a bloodline and lets a character reference it", async () => {
    await initStory(dir, "blank");
    await createRecord(dir, {
      typeId: "type-bloodline",
      id: "bloodline-riverborn",
      name: "Riverborn",
      values: {
        explanation: "Riverborn is an inherited harbor lineage with a feel for current and tide.",
        summary: "Riverborn is an inherited harbor lineage.",
        physicalMarkers: "Salt-pale eyes.",
        affinities: "A feel for current and tide.",
      },
    });
    await updateRecord(dir, "char-player", { values: { bloodlines: ["bloodline-riverborn"], socialRank: "Deckhand" } });
    const result = await validateStory(dir);
    expect(result.ok).toBe(true);
    const story = await getStory(dir);
    expect(story.world.files.find((file) => file.id === "char-player")?.values.bloodlines).toEqual(["bloodline-riverborn"]);
    const exported = await exportStory(dir);
    expect(exported.world.files.some((file) => file.id === "bloodline-riverborn")).toBe(true);
  });

  it("builds a small world through create and then validates it", async () => {
    await initStory(dir, "blank");
    await createRecord(dir, {
      typeId: "type-place",
      id: "place-docks",
      name: "The Docks",
      values: { explanation: "Wet boards and tide-lamps.", parent: "place-start" },
    });
    const result = await validateStory(dir);
    expect(result.ok).toBe(true);
    expect((await getStory(dir)).world.files.some((file) => file.id === "place-docks")).toBe(true);
  });
});
