import { describe, expect, it } from "vitest";
import { splitStoryText, storyParagraphs } from "./dialogue";

describe("dialogue rendering", () => {
  it("marks straight-quoted speech as dialogue and the rest as narration", () => {
    const { segments } = splitStoryText('The hall is quiet. "Stay close," Lysara says.');
    expect(segments).toEqual([
      { kind: "narration", text: "The hall is quiet. " },
      { kind: "dialogue", text: '"Stay close,"' },
      { kind: "narration", text: " Lysara says." },
    ]);
  });

  it("marks curly quotes as dialogue", () => {
    const { segments } = splitStoryText("Aurion waits. “The fire remembers.”");
    expect(segments[1]).toEqual({ kind: "dialogue", text: "“The fire remembers.”" });
  });

  it("keeps speech gold when it spans paragraphs", () => {
    const text = 'Lysara lowers her voice.\n\n"The coast will not kneel.\n\nNot for a memory of the freehold."\n\nThe forge answers with heat.';
    const paragraphs = storyParagraphs(text);
    expect(paragraphs.map((part) => part.kind)).toEqual(["narration", "dialogue", "narration"]);
    expect(paragraphs[1]?.text).toContain("The coast will not kneel.");
    expect(paragraphs[1]?.text).toContain("Not for a memory of the freehold.");
  });

  it("treats an unclosed quote as dialogue while text is still streaming", () => {
    const { segments } = splitStoryText('A lamp gutters. "The harbor is');
    expect(segments.at(-1)).toEqual({ kind: "dialogue", text: '"The harbor is' });
  });

  it("keeps a quote and its attribution in the same paragraph", () => {
    const paragraphs = storyParagraphs('"The troublesome word now is *few*," she says, and laughs.');
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]?.text).toBe('"The troublesome word now is *few*," she says, and laughs.');
    expect(paragraphs[0]?.segments.map((segment) => segment.kind)).toEqual(["dialogue", "narration"]);
  });

  it("rejoins a quote and a following attribution paragraph and trims the leading space", () => {
    const paragraphs = storyParagraphs('"The troublesome word now is *few*,"\n\n she says, and laughs.');
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]?.text).toBe('"The troublesome word now is *few*," she says, and laughs.');
    expect(paragraphs[0]?.text.startsWith(" ")).toBe(false);
  });
});

