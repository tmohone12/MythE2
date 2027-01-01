import { describe, expect, it } from "vitest";
import { knowledgeFor, truthField } from "./knowledge";
import { createSampleEngine } from "./migrate";

describe("knowledge versus truth", () => {
  it("lets a character believe something the world records as false", () => {
    const snapshot = createSampleEngine();
    expect(truthField(snapshot, "house-vael", "motto")).toBe("The fire remembers.");
    const maera = knowledgeFor(snapshot, "char-maera");
    const belief = maera.find((record) => record.subjectId === "house-vael");
    expect(belief?.statement).toContain("The tide pays.");
    expect(belief?.believedTrue).toBe(false);
  });

  it("does not show one character another character's private knowledge", () => {
    const snapshot = createSampleEngine();
    const lysara = knowledgeFor(snapshot, "char-lysara");
    const aurion = knowledgeFor(snapshot, "char-aurion");
    expect(lysara.some((record) => record.statement.includes("Harbor Compact"))).toBe(true);
    expect(aurion.some((record) => record.statement.includes("Harbor Compact"))).toBe(false);
    expect(aurion.some((record) => record.statement.includes("raised in Emberhold"))).toBe(true);
    expect(lysara.some((record) => record.statement.includes("raised in Emberhold"))).toBe(true);
  });
});
