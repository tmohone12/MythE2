import { describe, expect, it } from "vitest";
import { undoLastTurn, withoutLastNarrator } from "./history";
import type { StoryMessage } from "@/storage/types";

const opening: StoryMessage = { id: "1", role: "narrator", content: "The quay is quiet.", action_mode: null };
const action: StoryMessage = { id: "2", role: "player", content: "I walk to the hall.", action_mode: "do" };
const reply: StoryMessage = { id: "3", role: "narrator", content: "The hall doors open.", action_mode: null };

describe("story history", () => {
  it("undoes the last player turn and the narrator reply", () => {
    expect(undoLastTurn([opening, action, reply])).toEqual([opening]);
  });

  it("keeps the opening when there is nothing else to undo", () => {
    expect(undoLastTurn([opening])).toEqual([opening]);
  });

  it("drops only the latest narrator reply for a retry", () => {
    expect(withoutLastNarrator([opening, action, reply])).toEqual([opening, action]);
  });
});
