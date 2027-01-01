export type StorySegmentKind = "narration" | "dialogue";

export interface StorySegment {
  kind: StorySegmentKind;
  text: string;
}

const OPENERS: Record<string, string> = {
  '"': '"',
  "\u201C": "\u201D",
  "\u00AB": "\u00BB",
};

const CLOSERS = new Set(['"', "\u201D", "\u00BB"]);

function isOpener(char: string): boolean {
  return char in OPENERS;
}

function closes(opener: string, char: string): boolean {
  const expected = OPENERS[opener];
  if (char === expected) return true;
  // Straight quotes often stand in for curly ones while a reply is still arriving.
  if (CLOSERS.has(char) && (opener === '"' || opener === "\u201C")) return true;
  return false;
}

export function splitStoryText(text: string): StorySegment[] {
  const segments: StorySegment[] = [];
  let kind: StorySegmentKind = "narration";
  let buffer = "";
  let opener: string | null = null;

  const push = () => {
    if (!buffer) return;
    const last = segments[segments.length - 1];
    if (last && last.kind === kind) last.text += buffer;
    else segments.push({ kind, text: buffer });
    buffer = "";
  };

  for (const char of text) {
    if (kind === "narration" && isOpener(char)) {
      push();
      kind = "dialogue";
      opener = char;
      buffer = char;
      continue;
    }
    if (kind === "dialogue" && opener && closes(opener, char)) {
      buffer += char;
      push();
      kind = "narration";
      opener = null;
      continue;
    }
    buffer += char;
  }
  push();
  return segments;
}

export interface StoryParagraph {
  kind: StorySegmentKind;
  text: string;
}

export function storyParagraphs(text: string): StoryParagraph[] {
  const paragraphs: StoryParagraph[] = [];
  for (const segment of splitStoryText(text)) {
    const parts = segment.text.split(/\n{2,}/);
    for (const part of parts) {
      const trimmed = part.replace(/^\n+|\n+$/g, "");
      if (!trimmed) continue;
      const last = paragraphs[paragraphs.length - 1];
      if (last && last.kind === segment.kind && segment.kind === "dialogue") {
        last.text += `\n\n${trimmed}`;
      } else {
        paragraphs.push({ kind: segment.kind, text: trimmed });
      }
    }
  }
  return paragraphs;
}
