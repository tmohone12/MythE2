import { describe, expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { getFile } from "@/world/lookup";
import { defaultArtDirection, normalizeArtDirection } from "./art-direction";
import { composePortraitPrompt } from "./prompt";

describe("image prompt composition", () => {
  it("keeps art direction, bio, race, then appearance in that order", () => {
    const world = createSampleWorld();
    const aurion = getFile(world, "char-aurion")!;
    const composed = composePortraitPrompt(world, aurion, defaultArtDirection());
    expect(composed.layers.map((layer) => layer.id)).toEqual(["art", "bio", "race", "bloodline", "appearance", "scene", "avoid"]);
    expect(composed.prompt.indexOf("Art direction:")).toBeLessThan(composed.prompt.indexOf("Character:"));
    expect(composed.prompt.indexOf("Character:")).toBeLessThan(composed.prompt.indexOf("Ancestry:"));
    expect(composed.prompt.indexOf("Ancestry:")).toBeLessThan(composed.prompt.indexOf("Physical markers:"));
    expect(composed.prompt.indexOf("Physical markers:")).toBeLessThan(composed.prompt.indexOf("Appearance:"));
    expect(composed.layers[0]?.text).toContain("Painted classic");
    expect(composed.layers[0]?.text).toContain("Classical oil painting");
  });

  it("resolves race from the canonical record instead of copying it onto the character", () => {
    const world = createSampleWorld();
    const aurion = getFile(world, "char-aurion")!;
    expect(JSON.stringify(aurion.values)).not.toContain("A Valyrian body is still a human body");
    const composed = composePortraitPrompt(world, aurion, defaultArtDirection());
    const race = composed.layers.find((layer) => layer.id === "race");
    expect(race?.text).toContain("Valyrian");
    expect(race?.text).toContain("silver-gold hair");
  });

  it("adds only visual bloodline markers and leaves magical lore out of the portrait", () => {
    const world = createSampleWorld();
    const aurion = getFile(world, "char-aurion")!;
    const composed = composePortraitPrompt(world, aurion, defaultArtDirection());
    const bloodline = composed.layers.find((layer) => layer.id === "bloodline");
    expect(bloodline?.text).toContain("Silver-gold hair and violet eyes");
    expect(composed.prompt).not.toContain("high dragon affinity");
    expect(composed.prompt).not.toContain("Passes through blood");
    expect(composed.prompt).not.toContain("does not grant immunity");
    const maera = getFile(world, "char-maera")!;
    const plain = composePortraitPrompt(world, maera, defaultArtDirection());
    expect(plain.layers.some((layer) => layer.id === "bloodline")).toBe(false);
  });

  it("uses structured appearance fields and falls back when they are missing", () => {
    const world = createSampleWorld();
    const aurion = getFile(world, "char-aurion")!;
    const structured = composePortraitPrompt(world, aurion, defaultArtDirection());
    expect(structured.layers.find((layer) => layer.id === "appearance")?.text).toContain("Hair: Silver-gold");
    expect(structured.layers.find((layer) => layer.id === "appearance")?.text).toContain("Eyes: Violet");

    const bare = structuredClone(aurion);
    for (const key of ["age", "build", "face", "hair", "eyes", "skin", "clothing", "marks"]) {
      delete bare.values[key];
    }
    const fallback = composePortraitPrompt(world, bare, defaultArtDirection());
    expect(fallback.layers.find((layer) => layer.id === "appearance")?.text).toContain("Tall and spare");
  });

  it("uses the painted-classic preset and custom art direction text", () => {
    const world = createSampleWorld();
    const aurion = getFile(world, "char-aurion")!;
    const custom = composePortraitPrompt(
      world,
      aurion,
      normalizeArtDirection({ preset: "custom", custom: "Charcoal portrait on toned paper.", avoid: "text" }),
    );
    expect(custom.layers[0]?.text).toBe("Charcoal portrait on toned paper.");
    const extra = composePortraitPrompt(
      world,
      aurion,
      normalizeArtDirection({ preset: "painted-classic", custom: "Emberhold forge-light.", avoid: "" }),
    );
    expect(extra.layers[0]?.text).toContain("Painted classic");
    expect(extra.layers[0]?.text).toContain("Emberhold forge-light");
  });

  it("omits a missing race layer instead of inventing ancestry", () => {
    const world = createSampleWorld();
    const aurion = structuredClone(getFile(world, "char-aurion")!);
    aurion.values.race = null;
    const composed = composePortraitPrompt(world, aurion, defaultArtDirection());
    expect(composed.layers.some((layer) => layer.id === "race")).toBe(false);
  });
});
