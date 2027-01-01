import { describe, expect, it } from "vitest";
import { getFileBySlug } from "@/world/lookup";
import { createSampleWorld } from "@/world/seed";
import { buildNarratorContext, formatNarratorContext } from "./context";
import { writeStandInReply } from "./standin";

describe("world to narrator context", () => {
  it("gives the narrator Aurion, his shared definitions, home, and nearby kin", () => {
    const world = createSampleWorld();
    const aurion = getFileBySlug(world, "aurion")!;
    const context = buildNarratorContext(world, aurion);
    const packet = formatNarratorContext(context);

    expect(context.character.name).toBe("Aurion");
    expect(context.character.bio).toContain("House Vael");
    expect(context.definitions.some((item) => item.name === "Valyrian")).toBe(true);
    expect(context.definitions.some((item) => item.name === "High Valyrian")).toBe(true);
    expect(packet).toContain("Dragonblooded Valyrian");
    expect(context.definitions.some((item) => item.name === "Vhael the Unbound Flame")).toBe(true);
    expect(context.place?.name).toBe("Emberhold");
    expect(context.nearby.map((person) => person.name)).toContain("Lysara Vael");
    expect(context.nearby.map((person) => person.name)).not.toContain("Maera of the Docks");
  });

  it("lets the stand-in narrator speak from those world files", () => {
    const world = createSampleWorld();
    const aurion = getFileBySlug(world, "aurion")!;
    const context = buildNarratorContext(world, aurion);
    const opening = writeStandInReply(context, null);
    expect(opening).toContain("Emberhold");
    expect(opening).toContain("High Valyrian");
    expect(opening).toContain("Dragonblooded Valyrian");
    expect(opening).toContain("Lysara Vael");
    expect(opening).toMatch(/["“]/);
  });
});
