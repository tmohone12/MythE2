import { createSampleWorld } from "@/world/seed";
import { BUILTIN_TYPES, TYPE_CHARACTER, TYPE_CULTURE, TYPE_GOD, TYPE_PLACE, TYPE_RACE } from "@/world/builtins";
import { GM_INSTRUCTIONS } from "@/story/gm-tools";
import { engineFromWorld } from "@/engine/migrate";
import type { World } from "@/world/types";
import { EXAMPLE_STORY } from "./example";
import { STORY_SPEC_VERSION, type StoryPackage } from "./types";
import { defaultManifest } from "./manifest";

export type StoryTemplateName = "blank" | "ember" | "example";

export function storyTemplate(name: StoryTemplateName): StoryPackage {
  if (name === "example") return structuredClone(EXAMPLE_STORY);
  if (name === "ember") {
    const world = createSampleWorld();
    const snapshot = engineFromWorld(world);
    const manifest = defaultManifest(world);
    manifest.start.playerCharacterId = "char-aurion";
    manifest.start.locationId = "place-emberhold";
    manifest.start.timeLabel = "Day 1, evening";
    manifest.start.participantIds = snapshot.scenes[0]?.participantIds ?? ["char-aurion"];
    manifest.start.knowledge = snapshot.knowledge.map((record) => ({
      id: record.id,
      holderId: record.holderId,
      subjectId: record.subjectId,
      statement: record.statement,
      believedTrue: record.believedTrue,
      visibility: record.visibility,
    }));
    return {
      specVersion: STORY_SPEC_VERSION,
      world,
      narratorInstructions: GM_INSTRUCTIONS,
      story: {
        ...manifest,
        premise: world.summary,
        tone: "Proud, formal, and coastal.",
        genre: "Dragonblood fantasy",
        pov: "second person, from the player character's viewpoint",
        tense: "present",
        contentStyle: "Close, grounded, and restrained. Violence stays consequential, never gleeful.",
        artDirection: { preset: "painted-classic", custom: "", avoid: "text, letters, watermark, logo, extra fingers, deformed hands, modern clothing, photograph, blurry, low quality, cropped head" },
      },
    };
  }
  return blankTemplate();
}

function blankTemplate(): StoryPackage {
  const world: World = {
    id: "new-world",
    name: "New World",
    summary: "A new world waiting for places, peoples, and a first scene.",
    types: structuredClone(BUILTIN_TYPES),
    files: [
      {
        id: "race-human",
        slug: "human",
        typeId: TYPE_RACE,
        name: "Human",
        values: { explanation: "Humans are the common people of this world. Their lives are short, and their promises matter." },
      },
      {
        id: "culture-local",
        slug: "local",
        typeId: TYPE_CULTURE,
        name: "Local Folk",
        values: { explanation: "The local folk keep to their own roads, markets, and household gods." },
      },
      {
        id: "god-road",
        slug: "keeper-of-roads",
        typeId: TYPE_GOD,
        name: "Keeper of Roads",
        values: {
          explanation: "Travelers ask the Keeper of Roads for a safe return and a fair meeting.",
          domain: "Travel, meetings",
        },
      },
      {
        id: "place-start",
        slug: "starting-place",
        typeId: TYPE_PLACE,
        name: "Starting Place",
        values: { explanation: "The first place in this world. Replace this description with the real opening location.", parent: null },
      },
      {
        id: "char-player",
        slug: "player",
        typeId: TYPE_CHARACTER,
        name: "Player",
        values: {
          inventory: [],
          bio: "The player character. Replace this biography before play.",
          appearance: "Describe how the player character looks.",
          race: "race-human",
          culture: "culture-local",
          gods: ["god-road"],
          home: "place-start",
        },
      },
    ],
  };
  return {
    specVersion: STORY_SPEC_VERSION,
    world,
    narratorInstructions: GM_INSTRUCTIONS,
    story: {
      specVersion: STORY_SPEC_VERSION,
      premise: world.summary,
      tone: "",
      genre: "",
      pov: "second person, from the player character's viewpoint",
      tense: "present",
      contentStyle: "Close, grounded, and restrained.",
      rules: { principles: [], situational: [] },
      factionIds: [],
      artDirection: { preset: "painted-classic", custom: "", avoid: "text, letters, watermark, logo, extra fingers, deformed hands, modern clothing, photograph, blurry, low quality, cropped head" },
      start: {
        playerCharacterId: "char-player",
        locationId: "place-start",
        timeLabel: "Day 1",
        participantIds: ["char-player"],
        knowledge: [],
      },
    },
  };
}

export function isTemplateName(value: string): value is StoryTemplateName {
  return value === "blank" || value === "ember" || value === "example";
}
