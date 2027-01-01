import { describe, expect, it } from "vitest";
import { holderBelieves, knowledgeFor, truthField } from "./knowledge";
import { createSampleEngine, SAMPLE_CAMPAIGN_ID } from "./migrate";

const OTHER_CAMPAIGN_ID = "campaign-other";

describe("knowledge versus truth", () => {
  it("lets a character believe something the world records as false", () => {
    const snapshot = createSampleEngine();
    expect(truthField(snapshot, "house-vael", "motto")).toBe("The fire remembers.");
    const maera = knowledgeFor(snapshot, SAMPLE_CAMPAIGN_ID, "char-maera");
    const belief = maera.find((record) => record.subjectId === "house-vael");
    expect(belief?.statement).toContain("The tide pays.");
    expect(belief?.believedTrue).toBe(false);
  });

  it("does not show one character another character's private knowledge", () => {
    const snapshot = createSampleEngine();
    const lysara = knowledgeFor(snapshot, SAMPLE_CAMPAIGN_ID, "char-lysara");
    const aurion = knowledgeFor(snapshot, SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(lysara.some((record) => record.statement.includes("Harbor Compact"))).toBe(true);
    expect(aurion.some((record) => record.statement.includes("Harbor Compact"))).toBe(false);
    expect(aurion.some((record) => record.statement.includes("raised in Emberhold"))).toBe(true);
    expect(lysara.some((record) => record.statement.includes("raised in Emberhold"))).toBe(true);
  });

  it("isolates private and public knowledge to the requested campaign", () => {
    const snapshot = createSampleEngine();
    snapshot.knowledge.push(
      {
        id: "know-other-private",
        campaignId: OTHER_CAMPAIGN_ID,
        holderId: "char-lysara",
        subjectId: "item-blade",
        statement: "Other campaign secret",
        believedTrue: true,
        visibility: "holder",
      },
      {
        id: "know-other-public",
        campaignId: OTHER_CAMPAIGN_ID,
        holderId: "char-aurion",
        subjectId: null,
        statement: "Other campaign public fact",
        believedTrue: true,
        visibility: "public",
      },
      {
        id: "know-sample-public",
        campaignId: SAMPLE_CAMPAIGN_ID,
        holderId: "char-aurion",
        subjectId: null,
        statement: "Sample campaign public fact",
        believedTrue: true,
        visibility: "public",
      },
    );

    const current = knowledgeFor(snapshot, SAMPLE_CAMPAIGN_ID, "char-lysara");
    const other = knowledgeFor(snapshot, OTHER_CAMPAIGN_ID, "char-lysara");

    expect(current.some((record) => record.id === "know-other-private")).toBe(false);
    expect(current.some((record) => record.id === "know-other-public")).toBe(false);
    expect(current.some((record) => record.id === "know-sample-public")).toBe(true);

    expect(other.some((record) => record.id === "know-other-private")).toBe(true);
    expect(other.some((record) => record.id === "know-other-public")).toBe(true);
    expect(other.some((record) => record.id === "know-sample-public")).toBe(false);
    expect(other.some((record) => record.id === "know-lysara-promise")).toBe(false);
  });

  it("scopes holderBelieves to the campaign", () => {
    const snapshot = createSampleEngine();
    const statement = 'House Vael\'s motto is "The tide pays."';

    expect(holderBelieves(snapshot, SAMPLE_CAMPAIGN_ID, "char-maera", statement)).toBe(false);
    expect(holderBelieves(snapshot, OTHER_CAMPAIGN_ID, "char-maera", statement)).toBeNull();

    snapshot.knowledge.push({
      id: "know-other-maera-motto",
      campaignId: OTHER_CAMPAIGN_ID,
      holderId: "char-maera",
      subjectId: "house-vael",
      statement,
      believedTrue: true,
      visibility: "holder",
    });

    expect(holderBelieves(snapshot, SAMPLE_CAMPAIGN_ID, "char-maera", statement)).toBe(false);
    expect(holderBelieves(snapshot, OTHER_CAMPAIGN_ID, "char-maera", statement)).toBe(true);
  });
});
