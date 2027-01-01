import { BUILTIN_TYPES, TYPE_CHARACTER, TYPE_CULTURE, TYPE_FACTION, TYPE_GOD, TYPE_ITEM, TYPE_PLACE, TYPE_RACE } from "./builtins";
import type { FileType, World, WorldFile } from "./types";

export const SAMPLE_WORLD_ID = "sample";

const TYPE_HOUSE = "type-house";

function file(
  id: string,
  slug: string,
  typeId: string,
  name: string,
  values: WorldFile["values"],
): WorldFile {
  return { id, slug, typeId, name, values };
}

const HOUSE_TYPE: FileType = {
  id: TYPE_HOUSE,
  slug: "house",
  name: "House",
  builtIn: false,
  designation: null,
  fields: [
    {
      key: "explanation",
      label: "Explanation",
      kind: "longtext",
      role: "explanation",
      required: true,
    },
    { key: "motto", label: "Motto", kind: "text" },
    {
      key: "seat",
      label: "Seat",
      kind: "reference",
      targetTypeId: TYPE_PLACE,
    },
    {
      key: "culture",
      label: "Culture",
      kind: "reference",
      targetTypeId: TYPE_CULTURE,
    },
  ],
};

export function createSampleWorld(): World {
  return {
    id: SAMPLE_WORLD_ID,
    name: "The Ember Coast",
    summary:
      "A narrow sea of black cliffs, dragon-forges, and river harbors. Old bloodlines keep their gods, and every character carries those shared truths with them.",
    types: [...BUILTIN_TYPES.map(type => {
      const copy = structuredClone(type);
      if (type.id === TYPE_CHARACTER) {
        copy.fields.push({key:"house", label:"House", kind:"reference", targetTypeId:TYPE_HOUSE});
        copy.fields.push({key:"faction", label:"Faction", kind:"reference", targetTypeId:TYPE_FACTION});
      }
      return copy;
    }), structuredClone(HOUSE_TYPE)],
    files: [
      file("race-valyrian", "valyrian", TYPE_RACE, "Valyrian", {
        explanation:
          "Valyrians are a people shaped by dragonfire and old blood. Many have silver-gold hair and violet eyes, and they treat endurance, memory, and lineage as public virtues. A Valyrian body is still a human body; what sets them apart is the history they inherit and the fire they claim as kin.",
      }),
      file("race-stoneborn", "stoneborn", TYPE_RACE, "Stoneborn", {
        explanation:
          "Stoneborn are the highland people of the northern cliffs. They are broad-shouldered, weather-cut, and slow to trust a stranger. Their songs keep the names of cairns, oaths, and winters survived.",
      }),
      file("race-tidefolk", "tidefolk", TYPE_RACE, "Tidefolk", {
        explanation:
          "Tidefolk live on the rivers and harbors of the Ember Coast. Dark-haired and sure-footed on wet decks, they measure a person by whether that person keeps a tide-promise.",
      }),
      file("culture-high-valyrian", "high-valyrian", TYPE_CULTURE, "High Valyrian", {
        explanation:
          "High Valyrian is a Dragonblooded Valyrian culture. Its houses claim descent from the dragonlords of the old freehold: they keep the old tongue, the old gods of flame, and the belief that rule is a birthright written in blood. To be High Valyrian is to carry that pride onto a foreign coast and still speak as if the freehold had never fallen.",
      }),
      file("culture-cliff-clans", "cliff-clans", TYPE_CULTURE, "Cliff Clans", {
        explanation:
          "The Cliff Clans are Stoneborn kin-groups bound by oath, winter stores, and the duty to keep a cairn. A clan chief speaks for the living and the dead of one ridge, never for the whole highland.",
      }),
      file("culture-harbor-compact", "harbor-compact", TYPE_CULTURE, "Harbor Compact", {
        explanation:
          "The Harbor Compact is the Tidefolk law of shared docks. Guilds settle disputes by tide-right, posted witness, and the rule that a harbor which cheats a ship will soon have no ships.",
      }),
      file("god-vhael", "vhael", TYPE_GOD, "Vhael the Unbound Flame", {
        explanation:
          "Vhael is the dragon-god of the High Valyrians, the fire that refuses a hearth. Worshippers offer the first spark of a forge and the last coal of a funeral. Vhael favors courage that spends itself, and despises a flame kept only for show.",
        domain: "Fire, dragons, oaths of blood",
      }),
      file("god-tides", "mother-of-tides", TYPE_GOD, "Mother of Tides", {
        explanation:
          "The Mother of Tides is the harbor goddess of the Tidefolk. She is asked for a safe crossing, a fair bargain, and the return of the drowned. Her priests keep tide-tables as scripture.",
        domain: "Sea, trade, return",
      }),
      file("god-witness", "stone-witness", TYPE_GOD, "The Stone Witness", {
        explanation:
          "The Stone Witness is the silent god of the Cliff Clans. It does not speak. It remembers. An oath sworn on a cairn is an oath the Witness keeps even after the swearer is gone.",
        domain: "Oaths, memory, stone",
      }),
      file("place-coast", "ember-coast", TYPE_PLACE, "The Ember Coast", {
        explanation:
          "The Ember Coast is the whole of this sample world: a black-cliff shore where dragon-forges still glow above river harbors.",
        parent: null,
      }),
      file("place-emberhold", "emberhold", TYPE_PLACE, "Emberhold", {
        explanation:
          "Emberhold is a citadel of fused black stone above the sea. High Valyrian houses keep halls here, and the forges below never fully cool.",
        parent: "place-coast",
      }),
      file("place-harbor", "glass-harbor", TYPE_PLACE, "The Glass Harbor", {
        explanation:
          "The Glass Harbor is the Tidefolk port at the river mouth. Its quays are crowded, its law is the Compact, and its lamps burn green at dusk.",
        parent: "place-coast",
      }),
      file("place-highcairn", "highcairn", TYPE_PLACE, "Highcairn", {
        explanation:
          "Highcairn is a Stoneborn ridge-town of stacked slate and wind. Clan banners hang from the cairn that gives the place its name.",
        parent: "place-coast",
      }),
      file("item-blade", "emberglass-blade", TYPE_ITEM, "Emberglass blade", {
        explanation:
          "A High Valyrian sword whose edge holds a dull red light, as if the forge-fire never left the steel.",
      }),
      file("item-compass", "tide-compass", TYPE_ITEM, "Tide compass", {
        explanation:
          "A Tidefolk instrument that tracks current as well as north. Harbor pilots trust it more than a star.",
      }),
      file("house-vael", "house-vael", TYPE_HOUSE, "House Vael", {
        explanation:
          "House Vael is a High Valyrian dragonblood house seated at Emberhold. Aurion and Lysara both carry its name into the wider coast.",
        motto: "The fire remembers.",
        seat: "place-emberhold",
        culture: "culture-high-valyrian",
      }),
      file("char-aurion", "aurion", TYPE_CHARACTER, "Aurion", {
        bio: "Aurion is a dragonblood heir of House Vael, raised in the halls of Emberhold and sent down the coast to learn whether High Valyrian pride can survive among people who do not kneel to it. He speaks carefully, keeps his temper like a sheathed blade, and treats every promise as a thing the fire will remember.",
        appearance:
          "Tall and spare, with silver-gold hair bound at the nape and violet eyes that catch forge-light. He wears black travel leathers worked with a thin gold thread, and the Emberglass blade at his hip.",
        age: "Twenty-two",
        build: "Tall and spare",
        face: "Fine-boned, composed, a quiet mouth",
        hair: "Silver-gold, bound at the nape",
        eyes: "Violet",
        skin: "Pale with forge-warm undertone",
        clothing: "Black travel leathers worked with thin gold thread, Emberglass blade at the hip",
        marks: "A small burn-scar on the left wrist",
        race: "race-valyrian",
        culture: "culture-high-valyrian",
        gods: ["god-vhael"],
        house: "house-vael",
        faction: "faction-vael",
        home: "place-emberhold",
      }),
      file("char-lysara", "lysara", TYPE_CHARACTER, "Lysara Vael", {
        bio: "Lysara is Aurion's cousin and the sharper politician of House Vael. She keeps the family's alliances, reads every slight, and believes the coast can be ruled by marriage and memory as surely as by dragons.",
        appearance:
          "She is poised and pale, silver hair coiled with gold pins, dressed in deep red that looks almost black until she turns toward a lamp.",
        age: "Twenty-four",
        build: "Slender and poised",
        face: "Pale, watchful, a precise smile",
        hair: "Silver, coiled with gold pins",
        eyes: "Violet",
        skin: "Pale",
        clothing: "Deep red that looks almost black until lamplight",
        marks: "Gold signet of House Vael",
        race: "race-valyrian",
        culture: "culture-high-valyrian",
        gods: ["god-vhael"],
        house: "house-vael",
        faction: "faction-vael",
        home: "place-emberhold",
      }),
      file("char-maera", "maera", TYPE_CHARACTER, "Maera of the Docks", {
        bio: "Maera pilots river barges into the Glass Harbor and settles Compact disputes when the guild masters are slow. She has little patience for high blood and a long memory for anyone who pays a fair tide-price.",
        appearance:
          "Compact and sun-dark, hair cropped short, a green harbor coat patched at the elbows, and a tide compass on a cord at her throat.",
        age: "Thirty-one",
        build: "Compact and sure-footed",
        face: "Sun-dark, frank, weather at the eyes",
        hair: "Dark, cropped short",
        eyes: "Brown",
        skin: "Sun-dark",
        clothing: "Green harbor coat patched at the elbows, tide compass on a cord",
        marks: "Salt-cracked knuckles",
        race: "race-tidefolk",
        culture: "culture-harbor-compact",
        gods: ["god-tides"],
        faction: "faction-compact",
        home: "place-harbor",
      }),
      file("char-bren", "bren", TYPE_CHARACTER, "Bren of Highcairn", {
        bio: "Bren keeps the Highcairn cairn and speaks for his clan when lowlanders come asking for stone, guides, or oaths. He measures a visitor by whether they will stand in the wind without complaining.",
        appearance:
          "Broad and weathered, dark beard braided with slate beads, a wool cloak pinned with a cairn-stone clasp.",
        age: "Forty",
        build: "Broad-shouldered and weathered",
        face: "Wind-cut, steady, dark beard",
        hair: "Dark, beard braided with slate beads",
        eyes: "Gray",
        skin: "Weathered",
        clothing: "Wool cloak pinned with a cairn-stone clasp",
        marks: "Old rope scars on both hands",
        race: "race-stoneborn",
        culture: "culture-cliff-clans",
        gods: ["god-witness"],
        home: "place-highcairn",
      }),
      file("faction-vael", "house-vael-power", TYPE_FACTION, "House Vael", {
        explanation:
          "House Vael is the High Valyrian power seated at Emberhold. Its forges, marriages, and remembered slights shape who may tax the river road.",
        goals:
          "Keep Emberhold's forges lit, collect the harbor levy, and remind the Glass Harbor that dragonblood still rules the coast.",
        holdings: ["place-emberhold"],
        members: ["char-aurion", "char-lysara"],
        rivals: ["faction-compact"],
        allies: [],
        resource: "marks",
        stock: 40,
        pressure_kind: "debt",
        pressure_level: 2,
        pressure_threshold: 5,
        pressure_note:
          "The unpaid harbor levy is a private Vael debt. House members treat it as a secret until the Compact forces it into the open.",
      }),
      file("faction-compact", "harbor-compact-power", TYPE_FACTION, "Harbor Compact", {
        explanation:
          "The Harbor Compact is the Tidefolk authority of the Glass Harbor. Guild masters, pilots, and posted witnesses keep the river mouth open.",
        goals:
          "Keep the river harvest moving, refuse a levy the Compact never voted, and make Emberhold pay a fair tide-price.",
        holdings: ["place-harbor"],
        members: ["char-maera"],
        rivals: ["faction-vael"],
        allies: [],
        resource: "marks",
        stock: 18,
        pressure_kind: "failed_harvest",
        pressure_level: 1,
        pressure_threshold: 3,
        pressure_note:
          "A failed river harvest has emptied the Compact stores. Dock talk will start as soon as the shortage can no longer be hidden.",
      }),
    ],
  };
}