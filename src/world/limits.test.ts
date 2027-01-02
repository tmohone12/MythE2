import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as store } from "@/app/api/store/route";
import { exportStory, getStory, importStory } from "@/authoring/core";
import { STORY_JSON_SCHEMA } from "@/authoring/schema";
import { validateStoryPackage } from "@/authoring/validate";
import { readWorldFiles, writeWorldFiles, type WorldIO } from "@/storage/world-files";
import { storyAtCap, worldAtCap } from "./cap-fixture";
import { isWorld } from "./guard";
import { MAX_WORLD_FILES, MAX_WORLD_REQUEST_BYTES, MAX_WORLD_TYPES } from "./limits";

function memoryIO(): WorldIO & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    async read(path) {
      return files.get(path) ?? null;
    },
    write(path, text) {
      files.set(path, text);
    },
  };
}

describe("world size caps", () => {
  it("keeps the schema, guard, and shared constants on the same numbers", () => {
    expect(MAX_WORLD_TYPES).toBe(500);
    expect(MAX_WORLD_FILES).toBe(5000);
    expect(STORY_JSON_SCHEMA.$defs.World.properties.types.maxItems).toBe(MAX_WORLD_TYPES);
    expect(STORY_JSON_SCHEMA.$defs.World.properties.files.maxItems).toBe(MAX_WORLD_FILES);
  });

  it("accepts a world at the cap and rejects one record or type past it", () => {
    const world = worldAtCap();
    expect(world.types).toHaveLength(MAX_WORLD_TYPES);
    expect(world.files).toHaveLength(MAX_WORLD_FILES);
    expect(isWorld(world)).toBe(true);

    const extraType = structuredClone(world);
    extraType.types.push({
      id: "type-overflow",
      slug: "overflow",
      name: "Overflow",
      builtIn: false,
      designation: null,
      fields: [{ key: "explanation", label: "Explanation", kind: "longtext" }],
    });
    expect(isWorld(extraType)).toBe(false);

    const extraFile = structuredClone(world);
    extraFile.files.push({
      id: "item-overflow",
      slug: "item-overflow",
      typeId: "type-item",
      name: "Overflow",
      values: { explanation: "One record too many." },
    });
    expect(isWorld(extraFile)).toBe(false);
  });

  it("validates and round-trips a world at the cap", async () => {
    const pkg = storyAtCap();
    expect(validateStoryPackage(pkg)).toEqual({ ok: true, issues: [] });
    expect(JSON.stringify(pkg).length).toBeLessThan(MAX_WORLD_REQUEST_BYTES);
    expect(JSON.stringify({ op: "saveWorld", world: pkg.world }).length).toBeLessThan(MAX_WORLD_REQUEST_BYTES);

    const io = memoryIO();
    writeWorldFiles(io, pkg.world);
    await expect(readWorldFiles(io)).resolves.toEqual(pkg.world);

    const dir = await mkdtemp(join(tmpdir(), "mythe2-cap-"));
    try {
      const imported = await importStory(dir, pkg);
      expect(imported.unchanged).toBe(false);
      expect(imported.story.world.types).toHaveLength(MAX_WORLD_TYPES);
      expect(imported.story.world.files).toHaveLength(MAX_WORLD_FILES);
      const loaded = await getStory(dir);
      expect(loaded.world.files).toHaveLength(MAX_WORLD_FILES);
      expect(loaded.world.types).toHaveLength(MAX_WORLD_TYPES);
      expect(loaded.world.files.find((file) => file.id === "char-0000")?.values.bio).toBe(
        "The player character of the cap-sized world.",
      );
      const exported = await exportStory(dir);
      expect(exported.world.files).toHaveLength(MAX_WORLD_FILES);
      const again = await importStory(dir, pkg);
      expect(again.unchanged).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 20000);

  it("reports the type and record caps when a package is too large", () => {
    const tooManyTypes = storyAtCap();
    tooManyTypes.world.types.push({
      id: "type-overflow",
      slug: "overflow",
      name: "Overflow",
      builtIn: false,
      designation: null,
      fields: [{ key: "explanation", label: "Explanation", kind: "longtext" }],
    });
    const typeResult = validateStoryPackage(tooManyTypes);
    expect(typeResult.ok).toBe(false);
    expect(typeResult.issues[0]?.path).toBe("world.types");
    expect(typeResult.issues[0]?.message).toContain(String(MAX_WORLD_TYPES));

    const tooManyFiles = storyAtCap();
    tooManyFiles.world.files.push({
      id: "item-overflow",
      slug: "item-overflow",
      typeId: "type-item",
      name: "Overflow",
      values: { explanation: "One record too many." },
    });
    const fileResult = validateStoryPackage(tooManyFiles);
    expect(fileResult.ok).toBe(false);
    expect(fileResult.issues[0]?.path).toBe("world.files");
    expect(fileResult.issues[0]?.message).toContain(String(MAX_WORLD_FILES));
  });

  it("lets the store API save and reload a world at the cap", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mythe2-cap-store-"));
    vi.stubEnv("MYTHE2_DATA_DIR", dir);
    try {
      const world = worldAtCap();
      const save = await store(new Request("http://localhost/api/store", {
        method: "POST",
        body: JSON.stringify({ op: "saveWorld", world }),
      }));
      expect(save.status).toBe(200);
      const load = await store(new Request("http://localhost/api/store", {
        method: "POST",
        body: JSON.stringify({ op: "loadWorld" }),
      }));
      expect(load.status).toBe(200);
      const payload = await load.json() as { world: { files: unknown[]; types: unknown[] } };
      expect(payload.world.files).toHaveLength(MAX_WORLD_FILES);
      expect(payload.world.types).toHaveLength(MAX_WORLD_TYPES);
    } finally {
      vi.unstubAllEnvs();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});
