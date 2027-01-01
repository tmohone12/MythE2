import type { StoryMessage } from "@/storage/types";

const MAX_RESULTS = 3;
const MAX_SNIPPET = 300;
const LEXICAL_POINTS = 5;
const CONCEPT_POINTS = 3;
const RELATED_POINTS = 2;

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "of", "to", "in", "on", "at", "by", "for",
  "with", "from", "as", "is", "are", "was", "were", "be", "been", "being", "am", "do",
  "does", "did", "have", "has", "had", "i", "me", "my", "we", "us", "our", "you", "your",
  "he", "she", "it", "they", "them", "their", "his", "her", "its", "this", "that", "these",
  "those", "what", "which", "who", "whom", "when", "where", "why", "how", "not", "no", "so",
  "then", "than", "too", "very", "can", "could", "would", "should", "shall", "might", "must",
  "about", "into", "over", "under", "after", "before", "again", "further", "once", "here",
  "there", "all", "any", "both", "each", "few", "more", "most", "other", "some", "such",
  "only", "own", "same", "up", "down", "out", "off", "just", "also",
]);

const SUFFIXES = new Set(["s", "es", "ed", "d", "ing", "er", "ers", "ly"]);

const CONCEPTS: readonly (readonly string[])[] = [
  [
    "oath", "oaths", "promise", "promises", "promised", "promising", "pledge", "pledges",
    "pledged", "vow", "vows", "vowed", "swear", "swears", "swore", "sworn", "commitment",
    "committed",
  ],
  [
    "debt", "debts", "owe", "owes", "owed", "owing", "payment", "payments", "pay", "pays",
    "paid", "repay", "repays", "repaid", "repayment", "coin", "coins", "price", "cost",
  ],
  [
    "travel", "travels", "traveled", "travelled", "traveling", "travelling",
    "journey", "journeys", "journeyed", "road", "roads", "path", "paths", "trail", "trails",
    "sail", "sails", "sailed", "sailing", "depart", "departs", "departed", "departing",
    "leave", "leaves", "left", "arrive", "arrives", "arrived", "arriving", "walk", "walks",
    "walked", "walking", "ride", "rides", "rode", "gate", "gates", "harbor", "harbour",
  ],
  [
    "danger", "dangerous", "threat", "threats", "threatened", "kill", "kills", "killed",
    "death", "dead", "die", "died", "murder", "murdered", "attack", "attacked", "wound",
    "wounded", "blood",
  ],
  [
    "secret", "secrets", "hidden", "hide", "hides", "hid", "conceal", "concealed", "truth",
    "lie", "lies", "lied", "deceive", "deceived",
  ],
  [
    "gift", "gifts", "give", "gives", "gave", "given", "offer", "offers", "offered", "trade",
    "trades", "traded", "bargain", "buy", "buys", "bought", "sell", "sells", "sold",
  ],
];

interface Token {
  value: string;
  start: number;
  end: number;
}

interface Candidate {
  id: string;
  score: number;
  index: number;
  text: string;
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /[\p{L}\p{N}]+/gu;
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    tokens.push({ value: match[0].toLowerCase(), start, end: start + match[0].length });
  }
  return tokens;
}

function wordsMatch(query: string, token: string): boolean {
  if (query === token) return true;
  if (query.length < 3 || token.length <= query.length) return false;
  if (!token.startsWith(query)) return false;
  return SUFFIXES.has(token.slice(query.length));
}

function conceptFor(token: string): readonly string[] | null {
  for (const group of CONCEPTS) {
    if (group.some((term) => wordsMatch(term, token) || wordsMatch(token, term))) return group;
  }
  return null;
}

function containsPhrase(content: readonly Token[], phrase: readonly string[]): number | null {
  if (phrase.length === 0 || phrase.length > content.length) return null;
  for (let i = 0; i <= content.length - phrase.length; i += 1) {
    let matched = true;
    for (let j = 0; j < phrase.length; j += 1) {
      if (content[i + j].value !== phrase[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return content[i].start;
  }
  return null;
}

function buildSnippet(clean: string, anchor: number, matchLength: number): string {
  if (clean.length <= MAX_SNIPPET) return clean;
  const windowSize = MAX_SNIPPET - 2;
  const idealStart = anchor - Math.floor((windowSize - Math.min(matchLength, windowSize)) / 2);
  const start = Math.max(0, Math.min(idealStart, clean.length - windowSize));
  const end = Math.min(clean.length, start + windowSize);
  const inner = clean.slice(start, end).trim();
  const prefix = start > 0 ? "…" : "";
  const suffix = end < clean.length ? "…" : "";
  return `${prefix}${inner}${suffix}`;
}

export function searchArchive(
  messages: readonly StoryMessage[],
  query: string,
  relatedNames: readonly string[] = [],
): { id: string; text: string }[] {
  const queryTokens = [...new Set(
    tokenize(query)
      .map((token) => token.value)
      .filter((value) => !STOPWORDS.has(value)),
  )];
  if (queryTokens.length === 0) return [];

  const nameTokens = relatedNames
    .map((name) => tokenize(name).map((token) => token.value).filter((value) => !STOPWORDS.has(value)))
    .filter((tokens) => tokens.length > 0);

  const candidates: Candidate[] = [];

  messages.forEach((message, index) => {
    const clean = message.content.replace(/\s+/g, " ").trim();
    if (!clean) return;

    const contentTokens = tokenize(clean);
    if (contentTokens.length === 0) return;

    let score = 0;
    let lexicalAnchor: number | null = null;
    let lexicalMatchLength = 0;
    let conceptAnchor: number | null = null;
    let conceptMatchLength = 0;

    for (const queryToken of queryTokens) {
      const lexicalToken = contentTokens.find((token) => wordsMatch(queryToken, token.value));
      if (lexicalToken) {
        score += LEXICAL_POINTS;
        if (lexicalAnchor === null) {
          lexicalAnchor = lexicalToken.start;
          lexicalMatchLength = lexicalToken.end - lexicalToken.start;
        }
        continue;
      }

      const group = conceptFor(queryToken);
      if (!group) continue;
      const conceptToken = contentTokens.find((token) =>
        group.some((term) => wordsMatch(term, token.value) || wordsMatch(token.value, term)),
      );
      if (conceptToken) {
        score += CONCEPT_POINTS;
        if (conceptAnchor === null) {
          conceptAnchor = conceptToken.start;
          conceptMatchLength = conceptToken.end - conceptToken.start;
        }
      }
    }

    if (lexicalAnchor === null && conceptAnchor === null) return;

    for (const tokens of nameTokens) {
      if (containsPhrase(contentTokens, tokens) !== null) score += RELATED_POINTS;
    }

    const anchor = lexicalAnchor ?? conceptAnchor ?? 0;
    const matchLength = lexicalAnchor !== null ? lexicalMatchLength : conceptMatchLength;
    candidates.push({
      id: message.id,
      score,
      index,
      text: buildSnippet(clean, anchor, matchLength),
    });
  });

  candidates.sort((a, b) => b.score - a.score || b.index - a.index);

  return candidates.slice(0, MAX_RESULTS).map(({ id, text }) => ({ id, text }));
}
