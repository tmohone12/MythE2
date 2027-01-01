export type MarkupNode =
  | { type: "text"; text: string }
  | { type: "em"; children: MarkupNode[] }
  | { type: "strong"; children: MarkupNode[] };

function takeUntil(source: string, start: number, marker: string): number {
  const end = source.indexOf(marker, start);
  return end;
}

function parseRange(source: string, from: number, to: number): MarkupNode[] {
  const nodes: MarkupNode[] = [];
  let index = from;
  let textStart = from;

  const flushText = (end: number) => {
    if (end > textStart) nodes.push({ type: "text", text: source.slice(textStart, end) });
  };

  while (index < to) {
    if (source.startsWith("**", index)) {
      const close = takeUntil(source, index + 2, "**");
      if (close !== -1 && close < to && close > index + 2) {
        flushText(index);
        nodes.push({ type: "strong", children: parseRange(source, index + 2, close) });
        index = close + 2;
        textStart = index;
        continue;
      }
    }
    if (source[index] === "*" && source[index + 1] !== "*") {
      const close = source.indexOf("*", index + 1);
      if (close !== -1 && close < to && close > index + 1 && source[close + 1] !== "*") {
        flushText(index);
        nodes.push({ type: "em", children: parseRange(source, index + 1, close) });
        index = close + 1;
        textStart = index;
        continue;
      }
    }
    index += 1;
  }
  flushText(to);
  return nodes;
}

/** Parse *italic* and **bold**. Unmatched markers stay literal. HTML is never interpreted. */
export function parseStoryMarkup(text: string): MarkupNode[] {
  if (!text) return [];
  return parseRange(text, 0, text.length);
}

export function markupHasRawHtml(text: string): boolean {
  return /<\/?[a-z][\s\S]*>/i.test(text);
}
