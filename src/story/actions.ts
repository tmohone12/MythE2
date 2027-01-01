export const ACTION_MODES = ["do", "say", "story"] as const;

export type ActionMode = (typeof ACTION_MODES)[number];

const PERSON: [RegExp, string][] = [
  [/\bI'm\b/g, "you're"],
  [/\bI've\b/g, "you've"],
  [/\bI'd\b/g, "you'd"],
  [/\bI'll\b/g, "you'll"],
  [/\bI\b/g, "you"],
  [/\bmyself\b/g, "yourself"],
  [/\bmine\b/g, "yours"],
  [/\bmy\b/g, "your"],
  [/\bme\b/g, "you"],
];

export function isActionMode(value: unknown): value is ActionMode {
  return value === "do" || value === "say" || value === "story";
}

export function parseComposerCommand(value: string): { mode?: ActionMode; command?: "continue"; rest: string } {
  const text = value.trim();
  const match = text.match(/^\/(do|say|story|continue)\b\s*([\s\S]*)$/i);
  if (!match) return { rest: value };
  const name = match[1].toLowerCase();
  if (name === "continue") return { command: "continue", rest: "" };
  return { mode: name as ActionMode, rest: match[2] ?? "" };
}

export function formatPlayerAction(mode: ActionMode, raw: string): string {
  const text = raw.trim();
  if (!text) return "";
  if (mode === "story") return text;
  if (mode === "say") {
    const spoken = text.replace(/^["“]|["”]$/g, "").trim();
    return `You say "${spoken}"`;
  }

  let converted = mapOutsideQuotes(text, (chunk) => {
    let next = chunk;
    for (const [pattern, replacement] of PERSON) next = next.replace(pattern, replacement);
    return next;
  });

  converted = converted.replace(/(^|[.!?]["”]?\s+)you\b/g, (_match, lead: string) => `${lead}You`);
  const startsWithYou = /^You\b/.test(converted);
  const startsWithQuote = /^["“]/.test(converted);
  const startsWithYour = /^your\b/i.test(converted);
  if (!startsWithYou && !startsWithQuote && !startsWithYour) {
    converted = `You ${converted.charAt(0).toLowerCase()}${converted.slice(1)}`;
  }
  if (!/[.!?]"?$/.test(converted)) converted += ".";
  return converted;
}

function mapOutsideQuotes(text: string, rewrite: (chunk: string) => string): string {
  let result = "";
  let buffer = "";
  let quote: '"' | "“" | null = null;

  const flush = () => {
    if (!buffer) return;
    result += quote ? buffer : rewrite(buffer);
    buffer = "";
  };

  for (const char of text) {
    if (!quote && (char === '"' || char === "“")) {
      flush();
      quote = char;
      buffer = char;
      continue;
    }
    if (quote && ((quote === '"' && char === '"') || (quote === "“" && (char === "”" || char === '"')))) {
      buffer += char;
      flush();
      quote = null;
      continue;
    }
    buffer += char;
  }
  flush();
  return result;
}
