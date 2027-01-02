import { describe, expect, it } from "vitest";
import { createGM } from "./gm";
import { SAMPLE_CAMPAIGN_ID } from "./migrate";
import { emptyRecord } from "./record";
import { EngineError, type EngineRecord, type ProposedChange } from "./types";

const OTHER_CAMPAIGN_ID = "campaign-other";

function sampleRecord() {
  return emptyRecord();
}

function withOtherCampaignEntity(record: EngineRecord) {
  record.snapshot.entities.push(
    {
      id: "char-other",
      typeId: "type-character",
      layer: "campaign",
      campaignId: OTHER_CAMPAIGN_ID,
      sceneId: null,
      slug: "other-secret",
      name: "Other Campaign Secret",
      fields: { bio: "Should never leak." },
      lore: "Should never leak.",
    },
    {
      id: "place-other",
      typeId: "type-place",
      layer: "campaign",
      campaignId: OTHER_CAMPAIGN_ID,
      sceneId: null,
      slug: "other-place",
      name: "Other Place",
      fields: { explanation: "Should never leak." },
      lore: "Should never leak.",
    },
    {
      id: "char-other-scene",
      typeId: "type-character",
      layer: "scene",
      campaignId: SAMPLE_CAMPAIGN_ID,
      sceneId: "scene-other",
      slug: "other-scene",
      name: "Other Scene Secret",
      fields: { bio: "Should never leak." },
      lore: "Should never leak.",
    },
  );
  return record;
}

describe("GM tool surface and scope", () => {
  it("rejects an unknown campaign or actor", () => {
    const record = sampleRecord();
    expect(() => createGM(record, "missing-campaign", "char-aurion")).toThrow(EngineError);
    expect(() => createGM(record, SAMPLE_CAMPAIGN_ID, "missing-actor")).toThrow(EngineError);
  });

  it("find resolves names case-insensitively to visible stable IDs only", () => {
    const record = withOtherCampaignEntity(sampleRecord());
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");

    expect(gm.find("aurion").map((entity) => entity.id)).toEqual(["char-aurion"]);
    expect(gm.find("AURION")[0]?.id).toBe("char-aurion");
    expect(gm.find("harbor").map((entity) => entity.id)).toContain("place-harbor");

    const all = gm.find("");
    const ids = all.map((entity) => entity.id);
    expect(ids).toContain("place-emberhold");
    expect(ids).not.toContain("char-other");
    expect(ids).not.toContain("place-other");
    expect(ids).not.toContain("char-other-scene");
    expect(gm.find("secret")).toEqual([]);
  });

  it("find isolates another campaign's world or campaign records and hidden scenes", () => {
    const record = withOtherCampaignEntity(sampleRecord());
    record.snapshot.entities.push({
      id: "char-campaign-local",
      typeId: "type-character",
      layer: "campaign",
      campaignId: SAMPLE_CAMPAIGN_ID,
      sceneId: null,
      slug: "campaign-local",
      name: "Campaign Local",
      fields: { bio: "Visible in the current campaign." },
      lore: "Visible in the current campaign.",
    });
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(gm.find("Campaign Local").map((entity) => entity.id)).toEqual(["char-campaign-local"]);
    expect(gm.find("Other Campaign")).toEqual([]);
  });

  it("find returns copies so callers cannot mutate the loaded record", () => {
    const record = sampleRecord();
    const before = structuredClone(record);
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    const found = gm.find("Aurion");
    found[0]!.name = "Mutated";
    expect(record).toEqual(before);
  });
});

describe("GM read", () => {
  it("returns id, name, and only the selected fields", () => {
    const record = sampleRecord();
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    const sheet = gm.read("char-lysara", ["bio", "culture"]);

    expect(sheet.id).toBe("char-lysara");
    expect(sheet.name).toBe("Lysara Vael");
    expect(sheet.fields?.bio).toContain("Aurion's cousin");
    expect(sheet.fields?.culture).toBe("culture-high-valyrian");
    expect(sheet.fields?.appearance).toBeUndefined();
    expect(sheet.lore).toBeUndefined();
  });

  it("supports explicitly reading lore and ignores unknown field names", () => {
    const record = sampleRecord();
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    const sheet = gm.read("char-aurion", ["lore", "not_a_real_field"]);
    expect(sheet.lore).toContain("dragonblood heir");
    expect(sheet.fields).toEqual({});
  });

  it("refuses records outside the campaign or hidden scene scope", () => {
    const record = withOtherCampaignEntity(sampleRecord());
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(() => gm.read("char-other", ["bio"])).toThrow(EngineError);
    expect(() => gm.read("place-other", ["explanation"])).toThrow(EngineError);
    expect(() => gm.read("char-other-scene", ["bio"])).toThrow(EngineError);
    expect(() => gm.read("missing", ["bio"])).toThrow(EngineError);
  });

  it("does not mutate the record", () => {
    const record = sampleRecord();
    const before = structuredClone(record);
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    gm.read("char-aurion", ["bio", "appearance"]);
    expect(record).toEqual(before);
  });
});

