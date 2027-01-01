import { describe, expect, it } from "vitest";
import type { StoryMessage } from "@/storage/types";
import { searchArchive } from "./archive-search";

function say(id: string, content: string): StoryMessage {
  return { id, role: "narrator", content, action_mode: null };
}

describe("searchArchive", () => {
  it("returns nothing for an empty query, stopword-only query, or empty archive", () => {
    expect(searchArchive([say("1", "The oath was sworn.")], "")).toEqual([]);
    expect(searchArchive([say("1", "The oath was sworn.")], "the and of")).toEqual([]);
    expect(searchArchive([], "oath")).toEqual([]);
  });

  it("requires a lexical or concept match even when related names are supplied", () => {
    const messages = [say("1", "Mira waited by the fire.")];
    expect(searchArchive(messages, "oath", ["Mira"])).toEqual([]);
  });

  it("matches whole words without phantom substrings", () => {
    const messages = [
      say("1", "The party began at the hearth."),
      say("2", "She painted a careful heart."),
      say("3", "The artist bowed."),
      say("4", "He swore an oath by the fire."),
      say("5", "Three oaths were spoken."),
      say("6", "A loath witness complained."),
    ];

    expect(searchArchive(messages, "art")).toEqual([]);
    expect(searchArchive(messages, "oath").map((hit) => hit.id)).toEqual(["5", "4"]);
  });

  it("finds curated concept matches across word forms", () => {
    const messages = [
      say("1", "She gave her promise to return."),
      say("2", "He paid the debt before dusk."),
      say("3", "They sailed south at dawn."),
      say("4", "A pledge was made in blood."),
      say("5", "The weather was mild."),
    ];

    expect(searchArchive(messages, "oath").map((hit) => hit.id)).toEqual(["4", "1"]);
    expect(searchArchive(messages, "payment").map((hit) => hit.id)).toEqual(["2"]);
    expect(searchArchive(messages, "travel").map((hit) => hit.id)).toEqual(["3"]);
  });

  it("ignores stopwords while keeping the meaningful query terms", () => {
    const messages = [say("1", "An oath was sworn by the sea.")];
    expect(searchArchive(messages, "the oath of the").map((hit) => hit.id)).toEqual(["1"]);
  });

  it("ranks related-name co-mentions above an otherwise equal match", () => {
    const olderWithName = say("1", "Mira witnessed the oath at the gate.");
    const newerAlone = say("2", "He repeated the oath alone.");
    const messages = [olderWithName, newerAlone];

    expect(searchArchive(messages, "oath", ["Mira"]).map((hit) => hit.id)).toEqual(["1", "2"]);
    expect(searchArchive(messages, "oath").map((hit) => hit.id)).toEqual(["2", "1"]);
  });

  it("does not treat a related name as a prefix match", () => {
    const messages = [say("1", "Ann kept the oath."), say("2", "Anna kept the oath.")];

    expect(searchArchive(messages, "oath", ["Ann"]).map((hit) => hit.id)).toEqual(["1", "2"]);
  });

  it("breaks ties by recency and returns at most three snippets", () => {
    const messages = [
      say("1", "The first oath."),
      say("2", "The second oath."),
      say("3", "The third oath."),
      say("4", "The fourth oath."),
    ];

    expect(searchArchive(messages, "oath").map((hit) => hit.id)).toEqual(["4", "3", "2"]);
  });

  it("scores multiple matched terms above a single match", () => {
    const messages = [
      say("1", "An oath about the debt."),
      say("2", "A promise about the debt."),
      say("3", "The debt remains."),
      say("4", "The weather was mild."),
    ];

    expect(searchArchive(messages, "oath debt").map((hit) => hit.id)).toEqual(["1", "2", "3"]);
  });

  it("returns short messages intact and centers long snippets on the match", () => {
    const short = searchArchive([say("1", "  The   oath   was kept.  ")], "oath");
    expect(short).toEqual([{ id: "1", text: "The oath was kept." }]);

    const longContent = `${"word ".repeat(80)}The oath was sworn beneath the oak. ${"word ".repeat(80)}`;
    const long = searchArchive([say("9", longContent)], "oath");
    expect(long).toHaveLength(1);
    expect(long[0].text.length).toBeLessThanOrEqual(300);
    expect(long[0].text).toContain("oath");
    expect(long[0].text).toContain("sworn beneath the oak");
    expect(long[0].text.startsWith("…")).toBe(true);
    expect(long[0].text.endsWith("…")).toBe(true);
  });

  it("is deterministic", () => {
    const messages = [
      say("1", "Mira swore an oath."),
      say("2", "The debt was paid."),
      say("3", "Mira paid the debt."),
    ];

    expect(searchArchive(messages, "oath", ["Mira"])).toEqual(searchArchive(messages, "oath", ["Mira"]));
  });
});
