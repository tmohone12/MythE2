import { describe, expect, it } from "vitest";
import { writeStandInReply } from "./standin";
import type { NarratorContext } from "./context";

const context: NarratorContext = {
  worldName: "The Ember Coast",
  worldSummary: "A narrow sea of black cliffs.",
  character: {
    name: "Aurion",
    bio: "Aurion is a dragonblood heir.",
    appearance: "Tall and spare.",
  },
  place: { name: "Emberhold", explanation: "Emberhold is a citadel of fused black stone above the sea.", path: "Emberhold, in The Ember Coast", nearby: ["The Ember Coast", "The High Hall"] },
  definitions: [],
  nearby: [{ name: "Lysara Vael", bio: "A cousin.", appearance: "Sharp-eyed." }],
};

describe("stand-in narrator turns", () => {
  it("continues the story without repeating the last action", () => {
    const reply = writeStandInReply(context, "You say \"Hello.\"", { continued: true });
    expect(reply).toContain("A little time passes in Emberhold.");
    expect(reply).toContain("What will you do?");
    expect(reply).not.toContain("does as you said");
  });

  it("writes a different reply when the last turn is retried", () => {
    const reply = writeStandInReply(context, "You enter the hall.", { retry: true });
    expect(reply).toContain("takes the moment a second way");
    expect(reply).toContain("Try that again");
  });
});
