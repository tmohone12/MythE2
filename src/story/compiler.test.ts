import { describe, expect, it } from "vitest";
import { createSampleEngine, SAMPLE_CAMPAIGN_ID } from "@/engine/migrate";
import { emptyRecord } from "@/engine/record";
import type { KnowledgeRecord } from "@/engine/types";
import { compileScene } from "./compiler";

function sample() {
  return emptyRecord(createSampleEngine());
}

describe("scene context compiler", () => {
  it("compiles the authoritative scene, premise, actor, balance and key definitions", () => {
    const record = sample();
    const result = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "House Vael");

    expect(result.locationId).toBe("place-emberhold");
    expect(result.participants).toEqual(["char-aurion", "char-lysara"]);
    expect(result.prompt).toContain("The Ember Coast");
    expect(result.prompt).toContain("black cliffs");
    expect(result.prompt).toContain("Emberhold");
    expect(result.sections.scene).toContain("Place: Emberhold, in The Ember Coast");
    expect(result.sections.scene).toContain("Nearby places:");
    expect(result.sections.scene).toContain("The High Hall");
    expect(result.sections.scene).not.toContain("place-emberhold");
    expect(result.prompt).toContain("Day 1");
    expect(result.prompt).toContain("Aurion");
    expect(result.prompt).toContain("Lysara Vael");
    expect(result.prompt).toContain("10 marks");
    expect(result.prompt).toContain("High Valyrian");
    expect(result.prompt).toContain("Vhael the Unbound Flame");
    expect(result.prompt).toContain("The fire remembers.");
    expect(result.prompt).toContain("Aurion was raised in Emberhold.");
    expect(result.prompt).toMatch(/beliefs/i);
    expect(result.prompt).toMatch(/believed true/i);
    expect(result.prompt).toMatch(/world truth/i);
    expect(result.sources).toContain("know-aurion-home");
    expect(result.sources).toContain("scene-emberhold");
    expect(result.omitted).toBe(0);
  });

  it("never includes another holder's private knowledge in the player-facing prompt or sources", () => {
    const record = sample();
    record.snapshot.knowledge.push(
      {
        id: "know-secret-lysara",
        campaignId: SAMPLE_CAMPAIGN_ID,
        holderId: "char-lysara",
        subjectId: "char-aurion",
        statement: "LYSARA_ONLY_SECRET_991",
        believedTrue: true,
        visibility: "holder",
      },
      {
        id: "know-secret-maera",
        campaignId: SAMPLE_CAMPAIGN_ID,
        holderId: "char-maera",
        subjectId: "house-vael",
        statement: "MAERA_ONLY_SECRET_773",
        believedTrue: true,
        visibility: "holder",
      },
      {
        id: "know-public-rumor",
        campaignId: SAMPLE_CAMPAIGN_ID,
        holderId: "char-lysara",
        subjectId: null,
        statement: "A PUBLIC_RUMOR_554 travels the docks.",
        believedTrue: true,
        visibility: "public",
      },
    );

    const aurion = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "secret");
    expect(aurion.layers.beliefs).not.toContain("LYSARA_ONLY_SECRET_991");
    expect(aurion.prompt).toContain("LYSARA_ONLY_SECRET_991");
    expect(aurion.layers.npcs).toContain("LYSARA_ONLY_SECRET_991");
    expect(aurion.prompt).not.toContain("MAERA_ONLY_SECRET_773");
    expect(aurion.prompt).not.toContain("The tide pays.");
    expect(aurion.prompt).toContain("PUBLIC_RUMOR_554");
    expect(aurion.sources).toContain("know-secret-lysara");
    expect(aurion.layers.npcs).toContain("LYSARA_ONLY_SECRET_991");
    expect(aurion.sources).not.toContain("know-secret-maera");
    expect(aurion.sources).toContain("know-public-rumor");

    const bystander = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "");
    expect(bystander.prompt).toContain("Aurion was raised in Emberhold.");
    expect(bystander.layers.beliefs).not.toContain("Harbor Compact");
    expect(bystander.layers.npcs).toContain("She promised the Emberglass blade to the Harbor Compact");
    expect(bystander.sources).toContain("know-lysara-promise");
  });

  it("includes the holder's own private knowledge only for that holder", () => {
    const record = sample();
    record.snapshot.scenes[0].participantIds.push("char-lysara");
    const lysara = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-lysara", "blade");
    expect(lysara.prompt).toContain("The Emberglass blade was promised to the Harbor Compact.");
    expect(lysara.sources).toContain("know-lysara-promise");
  });

  it("distinguishes a false scoped belief from authoritative truth", () => {
    const record = sample();
    // Put Maera into the active scene so her own false belief is compiled.
    record.snapshot.scenes[0].participantIds.push("char-maera");
    record.snapshot.campaigns[0].locations["char-maera"] = "place-emberhold";
    const result = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-maera", "House Vael motto");

    expect(result.prompt).toContain('House Vael\'s motto is "The tide pays."');
    expect(result.prompt).toMatch(/believed false|wrongly believes/i);
    expect(result.prompt).toContain("The fire remembers.");
    expect(result.prompt).toMatch(/may be false/i);
    expect(result.sources).toContain("know-maera-motto");
    expect(result.layers.beliefs).not.toContain("promised to the Harbor Compact");
  });

  it("rejects mismatched actor, campaign and scene inputs", () => {
    const record = sample();
    expect(() => compileScene(record, "campaign-missing", "char-aurion", "")).toThrow();
    expect(() => compileScene(record, SAMPLE_CAMPAIGN_ID, "char-missing", "")).toThrow();
    // Maera is a valid campaign character, but not an active participant in Emberhold.
    expect(() => compileScene(record, SAMPLE_CAMPAIGN_ID, "char-maera", "")).toThrow();
    // A place is not a playable actor.
    expect(() => compileScene(record, SAMPLE_CAMPAIGN_ID, "place-emberhold", "")).toThrow();
    // No scene belongs to this campaign.
    record.snapshot.scenes[0].campaignId = "campaign-other";
    expect(() => compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "")).toThrow();
  });

  it("rejects actor entities from another campaign", () => {
    const record = sample();
    record.snapshot.entities.push({
      id: "char-other-campaign",
      typeId: "type-character",
      layer: "campaign",
      campaignId: "campaign-other",
      sceneId: null,
      slug: "other",
      name: "Other",
      fields: { bio: "Elsewhere.", appearance: "Elsewhere." },
      lore: "Elsewhere.",
    });
    record.snapshot.scenes[0].participantIds.push("char-other-campaign");
    expect(() => compileScene(record, SAMPLE_CAMPAIGN_ID, "char-other-campaign", "")).toThrow();
  });

  it("is fresh and deterministic without mutating the record", () => {
    const record = sample();
    const before = JSON.stringify(record);
    const first = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "dragon");
    const second = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "dragon");
    expect(second).toEqual(first);
    expect(JSON.stringify(record)).toBe(before);
    first.participants.push("mutated");
    first.sources.push("mutated");
    const third = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "dragon");
    expect(third.participants).toEqual(["char-aurion", "char-lysara"]);
    expect(third.sources).not.toContain("mutated");
  });

  it("returns typed layers split at logical boundaries that match the prompt", () => {
    const record = sample();
    const result = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "House Vael");

    expect(Object.keys(result.layers).sort()).toEqual(["beliefs", "definitions", "npcs", "player", "scene", "stable"]);
    for (const value of Object.values(result.layers)) expect(typeof value).toBe("string");
    expect(result.layers.stable).toContain("World premise");
    expect(result.layers.stable).not.toContain("Present:");
    expect(result.layers.scene).toContain("## Current scene");
    expect(result.layers.scene).toContain("Place: Emberhold");
    expect(result.layers.scene).toContain("Present:");
    expect(result.layers.scene).toContain("Lysara Vael");
    expect(result.layers.player).toContain("## Player character");
    expect(result.layers.player).toContain("Name: Aurion");
    expect(result.layers.scene).not.toContain("## World premise");
    expect(result.layers.definitions).toContain("Relevant lore");
    expect(result.layers.definitions).toContain("High Valyrian");
    expect(result.layers.beliefs).toMatch(/beliefs/i);
    expect(result.layers.beliefs).toContain("Aurion was raised in Emberhold.");
    expect(result.layers.definitions).not.toContain("Aurion's beliefs");
    expect(result.prompt).toContain(result.layers.stable);
    expect(result.prompt).toContain(result.layers.beliefs);
    expect(result.prompt).not.toContain("scene-emberhold");
    expect(result.prompt).not.toContain("char-aurion");
  });

  it("includes declared NPC motivation and relationship fields beside bio and appearance", () => {
    const record = sample();
    const lysara = record.snapshot.entities.find((entity) => entity.id === "char-lysara");
    if (!lysara) throw new Error("missing fixture");
    const characterType = record.snapshot.types.find((type) => type.id === "type-character");
    if (!characterType) throw new Error("missing type");

    // Undeclared fields must not be projected.
    lysara.fields.motivation = "UNDECLARED_MOTIVE_101";
    lysara.fields.relationship = "UNDECLARED_RELATION_102";
    const undeclared = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "Lysara");
    expect(undeclared.prompt).not.toContain("UNDECLARED_MOTIVE_101");
    expect(undeclared.prompt).not.toContain("UNDECLARED_RELATION_102");

    characterType.fields.push(
      { key: "motivation", label: "Motivation", kind: "longtext" },
      { key: "relationship", label: "Relationship", kind: "text" },
    );
    lysara.fields.motivation = "LYSARA_MOTIVE_KEEP_HOUSE_VAEL_SOLVENT_103";
    lysara.fields.relationship = "LYSARA_TRUSTS_AURION_WITH_THE_BLADE_104";

    const result = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "");
    expect(result.layers.npcs).toContain("Bio:");
    expect(result.layers.npcs).toContain("Appearance:");
    expect(result.layers.npcs).toContain("Motivation: LYSARA_MOTIVE_KEEP_HOUSE_VAEL_SOLVENT_103");
    expect(result.layers.npcs).toContain("Relationship: LYSARA_TRUSTS_AURION_WITH_THE_BLADE_104");
    expect(result.prompt).toContain("LYSARA_MOTIVE_KEEP_HOUSE_VAEL_SOLVENT_103");
    expect(result.prompt).toContain("LYSARA_TRUSTS_AURION_WITH_THE_BLADE_104");
  });

  it("refreshes NPC key facts for edits, scene switches and viewpoint switches", () => {
    const record = sample();
    const characterType = record.snapshot.types.find((type) => type.id === "type-character");
    if (!characterType) throw new Error("missing type");
    characterType.fields.push(
      { key: "motivation", label: "Motivation", kind: "longtext" },
      { key: "relationship", label: "Relationship", kind: "text" },
    );
    const lysara = record.snapshot.entities.find((entity) => entity.id === "char-lysara");
    const maera = record.snapshot.entities.find((entity) => entity.id === "char-maera");
    const aurion = record.snapshot.entities.find((entity) => entity.id === "char-aurion");
    if (!lysara || !maera || !aurion) throw new Error("missing fixture");

    lysara.fields.motivation = "LYSARA_OLD_MOTIVE_201";
    lysara.fields.relationship = "LYSARA_OLD_BOND_202";
    const first = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "");
    expect(first.prompt).toContain("LYSARA_OLD_MOTIVE_201");

    lysara.fields.motivation = "LYSARA_EDITED_MOTIVE_203";
    lysara.fields.relationship = "LYSARA_EDITED_BOND_204";
    const edited = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "");
    expect(edited.prompt).toContain("LYSARA_EDITED_MOTIVE_203");
    expect(edited.prompt).toContain("LYSARA_EDITED_BOND_204");
    expect(edited.prompt).not.toContain("LYSARA_OLD_MOTIVE_201");
    expect(edited.prompt).not.toContain("LYSARA_OLD_BOND_202");

    // Switch the actor to a different scene with a different participant set.
    record.snapshot.scenes[0].participantIds = ["char-lysara"];
    record.snapshot.scenes.push({
      id: "scene-glass-harbor",
      campaignId: SAMPLE_CAMPAIGN_ID,
      locationId: "place-harbor",
      participantIds: ["char-aurion", "char-maera"],
      timeLabel: "Day 1, night",
    });
    maera.fields.motivation = "MAERA_HARBOR_MOTIVE_205";
    maera.fields.relationship = "MAERA_HARBOR_BOND_206";
    const switched = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "");
    expect(switched.participants).toEqual(["char-aurion", "char-maera"]);
    expect(switched.locationId).toBe("place-harbor");
    expect(switched.prompt).toContain("MAERA_HARBOR_MOTIVE_205");
    expect(switched.prompt).toContain("MAERA_HARBOR_BOND_206");
    expect(switched.prompt).not.toContain("LYSARA_EDITED_MOTIVE_203");
    expect(switched.layers.npcs).not.toContain("Lysara Vael");

    // Switch the viewpoint: the former player character becomes an NPC present in the scene.
    aurion.fields.motivation = "AURION_MOTIVE_207";
    aurion.fields.relationship = "AURION_BOND_208";
    const viewpoint = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-maera", "");
    expect(viewpoint.prompt).toContain("Name: Maera of the Docks");
    expect(viewpoint.prompt).toContain("AURION_MOTIVE_207");
    expect(viewpoint.prompt).toContain("AURION_BOND_208");
    expect(viewpoint.layers.scene).toContain("MAERA_HARBOR_MOTIVE_205");
    expect(viewpoint.prompt).not.toContain("LYSARA_EDITED_MOTIVE_203");
  });

  it("excludes cross-layer names and ids from nested references and ranking inputs", () => {
    const record = sample();
    const hiddenPlace = {
      id: "place-hidden-scene",
      typeId: "type-place",
      layer: "scene" as const,
      campaignId: SAMPLE_CAMPAIGN_ID,
      sceneId: "scene-other",
      slug: "hidden-place",
      name: "HIDDEN_PLACE_NAME_301",
      fields: { explanation: "HIDDEN_PLACE_BIO_302" },
      lore: "HIDDEN_PLACE_LORE_303",
    };
    const hiddenGod = {
      id: "god-hidden-campaign",
      typeId: "type-god",
      layer: "campaign" as const,
      campaignId: "campaign-other",
      sceneId: null,
      slug: "hidden-god",
      name: "HIDDEN_GOD_NAME_304",
      fields: { explanation: "HIDDEN_GOD_BIO_305" },
      lore: "HIDDEN_GOD_LORE_306",
    };
    record.snapshot.entities.push(hiddenPlace, hiddenGod);

    const house = record.snapshot.entities.find((entity) => entity.id === "house-vael");
    const emberhold = record.snapshot.entities.find((entity) => entity.id === "place-emberhold");
    const lysara = record.snapshot.entities.find((entity) => entity.id === "char-lysara");
    if (!house || !emberhold || !lysara) throw new Error("missing fixture");
    house.fields.seat = hiddenPlace.id;
    emberhold.fields.parent = hiddenPlace.id;
    lysara.fields.gods = ["god-vhael", hiddenGod.id];

    for (const query of ["", "House Vael", "HIDDEN_PLACE_NAME_301 HIDDEN_GOD_NAME_304"]) {
      const result = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", query);
      for (const leak of [
        "HIDDEN_PLACE_NAME_301",
        "HIDDEN_PLACE_BIO_302",
        "HIDDEN_PLACE_LORE_303",
        hiddenPlace.id,
        "HIDDEN_GOD_NAME_304",
        "HIDDEN_GOD_BIO_305",
        "HIDDEN_GOD_LORE_306",
        hiddenGod.id,
      ]) {
        expect(result.prompt).not.toContain(leak);
        expect(result.layers.scene).not.toContain(leak);
        expect(result.layers.definitions).not.toContain(leak);
        expect(result.sources).not.toContain(leak);
      }
    }
  });

  it("filters cross-layer knowledge holders and subjects before ranking and output", () => {
    const record = sample();
    const outsider = {
      id: "char-outsider-campaign",
      typeId: "type-character",
      layer: "campaign" as const,
      campaignId: "campaign-other",
      sceneId: null,
      slug: "outsider",
      name: "OUTSIDER_NAME_401",
      fields: { bio: "OUTSIDER_BIO_402", appearance: "OUTSIDER_LOOK_403" },
      lore: "OUTSIDER_LORE_404",
    };
    const hiddenSubject = {
      id: "item-hidden-scene",
      typeId: "type-item",
      layer: "scene" as const,
      campaignId: SAMPLE_CAMPAIGN_ID,
      sceneId: "scene-other",
      slug: "hidden-item",
      name: "HIDDEN_SUBJECT_NAME_405",
      fields: { explanation: "HIDDEN_SUBJECT_BIO_406" },
      lore: "HIDDEN_SUBJECT_LORE_407",
    };
    record.snapshot.entities.push(outsider, hiddenSubject);
    record.snapshot.knowledge.push(
      {
        id: "know-hidden-public-holder",
        campaignId: SAMPLE_CAMPAIGN_ID,
        holderId: outsider.id,
        subjectId: null,
        statement: "CROSS_LAYER_PUBLIC_HOLDER_STATEMENT_408",
        believedTrue: true,
        visibility: "public",
      },
      {
        id: "know-hidden-public-subject",
        campaignId: SAMPLE_CAMPAIGN_ID,
        holderId: "char-lysara",
        subjectId: outsider.id,
        statement: "CROSS_LAYER_SUBJECT_STATEMENT_409",
        believedTrue: true,
        visibility: "public",
      },
      {
        id: "know-hidden-scene-subject",
        campaignId: SAMPLE_CAMPAIGN_ID,
        holderId: "char-lysara",
        subjectId: hiddenSubject.id,
        statement: "OTHER_SCENE_SUBJECT_STATEMENT_410",
        believedTrue: true,
        visibility: "public",
      },
      {
        id: "know-visible-public",
        campaignId: SAMPLE_CAMPAIGN_ID,
        holderId: "char-lysara",
        subjectId: null,
        statement: "VISIBLE_PUBLIC_STATEMENT_411",
        believedTrue: true,
        visibility: "public",
      },
    );

    for (const query of ["", "OUTSIDER_NAME_401", "HIDDEN_SUBJECT_NAME_405", "CROSS_LAYER_SUBJECT_STATEMENT_409"]) {
      const result = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", query);
      for (const leak of [
        "OUTSIDER_NAME_401",
        "OUTSIDER_BIO_402",
        "OUTSIDER_LOOK_403",
        "OUTSIDER_LORE_404",
        outsider.id,
        "HIDDEN_SUBJECT_NAME_405",
        "HIDDEN_SUBJECT_BIO_406",
        "HIDDEN_SUBJECT_LORE_407",
        hiddenSubject.id,
        "CROSS_LAYER_PUBLIC_HOLDER_STATEMENT_408",
        "CROSS_LAYER_SUBJECT_STATEMENT_409",
        "OTHER_SCENE_SUBJECT_STATEMENT_410",
        "know-hidden-public-holder",
        "know-hidden-public-subject",
        "know-hidden-scene-subject",
      ]) {
        expect(result.prompt).not.toContain(leak);
        expect(result.layers.beliefs).not.toContain(leak);
        expect(result.sources).not.toContain(leak);
      }
      expect(result.prompt).toContain("VISIBLE_PUBLIC_STATEMENT_411");
      expect(result.sources).toContain("know-visible-public");
    }
  });

  it("bounds context with relevance, recency and an omission count", () => {
    const record = sample();
    const base = record.snapshot.knowledge.length;
    const extra: KnowledgeRecord[] = Array.from({ length: 30 }, (_, index) => ({
      id: `know-extra-${String(index).padStart(2, "0")}`,
      campaignId: SAMPLE_CAMPAIGN_ID,
      holderId: "char-aurion",
      subjectId: null,
      statement: `Routine note number ${index} about harbor weather.`,
      believedTrue: true,
      visibility: "public",
    }));
    extra[4] = {
      ...extra[4],
      statement: "The dragon prophecy names a silver-haired stranger.",
    };
    extra[29] = {
      ...extra[29],
      statement: "The newest clue is a green lamp at dusk.",
    };
    record.snapshot.knowledge.push(...extra);

    const relevant = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "dragon prophecy");
    expect(relevant.prompt).toContain("The dragon prophecy names a silver-haired stranger.");
    expect(relevant.sources).toContain("know-extra-04");
    expect(relevant.omitted).toBeGreaterThan(0);
    expect(relevant.prompt.length).toBeLessThanOrEqual(16000);
    expect(relevant.prompt.length).toBeLessThan(JSON.stringify(record.snapshot.knowledge).length + 4500);

    const recent = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "");
    expect(recent.prompt).toContain("The newest clue is a green lamp at dusk.");
    expect(recent.prompt).not.toContain("Routine note number 0 about harbor weather.");
    expect(recent.omitted).toBeGreaterThanOrEqual(record.snapshot.knowledge.length - base - 8);
    expect(recent.prompt.length).toBeLessThanOrEqual(16000);
  });

  it("puts compact bloodline facts on present characters and keeps the world rule", () => {
    const record = sample();
    const result = compileScene(record, SAMPLE_CAMPAIGN_ID, "char-aurion", "dragon");
    expect(result.layers.stable).toContain("Race determines biology. Bloodline determines inherited potential.");
    expect(result.layers.player).toContain("Bloodline: Dragonblood.");
    expect(result.layers.player).toContain("high dragon affinity");
    expect(result.layers.player).toContain("Social rank: Heir of House Vael");
    expect(result.layers.npcs).toContain("Bloodline: Dragonblood.");
    expect(result.layers.npcs).toContain("Social rank: Noble of House Vael");
    expect(result.layers.definitions).not.toContain("Definition: Dragonblood");
    expect(result.prompt).not.toContain("bloodline-dragonblood");
    expect(result.sources).toContain("bloodline-dragonblood");
    const playerBloodline = result.layers.player.split("Bloodline:").length - 1;
    expect(playerBloodline).toBe(1);
  });
});
