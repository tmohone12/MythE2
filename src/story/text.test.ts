import { describe, expect, it } from "vitest";
import { completeSentences, containsDebugLeak, loreSummary } from "./text";

describe("complete summaries", () => {
  it("never cuts a sentence in the middle", () => {
    const text = "High Valyrian houses claim dragonlord descent. They still speak as if the freehold had never fallen.";
    const clipped = completeSentences(text, 50);
    expect(clipped).toBe("High Valyrian houses claim dragonlord descent.");
    expect(clipped.endsWith("…")).toBe(false);
    expect(clipped.includes("freehold")).toBe(false);
  });

  it("prefers a stored summary over a long explanation", () => {
    expect(loreSummary("A short complete summary.", "A much longer explanation that keeps going.")).toBe(
      "A short complete summary.",
    );
  });

  it("flags debug leaks", () => {
    expect(containsDebugLeak("Current chapter (extractive recap; no matching last-move narration in history)")).toBe(true);
  });
});