describe("GM research", () => {
  it("returns public world lore with stable source IDs", () => {
    const record = sampleRecord();
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    const results = gm.research("High Valyrian");
    const source = results.find((item) => item.sourceId === "culture-high-valyrian");
    expect(source?.text).toContain("Dragonblooded Valyrian culture");
  });

  it("includes the actor's own knowledge and public campaign knowledge, never other holders' private knowledge", () => {
    const record = sampleRecord();
    const aurion = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    const lysara = createGM(record, SAMPLE_CAMPAIGN_ID, "char-lysara");

    const aurionHarbor = aurion.research("Harbor Compact");
    expect(aurionHarbor.some((item) => item.sourceId === "know-lysara-promise")).toBe(false);
    expect(aurionHarbor.some((item) => item.sourceId === "know-maera-motto")).toBe(false);

    const lysaraHarbor = lysara.research("Harbor Compact");
    expect(lysaraHarbor.some((item) => item.sourceId === "know-lysara-promise")).toBe(true);
    expect(lysaraHarbor.find((item) => item.sourceId === "know-lysara-promise")?.text).toContain(
      "Emberglass blade",
    );

    expect(aurion.research("raised in Emberhold").some((item) => item.sourceId === "know-aurion-home")).toBe(
      true,
    );
  });

  it("isolates knowledge from other campaigns", () => {
    const record = sampleRecord();
    record.snapshot.knowledge.push({
      id: "know-other-private",
      campaignId: OTHER_CAMPAIGN_ID,
      holderId: "char-aurion",
      subjectId: null,
      statement: "Another campaign's vault secret.",
      believedTrue: true,
      visibility: "public",
    });
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    const results = gm.research("vault secret");
    expect(results.some((item) => item.sourceId === "know-other-private")).toBe(false);
    expect(results.some((item) => item.text.includes("Another campaign"))).toBe(false);
  });

  it("exposes public mechanical history for this campaign but not hidden knowledge or other campaigns", () => {
    const record = sampleRecord();
    record.events.push(
      {
        id: "evt-transfer",
        turnId: "turn-1",
        campaignId: SAMPLE_CAMPAIGN_ID,
        idempotencyKey: "k1",
        kind: "transfer",
        payload: { kind: "transfer", fromId: "char-aurion", toId: "char-lysara", resource: "marks", amount: 2 },
        createdAt: "2027-01-01T00:00:00.000Z",
      },
      {
        id: "evt-move",
        turnId: "turn-1",
        campaignId: SAMPLE_CAMPAIGN_ID,
        idempotencyKey: "k1",
        kind: "move",
        payload: { kind: "move", entityId: "char-aurion", locationId: "place-harbor" },
        createdAt: "2027-01-01T00:00:00.000Z",
      },
      {
        id: "evt-calendar",
        turnId: "turn-1",
        campaignId: SAMPLE_CAMPAIGN_ID,
        idempotencyKey: "k1",
        kind: "advance_calendar",
        payload: { kind: "advance_calendar", days: 1 },
        createdAt: "2027-01-01T00:00:00.000Z",
      },
      {
        id: "evt-hidden-knowledge",
        turnId: "turn-1",
        campaignId: SAMPLE_CAMPAIGN_ID,
        idempotencyKey: "k1",
        kind: "set_knowledge",
        payload: {
          kind: "set_knowledge",
          holderId: "char-lysara",
          subjectId: null,
          statement: "The vault key is under the third stair.",
          believedTrue: true,
          visibility: "holder",
        },
        createdAt: "2027-01-01T00:00:00.000Z",
      },
      {
        id: "evt-other-transfer",
        turnId: "turn-2",
        campaignId: OTHER_CAMPAIGN_ID,
        idempotencyKey: "k2",
        kind: "transfer",
        payload: { kind: "transfer", fromId: "char-other", toId: "char-lysara", resource: "marks", amount: 99 },
        createdAt: "2027-01-01T00:00:00.000Z",
      },
    );
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");

    const transfer = gm.research("marks");
    expect(transfer.some((item) => item.sourceId === "evt-transfer")).toBe(true);
    expect(transfer.find((item) => item.sourceId === "evt-transfer")?.text).toContain("2 marks");
    expect(transfer.some((item) => item.sourceId === "evt-other-transfer")).toBe(false);

    expect(gm.research("calendar").some((item) => item.sourceId === "evt-calendar")).toBe(true);
    const move = gm.research("Harbor").find((item) => item.sourceId === "evt-move");
    expect(move?.text).toContain("The Glass Harbor");
    expect(gm.research("vault key").some((item) => item.sourceId === "evt-hidden-knowledge")).toBe(false);
    expect(gm.research("vault key").some((item) => item.text.includes("third stair"))).toBe(false);
    expect(gm.research("99 marks").some((item) => item.sourceId === "evt-other-transfer")).toBe(false);
  });

  it("does not mutate the record", () => {
    const record = sampleRecord();
    const before = structuredClone(record);
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    gm.research("Valyrian");
    expect(record).toEqual(before);
  });
});

