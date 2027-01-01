import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_WORLD_FILES, MAX_WORLD_TYPES } from "@/world/limits";
import { EXAMPLE_STORY, INVALID_STORY_MISSING_REFERENCE } from "./example";
import { STORY_JSON_SCHEMA, storySchemaJson } from "./schema";
import { storyTemplate } from "./template";
import { validateStoryPackage } from "./validate";

describe("story spec", () => {
  it("accepts the complete example and both templates", () => {
    expect(validateStoryPackage(EXAMPLE_STORY)).toEqual({ ok: true, issues: [] });
    expect(validateStoryPackage(storyTemplate("blank")).ok).toBe(true);
    expect(validateStoryPackage(storyTemplate("ember")).ok).toBe(true);
  });

  it("accepts an older package that has no bloodline type or character bloodlines", () => {
    const older = structuredClone(EXAMPLE_STORY);
    older.world.types = older.world.types.filter((type) => type.id !== "type-bloodline");
    const character = older.world.types.find((type) => type.id === "type-character");
    if (!character) throw new Error("missing character type");
    character.fields = character.fields.filter((field) => field.key !== "bloodlines" && field.key !== "socialRank");
    for (const file of older.world.files) {
      delete file.values.bloodlines;
      delete file.values.socialRank;
    }
    expect(validateStoryPackage(older)).toEqual({ ok: true, issues: [] });
  });

  it("rejects a missing culture reference with a path an agent can fix", () => {
    const result = validateStoryPackage(INVALID_STORY_MISSING_REFERENCE);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.path.startsWith("world") && /exist|Culture|culture/i.test(issue.message + issue.hint))).toBe(true);
  });

  it("rejects persona text that names another character's private belief", () => {
    const broken = structuredClone(EXAMPLE_STORY);
    const maera = broken.world.files.find((file) => file.id === "char-maera");
    if (!maera) throw new Error("missing Maera");
    maera.values.knowledgeBounds = "Does not know Ioren's private secret about the lamp.";
    const result = validateStoryPackage(broken);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.path === "world.files[id=char-maera]" && /private/i.test(issue.message))).toBe(true);
  });

  it("rejects a starting scene that omits the player character", () => {
    const broken = structuredClone(EXAMPLE_STORY);
    broken.story.start.participantIds = ["char-ioren"];
    const result = validateStoryPackage(broken);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.path === "story.start.participantIds")).toBe(true);
  });

  it("keeps the committed JSON Schema in sync with the code types", async () => {
    const onDisk = await readFile(path.resolve("docs/story.schema.json"), "utf8");
    expect(onDisk).toBe(storySchemaJson());
    expect(STORY_JSON_SCHEMA.properties.world.$ref).toBe("#/$defs/World");
    expect(STORY_JSON_SCHEMA.$defs.World.required).toEqual(["id", "name", "summary", "types", "files"]);
    expect(STORY_JSON_SCHEMA.$defs.World.properties.types.maxItems).toBe(MAX_WORLD_TYPES);
    expect(STORY_JSON_SCHEMA.$defs.World.properties.files.maxItems).toBe(MAX_WORLD_FILES);
  });
});
