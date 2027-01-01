import { describe, expect, it } from "vitest";
import { createSampleEngine, SAMPLE_CAMPAIGN_ID } from "@/engine/migrate";
import { emptyRecord } from "@/engine/record";
import type { EngineRecord, LedgerEvent } from "@/engine/types";
import type { StoryMessage } from "@/storage/types";
import {
  compileContinuity,
  MAX_RECENT_CHARS,
} from "./continuity";

function sample() {
  return emptyRecord(createSampleEngine());
}

function message(id: string, role: "player" | "narrator", content: string): StoryMessage {
  return {
    id,
    role,
    content,
    action_mode: role === "player" ? "do" : null,
  };
}

function addEvent(
  record: EngineRecord,
  event: Pick<LedgerEvent, "id" | "turnId" | "kind" | "payload"> & { campaignId?: string },
): void {
  record.events.push({
    id: event.id,
    turnId: event.turnId,
    campaignId: event.campaignId ?? SAMPLE_CAMPAIGN_ID,
    idempotencyKey: `${event.campaignId ?? SAMPLE_CAMPAIGN_ID}:${event.turnId}`,
    kind: event.kind,
    payload: event.payload,
    createdAt: "2027-01-01T00:00:00.000Z",
  });
}

describe("continuity compiler", () => {
  it("excludes a world record carrying another campaign's scope", () => {
    const record = sample();
    record.snapshot.entities.push({ ...record.snapshot.entities[0], id: "restricted", name: "Forbidden port", campaignId: "other" });
    addEvent(record, { id: "hidden-port", turnId: "trip", kind: "move", payload: { entityId: "char-aurion", locationId: "restricted" } });
    const result = compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-aurion", [], "Forbidden port");
    expect(result.sources).not.toContain("hidden-port");
  });
  it("identifies the current chapter from the last move narration and recaps the prior chapter", () => {
    const record = sample();
    addEvent(record, {
      id: "evt-old-move",
      turnId: "narration-old-move",
      kind: "move",
      payload: { kind: "move", entityId: "char-aurion", locationId: "place-emberhold" },
    });
    addEvent(record, {
      id: "evt-last-move",
      turnId: "narration-last-move",
      kind: "move",
      payload: { kind: "move", entityId: "char-aurion", locationId: "place-harbor" },
    });

    const history: StoryMessage[] = [
      message("p1", "player", "I pay 2 marks to Lysara Vael."),
      message("n1", "narrator", "PRIOR_CHAPTER_MARKER: Lysara accepted the payment at Emberhold."),
      message("p2", "player", "go to The Glass Harbor"),
      message("narration-old-move", "narrator", "The road leaves the black cliffs behind."),
      message("p3", "player", "I keep walking until the harbor lamps appear."),
      message("n2", "narrator", "PRIOR_CHAPTER_END: The green lamps of the quay came into view."),
      message("narration-last-move", "narrator", "THE_CURRENT_CHAPTER_OPENING: Maera waited on the wet dock."),
      message("p4", "player", "I ask Maera about the tide."),
      message("n3", "narrator", "CURRENT_TAIL: Maera pointed toward the green-lit pilings."),
    ];

    const result = compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-aurion", history, "Maera tide");

    expect(result.chapter).toContain("THE_CURRENT_CHAPTER_OPENING");
    expect(result.chapter).toContain("narration-last-move");
    expect(result.chapter).toContain("CURRENT_TAIL");
    expect(result.chapter).not.toContain("PRIOR_CHAPTER_MARKER");
    expect(result.chapter).not.toContain("PRIOR_CHAPTER_END");

    expect(result.summary).toMatch(/prior chapter recap/i);
    expect(result.summary).toContain("PRIOR_CHAPTER_MARKER");
    expect(result.summary).toContain("PRIOR_CHAPTER_END");
    expect(result.summary).toMatch(/subordinate to canonical state/i);
    expect(result.sources).toContain("narration-last-move");
    expect(result.sources).toContain("n1");
  });

  it("caps recent dialogue by character budget while preserving the latest action", () => {
    const record = sample();
    const history: StoryMessage[] = [];
    for (let index = 0; index < 40; index += 1) {
      history.push(
        message(
          `old-${index}`,
          index % 2 === 0 ? "player" : "narrator",
          `OLD_MESSAGE_${index} ${"x".repeat(220)}`,
        ),
      );
    }
    history.push(message("latest-action", "player", `LATEST_ACTION_KEEP ${"y".repeat(120)}`));
    history.push(message("latest-narration", "narrator", "Latest narration."));

    const result = compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-aurion", history, "");

    expect(result.recent.some((item) => item.id === "latest-action")).toBe(true);
    expect(result.recent.at(-1)?.id).toBe("latest-narration");
    expect(result.recent.length).toBeLessThan(history.length);
    expect(result.recent[0].id).not.toBe("old-0");
    const totalChars = result.recent.reduce((sum, item) => sum + item.content.length, 0);
    expect(totalChars).toBeLessThanOrEqual(MAX_RECENT_CHARS);
    expect(result.omitted).toBeGreaterThan(0);
  });

  it("keeps the latest action even when surrounding messages alone exceed the budget", () => {
    const record = sample();
    const history: StoryMessage[] = [
      message("older", "narrator", "z".repeat(5000)),
      message("action-huge", "player", `HUGE_ACTION ${"a".repeat(3000)}`),
      message("newer-narration", "narrator", "b".repeat(3000)),
    ];

    const result = compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-aurion", history, "");

    expect(result.recent.map((item) => item.id)).toContain("action-huge");
    expect(result.recent.map((item) => item.id)).toContain("newer-narration");
    expect(result.recent.some((item) => item.id === "older")).toBe(false);
  });

  it("compacts older messages extractively and records their source IDs", () => {
    const record = sample();
    const history: StoryMessage[] = [];
    for (let index = 0; index < 8; index += 1) {
      const content =
        index === 0
          ? `ANCIENT_DISTINCTIVE_FACT_42 happened at the harbor. ${"w".repeat(360)}`
          : `MESSAGE_${index} ${"w".repeat(380)}`;
      history.push(message(`m-${index}`, index % 2 === 0 ? "player" : "narrator", content));
    }

    const result = compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-aurion", history, "harbor");

    expect(result.recent.some((item) => item.id === "m-0")).toBe(false);
    expect(result.summary).toContain("ANCIENT_DISTINCTIVE_FACT_42");
    expect(result.summary).toMatch(/extractive/i);
    expect(result.sources).toContain("m-0");
    expect(result.omitted).toBeGreaterThanOrEqual(0);
  });

  it("retrieves relevant previous dialogue and public mechanics with source IDs only", () => {
    const record = sample();
    addEvent(record, {
      id: "evt-pay",
      turnId: "n-pay",
      kind: "transfer",
      payload: {
        kind: "transfer",
        fromId: "char-aurion",
        toId: "char-lysara",
        resource: "marks",
        amount: 2,
      },
    });
    addEvent(record, {
      id: "evt-move",
      turnId: "n-move",
      kind: "move",
      payload: { kind: "move", entityId: "char-aurion", locationId: "place-harbor" },
    });
    addEvent(record, {
      id: "evt-secret-knowledge",
      turnId: "n-secret-knowledge",
      kind: "set_knowledge",
      payload: {
        kind: "set_knowledge",
        holderId: "char-lysara",
        subjectId: null,
        statement: "SECRET_KNOWLEDGE_PAYLOAD_NEVER",
        believedTrue: true,
        visibility: "holder",
      },
    });
    addEvent(record, {
      id: "evt-secret-update",
      turnId: "n-secret-update",
      kind: "update_entity",
      payload: {
        kind: "update_entity",
        entityId: "char-aurion",
        lore: "SECRET_UPDATE_PAYLOAD_NEVER",
      },
    });
    addEvent(record, {
      id: "evt-other-campaign",
      campaignId: "campaign-other",
      turnId: "n-other",
      kind: "transfer",
      payload: {
        kind: "transfer",
        fromId: "char-aurion",
        toId: "char-lysara",
        resource: "marks",
        amount: 99,
      },
    });

    const history: StoryMessage[] = [
      message("m-blade", "player", "I ask about the Emberglass blade and its promise."),
      message("m-blade-narrator", "narrator", "The Emberglass blade was promised to the Harbor Compact."),
      message("m-latest", "player", "What do I owe for the passage?"),
    ];
    const query = "Emberglass blade marks Lysara Harbor passage";
    const result = compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-aurion", history, query);

    expect(result.memories).toContain("m-blade");
    expect(result.memories).toContain("Emberglass blade");
    expect(result.memories).toContain("evt-pay");
    expect(result.memories).toContain("paid 2 marks to Lysara Vael");
    expect(result.memories).toContain("evt-move");
    expect(result.memories).toContain("traveled to The Glass Harbor");
    expect(result.sources).toContain("m-blade");
    expect(result.sources).toContain("evt-pay");
    expect(result.sources).toContain("evt-move");

    const allText = [
      result.summary,
      result.chapter,
      result.memories,
      JSON.stringify(result.recent),
    ].join("\n");
    expect(allText).not.toContain("SECRET_KNOWLEDGE_PAYLOAD_NEVER");
    expect(allText).not.toContain("SECRET_UPDATE_PAYLOAD_NEVER");
    expect(allText).not.toContain("OTHER_CAMPAIGN");
    expect(result.sources).not.toContain("evt-secret-knowledge");
    expect(result.sources).not.toContain("evt-secret-update");
    expect(result.sources).not.toContain("evt-other-campaign");
  });

  it("prefers query-relevant earlier dialogue over unrelated chatter", () => {
    const record = sample();
    const history: StoryMessage[] = [];
    for (let index = 0; index < 12; index += 1) {
      history.push(
        message(
          `m-${index}`,
          index % 2 === 0 ? "player" : "narrator",
          index === 0
            ? "The dragon prophecy names a silver-haired stranger: DRAGON_UNIQUE_71."
            : `Routine chatter number ${index} about weather and ropes.`,
        ),
      );
    }

    const result = compileContinuity(
      record,
      SAMPLE_CAMPAIGN_ID,
      "char-aurion",
      history,
      "dragon prophecy",
    );

    expect(result.memories).toContain("DRAGON_UNIQUE_71");
    expect(result.memories).toContain("m-0");
    expect(result.memories).not.toContain("Routine chatter number 11");
    expect(result.sources).toContain("m-0");
  });

  it("rejects wrong campaign, actor and scene inputs", () => {
    const record = sample();
    const history = [message("m1", "narrator", "A quiet quay.")];

    expect(() => compileContinuity(record, "campaign-missing", "char-aurion", history, "")).toThrow();
    expect(() => compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-missing", history, "")).toThrow();
    expect(() => compileContinuity(record, SAMPLE_CAMPAIGN_ID, "place-emberhold", history, "")).toThrow();
    expect(() => compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-maera", history, "")).toThrow();

    record.snapshot.scenes[0].campaignId = "campaign-other";
    expect(() => compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-aurion", history, "")).toThrow();
  });

  it("rejects an actor entity from another campaign", () => {
    const record = sample();
    record.snapshot.entities.push({
      id: "char-other-campaign",
      typeId: "type-character",
      layer: "campaign",
      campaignId: "campaign-other",
      sceneId: null,
      slug: "other",
      name: "Other",
      fields: { bio: "Elsewhere.", appearance: "Elsewhere." },
      lore: "Elsewhere.",
    });
    record.snapshot.scenes[0].participantIds.push("char-other-campaign");

    expect(() =>
      compileContinuity(
        record,
        SAMPLE_CAMPAIGN_ID,
        "char-other-campaign",
        [message("m1", "narrator", "A quiet quay.")],
        "",
      ),
    ).toThrow();
  });

  it("is pure, synchronous and deterministic without mutating inputs or earlier results", () => {
    const record = sample();
    addEvent(record, {
      id: "evt-move",
      turnId: "n-move",
      kind: "move",
      payload: { kind: "move", entityId: "char-aurion", locationId: "place-harbor" },
    });
    const history = [
      message("m1", "player", "I walk north."),
      message("m2", "narrator", "The road bends toward the harbor."),
      message("n-move", "narrator", "The quay opened before me."),
      message("m4", "player", "I look for a pilot."),
    ];
    const recordBefore = JSON.stringify(record);
    const historyBefore = JSON.stringify(history);

    const first = compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-aurion", history, "pilot");
    const second = compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-aurion", history, "pilot");

    expect(second).toEqual(first);
    expect(typeof (first as unknown as { then?: unknown }).then).toBe("undefined");
    expect(JSON.stringify(record)).toBe(recordBefore);
    expect(JSON.stringify(history)).toBe(historyBefore);

    if (first.recent[0]) first.recent[0].content = "mutated";
    first.sources.push("mutated");
    const third = compileContinuity(record, SAMPLE_CAMPAIGN_ID, "char-aurion", history, "pilot");
    expect(third).toEqual(second);
    expect(third.sources).not.toContain("mutated");
    expect(history[0].content).toBe("I walk north.");
  });
});