describe("GM run_rule", () => {
  it("turns exact go to / travel to commands into a move to the full unique place", () => {
    const record = sampleRecord();
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(gm.run_rule("go to Highcairn")).toEqual([
      { kind: "move", entityId: "char-aurion", locationId: "place-highcairn" },
      { kind: "advance_calendar", days: 1 },
    ]);
    expect(gm.run_rule("travel to The Glass Harbor.")).toEqual([
      { kind: "move", entityId: "char-aurion", locationId: "place-harbor" },
      { kind: "advance_calendar", days: 1 },
    ]);
    expect(gm.run_rule("  Go   to   Emberhold  ")).toEqual([
      { kind: "move", entityId: "char-aurion", locationId: "place-emberhold" },
    ]);
  });

  it("accepts a leading I and a partial unique place, and leaves unresolved travel as prose", () => {
    const gm = createGM(sampleRecord(), SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(gm.run_rule("I go to Emberhold.")).toEqual([
      { kind: "move", entityId: "char-aurion", locationId: "place-emberhold" },
    ]);
    expect(gm.run_rule("go to Glass Harbor")).toEqual([
      { kind: "move", entityId: "char-aurion", locationId: "place-harbor" },
      { kind: "advance_calendar", days: 1 },
    ]);
    for (const prose of [
      "go to Nowhere",
      "go to",
      "go to Emberhold and wait",
      "we should travel to Highcairn",
      "look at Emberhold",
      "I refuse to go to Highcairn",
      "",
    ]) {
      expect(gm.run_rule(prose), prose).toEqual([]);
    }
  });

  it("turns the exact payment into a two-mark transfer from the player to co-located Lysara Vael", () => {
    const gm = createGM(sampleRecord(), SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(gm.run_rule("pay 2 marks to Lysara Vael")).toEqual([
      { kind: "transfer", fromId: "char-aurion", toId: "char-lysara", resource: "marks", amount: 2 },
    ]);
    expect(gm.run_rule("Pay 2 marks to Lysara Vael.")).toEqual([
      { kind: "transfer", fromId: "char-aurion", toId: "char-lysara", resource: "marks", amount: 2 },
    ]);
  });

  it("throws for invalid payment mechanics", () => {
    const gm = createGM(sampleRecord(), SAMPLE_CAMPAIGN_ID, "char-aurion");
    for (const bad of [
      "pay 0 marks to Lysara Vael",
      "pay 2 marks to Maera of the Docks",
      "pay 2 marks",
      "pay 2 marks to Lysara Vael now",
    ]) {
      expect(() => gm.run_rule(bad), bad).toThrow(EngineError);
    }

    const record = sampleRecord();
    record.snapshot.campaigns[0]!.resources["char-aurion"]!.marks = 1;
    expect(() => createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion").run_rule("pay 2 marks to Lysara Vael")).toThrow(
      EngineError,
    );

    const away = sampleRecord();
    away.snapshot.campaigns[0]!.locations["char-aurion"] = "place-harbor";
    expect(() => createGM(away, SAMPLE_CAMPAIGN_ID, "char-aurion").run_rule("pay 2 marks to Lysara Vael")).toThrow(
      EngineError,
    );
  });

  it("turns the exact wait into one calendar day and rejects other waits", () => {
    const gm = createGM(sampleRecord(), SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(gm.run_rule("wait 1 day")).toEqual([{ kind: "advance_calendar", days: 1 }]);
    expect(gm.run_rule("Wait 1 day.")).toEqual([{ kind: "advance_calendar", days: 1 }]);
    expect(gm.run_rule("wait 2 days")).toEqual([{ kind: "advance_calendar", days: 2 }]);
    expect(gm.run_rule("pay 3 marks to Lysara Vael")[0]).toMatchObject({ amount: 3 });
    expect(gm.run_rule("wait by the fire")).toEqual([]);
    expect(gm.run_rule("pay attention to the door")).toEqual([]);
    for (const bad of ["wait 31 days", "wait 0 days", "wait", "wait 1 day and then go"]) {
      expect(() => gm.run_rule(bad), bad).toThrow(EngineError);
    }
    expect(gm.run_rule("I wait by the fire.")).toEqual([]);
  });

  it("does not mutate the record", () => {
    const record = sampleRecord();
    const before = structuredClone(record);
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    gm.run_rule("go to Highcairn");
    gm.run_rule("pay 2 marks to Lysara Vael");
    gm.run_rule("wait 1 day");
    expect(record).toEqual(before);
  });
});

describe("GM update validation", () => {
  it("accepts a player move and returns the proposed changes without committing them", () => {
    const record = sampleRecord();
    const before = structuredClone(record);
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    const changes: ProposedChange[] = [
      { kind: "move", entityId: "char-aurion", locationId: "place-highcairn" },
    ];
    expect(gm.update(changes)).toEqual([
      ...changes,
      { kind: "advance_calendar", days: 1 },
    ]);
    expect(record).toEqual(before);
  });

  it("allows a living character to move, and rejects unknown or non-place records and extra fields", () => {
    const gm = createGM(sampleRecord(), SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(gm.update([{ kind: "move", entityId: "char-lysara", locationId: "place-harbor" }])).toEqual([
      { kind: "move", entityId: "char-lysara", locationId: "place-harbor" },
    ]);
    expect(() => gm.update([{ kind: "move", entityId: "char-aurion", locationId: "place-missing" }])).toThrow(
      EngineError,
    );
    expect(() => gm.update([{ kind: "move", entityId: "char-aurion", locationId: "char-lysara" }])).toThrow(
      EngineError,
    );
    expect(() =>
      gm.update([
        { kind: "move", entityId: "char-aurion", locationId: "place-harbor", extra: true } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
  });

  it("accepts a payment from the player to a co-located NPC and no writes occur", () => {
    const record = sampleRecord();
    const before = structuredClone(record);
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    const changes: ProposedChange[] = [
      { kind: "transfer", fromId: "char-aurion", toId: "char-lysara", resource: "marks", amount: 2 },
    ];
    expect(gm.update(changes)).toEqual(changes);
    expect(record).toEqual(before);
  });

  it("rejects payments that are not from the player, not to a co-located NPC, or short of funds", () => {
    const gm = createGM(sampleRecord(), SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(() =>
      gm.update([{ kind: "transfer", fromId: "char-lysara", toId: "char-aurion", resource: "marks", amount: 2 }]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { kind: "transfer", fromId: "char-aurion", toId: "char-maera", resource: "marks", amount: 2 },
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { kind: "transfer", fromId: "char-aurion", toId: "char-lysara", resource: "marks", amount: 11 },
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { kind: "transfer", fromId: "char-aurion", toId: "char-aurion", resource: "marks", amount: 2 },
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { kind: "transfer", fromId: "char-aurion", toId: "place-emberhold", resource: "marks", amount: 2 },
      ]),
    ).toThrow(EngineError);
  });

  it("validates funds across all changes in one update using a commitProposal dry run", () => {
    const record = sampleRecord();
    const before = structuredClone(record);
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(() =>
      gm.update([
        { kind: "transfer", fromId: "char-aurion", toId: "char-lysara", resource: "marks", amount: 6 },
        { kind: "transfer", fromId: "char-aurion", toId: "char-lysara", resource: "marks", amount: 6 },
      ]),
    ).toThrow(EngineError);
    expect(record).toEqual(before);
  });

  it("rejects malformed transfer fields", () => {
    const gm = createGM(sampleRecord(), SAMPLE_CAMPAIGN_ID, "char-aurion");
    const base = { kind: "transfer", fromId: "char-aurion", toId: "char-lysara", resource: "marks" };
    for (const amount of [0, -2, 1.5, Number.NaN, "2", null]) {
      expect(() =>
        gm.update([{ ...base, amount } as unknown as ProposedChange]),
      ).toThrow(EngineError);
    }
    expect(() =>
      gm.update([{ ...base, resource: "", amount: 2 } as unknown as ProposedChange]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([{ ...base, amount: 2, note: "gift" } as unknown as ProposedChange]),
    ).toThrow(EngineError);
  });

  it("bounds calendar waits to whole days", () => {
    const gm = createGM(sampleRecord(), SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(gm.update([{ kind: "advance_calendar", days: 1 }])).toEqual([{ kind: "advance_calendar", days: 1 }]);
    expect(gm.update([{ kind: "advance_calendar", days: 30 }])).toEqual([
      { kind: "advance_calendar", days: 30 },
    ]);
    for (const days of [0, -1, 31, 1000, 1.5, "1"]) {
      expect(() =>
        gm.update([{ kind: "advance_calendar", days } as unknown as ProposedChange]),
      ).toThrow(EngineError);
    }
    expect(() =>
      gm.update([{ kind: "advance_calendar", days: 1, extra: true } as unknown as ProposedChange]),
    ).toThrow(EngineError);
  });

  it("validates update_entity fields against the entity type and scope", () => {
    const record = withOtherCampaignEntity(sampleRecord());
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    const change: ProposedChange = {
      kind: "update_entity",
      entityId: "char-lysara",
      fields: { bio: "A revised bio." },
      name: "Lysara Vael",
      lore: "Revised lore.",
    };
    expect(gm.update([change])).toEqual([change]);
    expect(() =>
      gm.update([{ kind: "update_entity", entityId: "char-lysara", fields: { not_a_field: "x" } }]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { kind: "update_entity", entityId: "char-lysara", fields: { bio: 42 } } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { kind: "update_entity", entityId: "char-lysara", fields: "bio" } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([{ kind: "update_entity", entityId: "char-other", fields: { bio: "Leak" } }]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([{ kind: "update_entity", entityId: "char-lysara" } as unknown as ProposedChange]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { kind: "update_entity", entityId: "char-lysara", fields: { bio: "x" }, extra: 1 } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
  });

  it("validates set_knowledge shape, types, and scope", () => {
    const record = withOtherCampaignEntity(sampleRecord());
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, "char-aurion");
    const change: ProposedChange = {
      kind: "set_knowledge",
      holderId: "char-lysara",
      subjectId: "item-blade",
      statement: "The blade is hidden at the harbor.",
      believedTrue: true,
      visibility: "holder",
    };
    expect(gm.update([change])).toEqual([change]);
    expect(() =>
      gm.update([
        { ...change, statement: "   " } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { ...change, visibility: "secret" } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { ...change, believedTrue: "yes" } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { ...change, holderId: "char-other" } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { ...change, subjectId: "place-other" } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        { ...change, extra: true } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
    expect(() =>
      gm.update([
        {
          kind: "set_knowledge",
          holderId: "char-lysara",
          statement: "Missing subject key.",
          believedTrue: true,
          visibility: "holder",
        } as unknown as ProposedChange,
      ]),
    ).toThrow(EngineError);
  });

  it("rejects malformed update input and unsupported change kinds", () => {
    const gm = createGM(sampleRecord(), SAMPLE_CAMPAIGN_ID, "char-aurion");
    expect(gm.update([])).toEqual([]);
    for (const input of [null, "move", {}, [null], [{}], [{ kind: "grant_item", itemId: "item-blade" }]]) {
      expect(() => gm.update(input as unknown as ProposedChange[]), JSON.stringify(input)).toThrow(EngineError);
    }
  });
});
it("keeps name resolution separate from sourced lore and filters invisible links before matching", () => {
  const record = withOtherCampaignEntity(sampleRecord());
  const actor = record.snapshot.entities.find(entity => entity.id === "char-aurion")!;
  actor.fields.home = "place-other";
  actor.fields.privateNote = "moonlit-safebox";
  const gm = createGM(record, SAMPLE_CAMPAIGN_ID, actor.id);
  expect(gm.find("Aurion")).toEqual([{ id: actor.id, name: actor.name }]);
  expect(gm.find("sheathed blade")).toEqual([]);
  expect(gm.read(actor.id, ["home"]).fields).toEqual({});
  expect(gm.research("moonlit-safebox")).toEqual([]);
  expect(gm.research("sheathed blade")).toContainEqual(expect.objectContaining({ sourceId: actor.id }));
  expect(gm.research("The fire remembers").find(hit => hit.sourceId === "house-vael")?.text).toContain("The fire remembers");
});
it("does not resolve an off-scene actor into another character's private scene", () => {
  const record = sampleRecord();
  const scene = record.snapshot.scenes[0];
  record.snapshot.entities.push({ ...record.snapshot.entities[0], id: "sealed", name: "Sealed plan",
    layer: "scene", campaignId: SAMPLE_CAMPAIGN_ID, sceneId: scene.id });
  expect(() => createGM(record, SAMPLE_CAMPAIGN_ID, "char-maera").find("Sealed plan")).toThrow();
});
