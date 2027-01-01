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

interface SplitState {
  kind: StorySegmentKind;
  opener: string | null;
}

export function splitStoryText(text: string, start?: SplitState): { segments: StorySegment[]; state: SplitState } {
  const segments: StorySegment[] = [];
  let kind: StorySegmentKind = start?.kind ?? "narration";
  let buffer = "";
  let opener: string | null = start?.opener ?? null;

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
  return { segments, state: { kind, opener } };
}

export interface StoryParagraph {
  kind: StorySegmentKind;
  text: string;
  segments: StorySegment[];
}

function paragraphKind(segments: StorySegment[]): StorySegmentKind {
  return segments.length > 0 && segments.every((segment) => segment.kind === "dialogue")
    ? "dialogue"
    : "narration";
}

function endsWithClosingQuote(text: string): boolean {
  return /["\u201D\u00BB]\s*$/.test(text);
}

function looksLikeAttribution(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/^[,;:]/.test(trimmed)) return true;
  if (/^[a-z]/.test(trimmed)) return true;
  return /^(she|he|they|i|you|we)\b/i.test(trimmed) &&
    /\b(says?|said|asks?|asked|laughs?|laughed|whispers?|whispered|murmurs?|murmured|replies|replied|answers?|answered|adds|added)\b/i.test(trimmed);
}

function trimParagraph(text: string): string {
  return text.replace(/^\s+|\s+$/g, "");
}

function joinSegments(left: StorySegment[], right: StorySegment[], glue: string): StorySegment[] {
  const segments = left.map((segment) => ({ ...segment }));
  if (glue) {
    const last = segments[segments.length - 1];
    if (last && last.kind === "narration") last.text += glue;
    else segments.push({ kind: "narration", text: glue });
  }
  for (const segment of right) {
    const last = segments[segments.length - 1];
    if (last && last.kind === segment.kind) last.text += segment.text;
    else segments.push({ ...segment });
  }
  return segments;
}

export function storyParagraphs(text: string): StoryParagraph[] {
  const paragraphs: StoryParagraph[] = [];
  const blocks = text.split(/\n{2,}/);
  let state: SplitState = { kind: "narration", opener: null };

  for (const block of blocks) {
    const trimmed = trimParagraph(block.replace(/^\n+|\n+$/g, ""));
    if (!trimmed) continue;

    const split = splitStoryText(trimmed, state);
    state = split.state;
    const segments = split.segments;
    const kind = paragraphKind(segments);
    const last = paragraphs[paragraphs.length - 1];

    if (last && last.kind === "dialogue" && kind === "dialogue") {
      last.text += `\n\n${trimmed}`;
      last.segments = joinSegments(last.segments, segments, "\n\n");
      continue;
    }

    if (last && endsWithClosingQuote(last.text) && looksLikeAttribution(trimmed) && state.kind === "narration") {
      const glue = last.text.endsWith(" ") || trimmed.startsWith(" ") ? "" : " ";
      last.text = `${last.text}${glue}${trimmed}`.replace(/[ \t]+/g, " ").trim();
      last.segments = joinSegments(last.segments, segments, glue);
      last.kind = paragraphKind(last.segments);
      continue;
    }

    paragraphs.push({ kind, text: trimmed, segments });
  }
  return paragraphs;
}
