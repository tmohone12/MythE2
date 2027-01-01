import { describe, expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { createSampleEngine, engineFromWorld, projectWorld } from "./migrate";

describe("sample world migration", () => {
  it("projects the Ember Coast sample back into the player world", () => {
    const world = projectWorld(createSampleEngine());
    const sample = createSampleWorld();
    expect(world.name).toBe(sample.name);
    expect(world.files.map((file) => file.id).sort()).toEqual(sample.files.map((file) => file.id).sort());
    expect(world.files.find((file) => file.id === "char-aurion")?.values.culture).toBe("culture-high-valyrian");
  });

  it("migrates an older saved world document into the layered schema", () => {
    const snapshot = engineFromWorld(createSampleWorld());
    expect(snapshot.entities.every((entity) => entity.layer === "world")).toBe(true);
    expect(snapshot.campaigns).toHaveLength(1);
    expect(snapshot.scenes).toHaveLength(1);
    expect(snapshot.knowledge.length).toBeGreaterThan(0);
  });
});
