/** Keep complete sentences. Never cut mid-sentence with an ellipsis. */
export function completeSentences(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const boundary = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
    slice.endsWith(".") || slice.endsWith("!") || slice.endsWith("?") ? slice.length - 1 : -1,
  );
  if (boundary >= 24) return slice.slice(0, boundary + 1).trim();
  const first = clean.match(/^[\s\S]*?[.!?](?:\s|$)/);
  if (first) return first[0].trim();
  return clean;
}

export function firstSentences(text: string, count = 2): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const parts = clean.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [clean];
  return parts.slice(0, count).join(" ").replace(/\s+/g, " ").trim();
}

export function loreSummary(summary: string, explanation: string, maxChars = 280): string {
  if (summary.trim()) return completeSentences(summary, maxChars);
  return completeSentences(firstSentences(explanation, 2) || explanation, maxChars);
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

const INTERNAL_ID =
  /\b(?:scene:story-|scene-|reply-|player-|char-|place-|know-|evt-|campaign-|story:|type-|rule-)[A-Za-z0-9._:-]+\b/g;

export function stripInternalIds(text: string): string {
  return text.replace(INTERNAL_ID, "").replace(/\s{2,}/g, " ").trim();
}

export function containsInternalId(text: string): boolean {
  INTERNAL_ID.lastIndex = 0;
  return INTERNAL_ID.test(text);
}

export function containsDebugLeak(text: string): boolean {
  return /extractive recap|no matching last-move|source IDs shown|\[reply-|\[player-|Scene: scene/i.test(text);
}
