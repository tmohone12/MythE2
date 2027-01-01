import { describe, expect, it } from "vitest";
import { parseStoryMarkup } from "./markup";

describe("story markup", () => {
  it("renders italic and bold without leaving the markers", () => {
    expect(parseStoryMarkup('The troublesome word now is *few*,')).toEqual([
      { type: "text", text: "The troublesome word now is " },
      { type: "em", children: [{ type: "text", text: "few" }] },
      { type: "text", text: "," },
    ]);
    expect(parseStoryMarkup("A **hard** choice.")).toEqual([
      { type: "text", text: "A " },
      { type: "strong", children: [{ type: "text", text: "hard" }] },
      { type: "text", text: " choice." },
    ]);
  });

  it("leaves unmatched markers and raw HTML as literal text", () => {
    expect(parseStoryMarkup("A *lone star")).toEqual([{ type: "text", text: "A *lone star" }]);
    expect(parseStoryMarkup('<img src=x onerror=alert(1)> and <b>no</b>')).toEqual([
      { type: "text", text: '<img src=x onerror=alert(1)> and <b>no</b>' },
    ]);
  });
});
