import { describe, expect, it } from "vitest";
import { getFileBySlug } from "@/world/lookup";
import { createSampleWorld } from "@/world/seed";
import { buildNarratorContext, formatNarratorContext, resolveTravelDestination } from "./context";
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
    expect(context.definitions.some((item) => item.name === "Dragonblood")).toBe(true);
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

describe("travel destination resolver", () => {
  const world = createSampleWorld();

  it("resolves exact go to and travel to commands to a full place name", () => {
    expect(resolveTravelDestination(world, "go to Emberhold")?.id).toBe("place-emberhold");
    expect(resolveTravelDestination(world, "travel to Highcairn")?.id).toBe("place-highcairn");
    expect(resolveTravelDestination(world, "Go to The Glass Harbor.")?.id).toBe("place-harbor");
    expect(resolveTravelDestination(world, "  travel   to   Emberhold!  ")?.id).toBe("place-emberhold");
  });

  it("accepts a leading I and a unique partial name, and rejects prose or extra words", () => {
    expect(resolveTravelDestination(world, "I go to Emberhold")?.id).toBe("place-emberhold");
    expect(resolveTravelDestination(world, "go to Glass Harbor")?.id).toBe("place-harbor");
    expect(resolveTravelDestination(world, "we should travel to Highcairn")).toBeNull();
    expect(resolveTravelDestination(world, "go to Emberhold and wait")).toBeNull();
    expect(resolveTravelDestination(world, "go to Emberhold's gate")).toBeNull();
    expect(resolveTravelDestination(world, "look at Emberhold")).toBeNull();
    expect(resolveTravelDestination(world, "Emberhold")).toBeNull();
    expect(resolveTravelDestination(world, "go to")).toBeNull();
    expect(resolveTravelDestination(world, "I refuse to go to Emberhold")).toBeNull();
  });

  it("rejects ambiguous duplicate place names", () => {
    const duplicate = { ...world, files: [...world.files, { ...getFileBySlug(world, "emberhold")!, id: "place-emberhold-2", slug: "emberhold-two" }] };
    expect(resolveTravelDestination(duplicate, "go to Emberhold")).toBeNull();
  });

  it("ignores non-place entities with the same name", () => {
    const sameNameCharacter = {
      ...world,
      files: [
        ...world.files,
        { id: "char-other", slug: "other", typeId: "type-character", name: "Highcairn", values: {} },
      ],
    };
    expect(resolveTravelDestination(sameNameCharacter, "go to Highcairn")?.id).toBe("place-highcairn");
  });
});
