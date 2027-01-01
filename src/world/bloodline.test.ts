import { describe, expect, it } from "vitest";
import { EXAMPLE_STORY } from "@/authoring/example";
import { ensureBloodlineType, TYPE_BLOODLINE, visualBloodlineMarkers } from "./bloodline";
import { TYPE_CHARACTER } from "./builtins";
import { getFile } from "./lookup";
import { createSampleWorld } from "./seed";
import type { World } from "./types";

function olderWorld(): World {
  const world = structuredClone(EXAMPLE_STORY.world);
  world.types = world.types.filter((type) => type.id !== TYPE_BLOODLINE);
  const character = world.types.find((type) => type.id === TYPE_CHARACTER);
  if (!character) throw new Error("missing character type");
  character.fields = character.fields.filter((field) => field.key !== "bloodlines" && field.key !== "socialRank");
  return world;
}

describe("bloodline type", () => {
  it("adds the built-in type and optional character fields without inventing records", () => {
    const older = olderWorld();
    const upgraded = ensureBloodlineType(older);
    expect(upgraded).not.toBe(older);
    expect(upgraded.types.some((type) => type.id === TYPE_BLOODLINE)).toBe(true);
    const character = upgraded.types.find((type) => type.id === TYPE_CHARACTER);
    expect(character?.fields.some((field) => field.key === "bloodlines")).toBe(true);
    expect(character?.fields.some((field) => field.key === "socialRank")).toBe(true);
    expect(upgraded.files).toEqual(older.files);
    expect(ensureBloodlineType(upgraded)).toBe(upgraded);
  });

  it("reads only visual markers for image prompts", () => {
    const world = createSampleWorld();
    const aurion = getFile(world, "char-aurion")!;
    const markers = visualBloodlineMarkers(world, aurion);
    expect(markers).toContain("Silver-gold hair and violet eyes");
    expect(markers).not.toContain("dragon affinity");
    expect(markers).not.toContain("Passes through blood");
  });
});
