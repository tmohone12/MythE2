import { describe, expect, it } from "vitest";
import { formatPlayerAction, parseComposerCommand } from "./actions";

describe("player action modes", () => {
  it("turns a Do action into second person", () => {
    expect(formatPlayerAction("do", "Enter the throne room to tell the king of my discovery.")).toBe(
      "You enter the throne room to tell the king of your discovery.",
    );
    expect(formatPlayerAction("do", "I raise my sword.")).toBe("You raise your sword.");
  });

  it("leaves quoted speech in first person during a Do action", () => {
    expect(formatPlayerAction("do", '"I will not kneel." I raise my sword.')).toBe(
      '"I will not kneel." You raise your sword.',
    );
  });

  it("formats a Say action as spoken dialogue", () => {
    expect(formatPlayerAction("say", "How much for the ferry?")).toBe('You say "How much for the ferry?"');
  });

  it("leaves a Story action unchanged", () => {
    expect(formatPlayerAction("story", "The woman behind the glass is wearing your sister's coat.")).toBe(
      "The woman behind the glass is wearing your sister's coat.",
    );
  });

  it("reads slash commands that switch modes", () => {
    expect(parseComposerCommand("/say")).toEqual({ mode: "say", rest: "" });
    expect(parseComposerCommand("/do open the gate")).toEqual({ mode: "do", rest: "open the gate" });
    expect(parseComposerCommand("/continue")).toEqual({ command: "continue", rest: "" });
  });
});
