import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as store } from "@/app/api/store/route";
import { importStory, startCampaign, validateStory } from "@/authoring/core";
import { EXAMPLE_STORY } from "@/authoring/example";
import { createSampleWorld } from "@/world/seed";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mythe2-story-settings-"));
  vi.stubEnv("MYTHE2_DATA_DIR", dir);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const request = (body: object) => new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });

it("rejects a world save that would leave story settings pointing at missing records", async () => {
  await importStory(dir, EXAMPLE_STORY);
  const before = await readFile(join(dir, "world/story.json"), "utf8");
  const response = await store(request({ op: "saveWorld", world: createSampleWorld() }));
  expect(response.status).toBe(500);
  expect(await readFile(join(dir, "world/story.json"), "utf8")).toBe(before);
  expect((await validateStory(dir)).ok).toBe(true);
});

it("repairs story settings when the sample world is restored", async () => {
  await importStory(dir, EXAMPLE_STORY);
  const response = await store(request({ op: "resetSample" }));
  expect(response.status).toBe(200);
  const story = JSON.parse(await readFile(join(dir, "world/story.json"), "utf8")) as { start: { playerCharacterId: string } };
  expect(story.start.playerCharacterId).toBe("char-aurion");
  expect((await validateStory(dir)).ok).toBe(true);
  await expect(startCampaign(dir, { id: "ember-reset" })).resolves.toMatchObject({ characterId: "char-aurion" });
});

it("surfaces unreadable story settings instead of ignoring them", async () => {
  await importStory(dir, EXAMPLE_STORY);
  await writeFile(join(dir, "world/story.json"), "{not json", "utf8");
  await expect(validateStory(dir)).resolves.toMatchObject({ ok: false });
});
