import { BUILTIN_TYPES, TYPE_CHARACTER, TYPE_CULTURE, TYPE_GOD, TYPE_ITEM, TYPE_PLACE, TYPE_RACE } from "@/world/builtins";
import { GM_INSTRUCTIONS } from "@/story/gm-tools";
import { STORY_SPEC_VERSION, type StoryPackage } from "./types";

/** Complete valid package used by the spec, tests, and CLI examples. */
export const EXAMPLE_STORY: StoryPackage = {
  specVersion: STORY_SPEC_VERSION,
  narratorInstructions: `${GM_INSTRUCTIONS}\nKeep the tone close and quiet. Never reveal a holder's private knowledge to another character.`,
  world: {
    id: "lantern-archive",
    name: "The Lantern Archive",
    summary:
      "A river archive where tide-clerks keep oaths in glass lamps. The harbor law is public. The broken lamp in the vault is not.",
    types: structuredClone(BUILTIN_TYPES),
    files: [
      {
        id: "race-tidefolk",
        slug: "tidefolk",
        typeId: TYPE_RACE,
        name: "Tidefolk",
        values: {
          explanation:
            "Tidefolk live on the rivers and harbors. They measure a person by whether that person keeps a tide-promise.",
        },
      },
      {
        id: "culture-harbor-compact",
        slug: "harbor-compact",
        typeId: TYPE_CULTURE,
        name: "Harbor Compact",
        values: {
          explanation:
            "The Harbor Compact is the Tidefolk law of shared docks. Guilds settle disputes by tide-right and posted witness.",
        },
      },
      {
        id: "god-tides",
        slug: "mother-of-tides",
        typeId: TYPE_GOD,
        name: "Mother of Tides",
        values: {
          explanation:
            "The Mother of Tides is asked for a safe crossing, a fair bargain, and the return of the drowned.",
          domain: "Sea, trade, return",
        },
      },
      {
        id: "place-harbor",
        slug: "glass-harbor",
        typeId: TYPE_PLACE,
        name: "The Glass Harbor",
        values: {
          explanation: "The Tidefolk port at the river mouth. Green lamps burn at dusk.",
          parent: null,
          kind: "city",
        },
      },
      {
        id: "place-archive",
        slug: "lantern-archive",
        typeId: TYPE_PLACE,
        name: "The Lantern Archive",
        values: {
          explanation: "A quiet hall of glass lamps above the harbor office. Each lamp holds a sworn oath.",
          parent: "place-harbor",
          kind: "building",
        },
      },
      {
        id: "item-lamp",
        slug: "broken-lamp",
        typeId: TYPE_ITEM,
        name: "Broken oath-lamp",
        values: {
          explanation: "A cracked harbor lamp whose flame went out during a Compact hearing.",
        },
      },
      {
        id: "char-maera",
        slug: "maera",
        typeId: TYPE_CHARACTER,
        name: "Maera of the Docks",
        values: {
          inventory: [],
          bio: "Maera pilots river barges and settles Compact disputes when the guild masters are slow.",
          appearance: "Compact and sun-dark, hair cropped short, a green harbor coat, a tide compass at her throat.",
          race: "race-tidefolk",
          culture: "culture-harbor-compact",
          gods: ["god-tides"],
          home: "place-harbor",
          persona: "Frank and practical, with little patience for delay.",
          voice: "Plain harbor speech. Sample: \"Say it where a witness can hear.\"",
          motives: "Witness the Compact oath and keep the harbor honest.",
          fears: "A hearing with no posted witness.",
          values: "A kept tide-promise.",
          secrets: "",
          mood: "Watchful",
          currentGoal: "See the oath sworn in the archive.",
          disposition: "Toward Ioren: polite, not yet trusting.",
          knowledgeBounds: "Knows Compact witness law. Does not know why the lamp went out.",
        },
      },
      {
        id: "char-ioren",
        slug: "ioren",
        typeId: TYPE_CHARACTER,
        name: "Ioren the Clerk",
        values: {
          inventory: ["item-lamp"],
          bio: "Ioren keeps the Lantern Archive. He speaks softly, remembers every posted witness, and has not reported the broken lamp.",
          appearance: "Thin and ink-stained, gray harbor robes, a brass key on a cord.",
          race: "race-tidefolk",
          culture: "culture-harbor-compact",
          gods: ["god-tides"],
          home: "place-archive",
          persona: "Soft-spoken, exact, and burdened by what he has not reported.",
          voice: "Quiet and careful. Sample: \"The lamps keep what we swear.\"",
          motives: "Keep the archive in order and hide the broken lamp until he can explain it.",
          fears: "Being named a false witness.",
          values: "Posted witness and a true record.",
          secrets: "The broken oath-lamp went out because he hid a false witness.",
          mood: "Anxious",
          currentGoal: "Keep Maera from looking too closely at the vault.",
          disposition: "Toward Maera: courteous and evasive.",
          knowledgeBounds: "Knows the lamp failed because of his false witness. Does not know whether Maera already suspects him.",
        },
      },
    ],
  },
  story: {
    specVersion: STORY_SPEC_VERSION,
    premise: "Maera comes to the Lantern Archive to witness a Compact oath and finds the clerk hiding a broken lamp.",
    tone: "Quiet, watchful, and morally close.",
    genre: "Harbor fantasy",
    pov: "second person, from the player character's viewpoint",
    tense: "present",
    contentStyle: "Close, grounded, and restrained.",
    rules: {
      principles: [
        { id: "rule-promise", text: "A posted Compact promise is binding even when it is inconvenient." },
      ],
      situational: [
        {
          id: "rule-archive",
          when: "a scene takes place in the Lantern Archive",
          instruction: "Keep voices low. Oaths are objects here, not metaphors.",
        },
      ],
    },
    factionIds: [],
    artDirection: {
      preset: "painted-classic",
      custom: "Harbor lamplight and glass reflections.",
      avoid: "text, letters, watermark, logo, extra fingers, deformed hands, modern clothing, photograph, blurry, low quality, cropped head",
    },
    start: {
      playerCharacterId: "char-maera",
      locationId: "place-archive",
      timeLabel: "Day 1, evening",
      participantIds: ["char-maera", "char-ioren"],
      knowledge: [
        {
          id: "know-ioren-lamp",
          holderId: "char-ioren",
          subjectId: "item-lamp",
          statement: "The broken oath-lamp went out because Ioren hid a false witness.",
          believedTrue: true,
          visibility: "holder",
        },
        {
          id: "know-maera-compact",
          holderId: "char-maera",
          subjectId: "culture-harbor-compact",
          statement: "The Harbor Compact requires a posted witness for every oath.",
          believedTrue: true,
          visibility: "public",
        },
      ],
    },
  },
};

export const INVALID_STORY_MISSING_REFERENCE = {
  ...structuredClone(EXAMPLE_STORY),
  world: {
    ...structuredClone(EXAMPLE_STORY.world),
    files: EXAMPLE_STORY.world.files.map((file) =>
      file.id === "char-maera"
        ? { ...file, values: { ...file.values, culture: "culture-missing" } }
        : structuredClone(file),
    ),
  },
};
