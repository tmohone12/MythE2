import { BUILTIN_TYPES, TYPE_BLOODLINE, TYPE_CHARACTER, TYPE_CULTURE, TYPE_FACTION, TYPE_GOD, TYPE_ITEM, TYPE_PLACE, TYPE_RACE } from "./builtins";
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
    { key: "summary", label: "Summary", kind: "longtext" },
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
          "Valyrians are a human people. Many have silver-gold hair, violet eyes, and a pale complexion. A Valyrian body is still a human body. Dragon affinity is not a racial trait.",
        summary: "Valyrians are a human people, many with silver-gold hair and violet eyes.",
      }),
      file("race-stoneborn", "stoneborn", TYPE_RACE, "Stoneborn", {
        explanation:
          "Stoneborn are the highland people of the northern cliffs. They are broad-shouldered, weather-cut, and slow to trust a stranger. Their songs keep the names of cairns, oaths, and winters survived.",
        summary: "Stoneborn are highland cliff people, slow to trust, who keep cairns, oaths, and winters in song.",
      }),
      file("race-tidefolk", "tidefolk", TYPE_RACE, "Tidefolk", {
        explanation:
          "Tidefolk live on the rivers and harbors of the Ember Coast. Dark-haired and sure-footed on wet decks, they measure a person by whether that person keeps a tide-promise.",
        summary: "Tidefolk live on the rivers and harbors and judge a person by whether they keep a tide-promise.",
      }),
      file("bloodline-dragonblood", "dragonblood", TYPE_BLOODLINE, "Dragonblood", {
        explanation:
          "Dragonblood is an inherited Valyrian lineage. Bearers carry a high dragon affinity: some can sense dragons, endure forge-heat, or bond with a dragon if one accepts them. The gift is potential, not skill. A Dragonblood child does not inherit High Valyrian custom, dragonlore, or the old tongue unless someone teaches them.",
        summary: "Dragonblood is an inherited Valyrian lineage with high dragon affinity.",
        inheritedTraits: "High dragon affinity, unusual tolerance for forge-heat, and a pull toward dragonkind.",
        affinities: "High dragon affinity. Some bearers can bond with dragons.",
        physicalMarkers: "Silver-gold hair and violet eyes are common among bearers, though not every Dragonblood shows them.",
        inheritance: "Passes through blood. A child of one Dragonblood parent may inherit it. The gift often dilutes when the line marries outside itself for several generations.",
        vulnerabilities: "Dragonblood does not grant immunity to fire, steel, or poison. A bearer who never trains the gift remains as vulnerable as anyone else.",
        knownLines: "House Vael and other High Valyrian houses of Emberhold.",
      }),
      file("culture-high-valyrian", "high-valyrian", TYPE_CULTURE, "High Valyrian", {
        explanation:
          "High Valyrian is a Dragonblooded Valyrian culture. Its houses claim descent from the dragonlords of the old freehold: they keep the old tongue, the old gods of flame, and the belief that rule is a birthright written in blood. To be High Valyrian is to carry that pride onto a foreign coast and still speak as if the freehold had never fallen.",
        summary: "High Valyrian houses claim dragonlord descent and treat rule as a birthright written in blood.",
      }),
      file("culture-cliff-clans", "cliff-clans", TYPE_CULTURE, "Cliff Clans", {
        explanation:
          "The Cliff Clans are Stoneborn kin-groups bound by oath, winter stores, and the duty to keep a cairn. A clan chief speaks for the living and the dead of one ridge, never for the whole highland.",
        summary: "Cliff Clans are Stoneborn kin-groups bound by oath, winter stores, and the duty to keep a cairn.",
      }),
      file("culture-harbor-compact", "harbor-compact", TYPE_CULTURE, "Harbor Compact", {
        explanation:
          "The Harbor Compact is the Tidefolk law of shared docks. Guilds settle disputes by tide-right, posted witness, and the rule that a harbor which cheats a ship will soon have no ships.",
        summary: "The Harbor Compact is Tidefolk dock law, settled by tide-right and posted witness.",
      }),
      file("god-vhael", "vhael", TYPE_GOD, "Vhael the Unbound Flame", {
        explanation:
          "Vhael is the dragon-god of the High Valyrians, the fire that refuses a hearth. Worshippers offer the first spark of a forge and the last coal of a funeral. Vhael favors courage that spends itself, and despises a flame kept only for show.",
        domain: "Fire, dragons, oaths of blood",
        summary: "Vhael is the High Valyrian dragon-god of unbound flame, courage, and blood oaths.",
      }),
      file("god-tides", "mother-of-tides", TYPE_GOD, "Mother of Tides", {
        explanation:
          "The Mother of Tides is the harbor goddess of the Tidefolk. She is asked for a safe crossing, a fair bargain, and the return of the drowned. Her priests keep tide-tables as scripture.",
        domain: "Sea, trade, return",
        summary: "The Mother of Tides is asked for a safe crossing, a fair bargain, and the return of the drowned.",
      }),
      file("god-witness", "stone-witness", TYPE_GOD, "The Stone Witness", {
        explanation:
          "The Stone Witness is the silent god of the Cliff Clans. It does not speak. It remembers. An oath sworn on a cairn is an oath the Witness keeps even after the swearer is gone.",
        domain: "Oaths, memory, stone",
        summary: "The Stone Witness is the silent clan god that remembers every oath sworn on a cairn.",
      }),
      file("place-coast", "ember-coast", TYPE_PLACE, "The Ember Coast", {
        explanation:
          "The Ember Coast is the whole of this sample world: a black-cliff shore where dragon-forges still glow above river harbors.",
        summary: "The Ember Coast is a black-cliff shore of dragon-forges and river harbors.",
        parent: null,
        kind: "region",
      }),
      file("place-emberhold", "emberhold", TYPE_PLACE, "Emberhold", {
        explanation:
          "Emberhold is a citadel of fused black stone above the sea. High Valyrian houses keep halls here, and the forges below never fully cool.",
        summary: "Emberhold is a black-stone citadel where High Valyrian houses keep halls above never-cooling forges.",
        parent: "place-coast",
        kind: "city",
      }),
      file("place-emberhold-hall", "high-hall", TYPE_PLACE, "The High Hall", {
        explanation:
          "The High Hall is the long gallery inside Emberhold where House Vael receives guests. Forge-light catches the gold pins and the black stone.",
        summary: "The High Hall is House Vael's receiving gallery inside Emberhold.",
        parent: "place-emberhold",
        kind: "room",
      }),
      file("place-harbor", "glass-harbor", TYPE_PLACE, "The Glass Harbor", {
        explanation:
          "The Glass Harbor is the Tidefolk port at the river mouth. Its quays are crowded, its law is the Compact, and its lamps burn green at dusk.",
        summary: "The Glass Harbor is the crowded Tidefolk port whose Compact law is lit by green dusk lamps.",
        parent: "place-coast",
        kind: "city",
      }),
      file("place-harbor-quay", "tide-quay", TYPE_PLACE, "The Tide Quay", {
        explanation:
          "The Tide Quay is the working waterfront of the Glass Harbor. Barges knock against wet stone, and Compact witnesses stand where the tide-lamps begin.",
        summary: "The Tide Quay is the working waterfront of the Glass Harbor.",
        parent: "place-harbor",
        kind: "district",
      }),
      file("place-highcairn", "highcairn", TYPE_PLACE, "Highcairn", {
        explanation:
          "Highcairn is a Stoneborn ridge-town of stacked slate and wind. Clan banners hang from the cairn that gives the place its name.",
        summary: "Highcairn is a windy Stoneborn ridge-town named for the cairn that holds its clan banners.",
        parent: "place-coast",
        kind: "city",
      }),
      file("item-blade", "emberglass-blade", TYPE_ITEM, "Emberglass blade", {
        explanation:
          "A High Valyrian sword whose edge holds a dull red light, as if the forge-fire never left the steel.",
        summary: "The Emberglass blade is a High Valyrian sword whose edge still holds forge-light.",
      }),
      file("item-compass", "tide-compass", TYPE_ITEM, "Tide compass", {
        explanation:
          "A Tidefolk instrument that tracks current as well as north. Harbor pilots trust it more than a star.",
        summary: "A tide compass tracks current as well as north and is trusted by harbor pilots.",
      }),
      file("house-vael", "house-vael", TYPE_HOUSE, "House Vael", {
        explanation:
          "House Vael is a High Valyrian dragonblood house seated at Emberhold. Aurion and Lysara both carry its name into the wider coast.",
        motto: "The fire remembers.",
        seat: "place-emberhold",
        culture: "culture-high-valyrian",
        summary: "House Vael is a High Valyrian dragonblood house seated at Emberhold.",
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
        bloodlines: ["bloodline-dragonblood"],
        socialRank: "Heir of House Vael",
        gods: ["god-vhael"],
        house: "house-vael",
        faction: "faction-vael",
        home: "place-emberhold",
        inventory: ["item-blade"],
        skills: "Athletics trained, Persuasion trained, Lore trained, Insight novice",
        persona: "Proud, careful, and slow to anger. He treats courtesy as armor and watches more than he boasts.",
        voice: "Formal and measured. He avoids slang and keeps a High Valyrian cadence. Sample: \"A promise is not a courtesy. It is a debt the fire keeps.\"",
        motives: "Prove that High Valyrian pride can survive among people who do not kneel, and keep House Vael's name intact.",
        fears: "Being dismissed as a relic, breaking a remembered promise, or losing the Emberglass blade.",
        values: "Lineage, kept oaths, and controlled force. He will not spill blood over a slight that words can settle.",
        secrets: "He is less sure of House Vael's future than he lets anyone see.",
        mood: "Guarded",
        currentGoal: "Learn who in Emberhold can be trusted without kneeling.",
        disposition: "Toward Lysara Vael: kin, wary of her politics, still loyal to the house.",
        knowledgeBounds: "Knows Emberhold, House Vael custom, and that he was raised here.",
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
        bloodlines: ["bloodline-dragonblood"],
        socialRank: "Noble of House Vael",
        gods: ["god-vhael"],
        house: "house-vael",
        faction: "faction-vael",
        home: "place-emberhold",
        persona: "Sharp, political, and quick to read a slight. Warmth is chosen, never automatic.",
        voice: "Precise, courtly, and a little dry. Sample: \"Memory is cheaper than dragons, cousin, and it lasts longer.\"",
        motives: "Keep House Vael solvent and feared, and rule the coast by marriage, memory, and alliance.",
        fears: "Public shame for the house, a debt she cannot talk her way out of, and being outplayed in her own hall.",
        values: "House survival, useful alliances, and the appearance of control. She will not confess a private bargain in public.",
        secrets: "She promised the Emberglass blade to the Harbor Compact and has not told Aurion.",
        mood: "Watchful",
        currentGoal: "Take Aurion's measure and keep the Emberglass matter quiet.",
        disposition: "Toward Aurion: cousin, useful, not yet trusted with house business.",
        knowledgeBounds: "Knows house alliances and the Compact promise.",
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
        socialRank: "Harbor pilot",
        gods: ["god-tides"],
        faction: "faction-compact",
        home: "place-harbor",
        persona: "Frank, practical, and impatient with high blood. She keeps a long memory for fair dealing.",
        voice: "Plain harbor speech, short sentences, dry humor. Sample: \"Pay the tide-price and we can talk. Cheat it and the river remembers.\"",
        motives: "Keep the barges moving, settle Compact disputes cleanly, and be paid a fair tide-price.",
        fears: "A cheated crew, a Compact hearing with no witness, and nobles who treat dock law as decoration.",
        values: "Fair pay, posted witness, and a kept tide-promise. She will not swear a Compact oath she cannot keep.",
        secrets: "She believes House Vael's motto is \"The tide pays,\" which is false.",
        mood: "Brisk",
        currentGoal: "Get a fair hearing and a fair price before the evening tide.",
        disposition: "Toward high blood: skeptical. Toward anyone who pays fairly: reliable.",
        knowledgeBounds: "Knows harbor law and barge work. Does not know House Vael's motto.",
        offscreenGoal: "work:proj-compact-harvest",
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
        socialRank: "Cairn-keeper",
        gods: ["god-witness"],
        home: "place-highcairn",
        persona: "Steady, spare with words, and slow to welcome a stranger. He measures people by how they stand in the wind.",
        voice: "Low, few words, clan cadence. Sample: \"Stand in the wind. Then we will speak of stone.\"",
        motives: "Keep the Highcairn cairn, speak for his clan, and trade stone or guidance only with people who keep oaths.",
        fears: "A broken cairn-oath, a winter without stores, and lowlanders who treat clan dead as scenery.",
        values: "Oath, memory, and hospitality that is earned. He will not swear on the Witness for a stranger's convenience.",
        secrets: "He has turned away a lowland buyer who would not swear on the cairn, and he has not told the buyer why.",
        mood: "Reserved",
        currentGoal: "See whether a visitor will stand in the wind without complaining.",
        disposition: "Toward strangers: cautious. Toward oath-keepers: open.",
        knowledgeBounds: "Knows clan oaths, Highcairn paths, and cairn custom. Does not know Emberhold house bargains.",
        offscreenGoal: "move:place-highcairn",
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
        strength: 40,
        attitudePlayer: -10,
        projects: JSON.stringify([{ id: "proj-vael-levy", title: "Collect the harbor levy", goal: "Make the Glass Harbor pay the levy.", progress: 10, placeId: "place-harbor", visible: false }]),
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
        strength: 18,
        attitudePlayer: 5,
        projects: JSON.stringify([{ id: "proj-compact-harvest", title: "Save the river harvest", goal: "Keep the river harvest moving and the stores from emptying.", progress: 20, placeId: "place-harbor", visible: true }]),
      }),
    ],
  };
}