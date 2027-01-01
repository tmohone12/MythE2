import { describe, expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { runNarratorTurn } from "./run";

describe("narrator without a database", () => {
  it("opens a story from the shipped world and the given history", async () => {
    const world = createSampleWorld();
    const character = world.files.find((file) => file.slug === "aurion");
    expect(character).toBeTruthy();
    let full = "";
    for await (const chunk of runNarratorTurn({
      world,
      characterId: character!.id,
      characterSlug: character!.slug,
      placeId: typeof character!.values.home === "string" ? character!.values.home : null,
      history: [],
      kind: "open",
      provider: "standin",
    })) {
      full += chunk;
    }
    expect(full.trim().length).toBeGreaterThan(40);
    expect(full).toMatch(/Aurion|Emberhold|ember/i);
  });
});
