import { BUILTIN_TYPES, TYPE_CHARACTER, TYPE_CULTURE, TYPE_ITEM, TYPE_PLACE, TYPE_RACE } from "./builtins";
import { MAX_WORLD_FILES, MAX_WORLD_TYPES } from "./limits";
import type { FileType, World, WorldFile } from "./types";
import { STORY_SPEC_VERSION, type StoryPackage } from "@/authoring/types";
import { defaultArtDirection } from "@/image/art-direction";
import { GM_INSTRUCTIONS } from "@/story/gm-tools";

function pad(n: number, width = 4): string {
  return String(n).padStart(width, "0");
}

/** A valid world filled to the type and record caps, with short lore on each file. */
export function worldAtCap(): World {
  const types: FileType[] = structuredClone(BUILTIN_TYPES);
  while (types.length < MAX_WORLD_TYPES) {
    const i = types.length;
    types.push({
      id: `type-custom-${pad(i, 3)}`,
      slug: `custom-${pad(i, 3)}`,
      name: `Custom ${pad(i, 3)}`,
      builtIn: false,
      designation: null,
      fields: [{ key: "explanation", label: "Explanation", kind: "longtext", role: "explanation", required: true }],
    });
  }

  const files: WorldFile[] = [
    {
      id: "race-human",
      slug: "human",
      typeId: TYPE_RACE,
      name: "Human",
      values: { explanation: "Humans live short lives and keep their promises." },
    },
    {
      id: "culture-local",
      slug: "local",
      typeId: TYPE_CULTURE,
      name: "Local Folk",
      values: { explanation: "The local folk keep to their own roads and markets." },
    },
    {
      id: "place-start",
      slug: "starting-place",
      typeId: TYPE_PLACE,
      name: "Starting Place",
      values: { explanation: "The first place in this world.", parent: null },
    },
    {
      id: "char-0000",
      slug: "char-0000",
      typeId: TYPE_CHARACTER,
      name: "Player",
      values: {
        inventory: [],
        bio: "The player character of the cap-sized world.",
        appearance: "A traveler in a plain cloak.",
        race: "race-human",
        culture: "culture-local",
        home: "place-start",
      },
    },
  ];

  while (files.length < MAX_WORLD_FILES) {
    const i = files.length;
    files.push({
      id: `item-${pad(i)}`,
      slug: `item-${pad(i)}`,
      typeId: TYPE_ITEM,
      name: `Item ${pad(i)}`,
      values: { explanation: `A numbered relic, item ${pad(i)}.` },
    });
  }

  return {
    id: "cap-world",
    name: "Cap World",
    summary: "A synthetic world filled to the type and record caps.",
    types,
    files,
  };
}

export function storyAtCap(): StoryPackage {
  const world = worldAtCap();
  return {
    specVersion: STORY_SPEC_VERSION,
    narratorInstructions: GM_INSTRUCTIONS,
    world,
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
      artDirection: defaultArtDirection(),
      start: {
        playerCharacterId: "char-0000",
        locationId: "place-start",
        timeLabel: "Day 1",
        participantIds: ["char-0000"],
        knowledge: [],
      },
    },
  };
}
