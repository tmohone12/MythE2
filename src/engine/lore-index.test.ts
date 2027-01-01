import { describe, expect, it } from "vitest";
import { createGM } from "./gm";
import { buildLoreIndex } from "./lore-index";
import { SAMPLE_CAMPAIGN_ID } from "./migrate";
import { emptyRecord } from "./record";
import type { Entity } from "./types";

function entity(record: ReturnType<typeof emptyRecord>, id: string): Entity {
  const found = record.snapshot.entities.find((item) => item.id === id);
  if (!found) throw new Error(`Missing sample entity ${id}`);
  return found;
}

describe("lore index", () => {
  it("indexes only supplied visible lore text and declared text fields for keywords", () => {
    const record = emptyRecord();
    const aurion = entity(record, "char-aurion");
    const house = entity(record, "house-vael");
    aurion.fields.internal = "hidden-index-token";
    const hidden: Entity = {
      ...structuredClone(aurion),
      id: "char-hidden",
      slug: "hidden",
      name: "Hidden",
      fields: { bio: "forbidden-token" },
      lore: "forbidden-token",
    };
    const snapshot = record.snapshot;
    snapshot.entities.push(hidden);

    const index = buildLoreIndex(snapshot, [aurion, house]);

    expect(index.has("char-aurion")).toBe(true);
    expect(index.has("char-hidden")).toBe(false);
    expect(index.ids()).toEqual(["char-aurion", "house-vael"]);
    expect(index.search("sheathed blade").map((hit) => hit.sourceId)).toContain("char-aurion");
    expect(index.search("The fire remembers.").find((hit) => hit.sourceId === "house-vael")?.text).toContain(
      "The fire remembers.",
    );
    expect(index.search("AURION").map((hit) => hit.sourceId)).toContain("char-aurion");
    expect(index.search("hidden-index-token")).toEqual([]);
    expect(index.search("forbidden-token")).toEqual([]);
    expect(index.search("").length).toBe(2);
  });

  it("follows declared typed references and reverse references only when targets are indexed", () => {
    const record = emptyRecord();
    const house = entity(record, "house-vael");
    const place = entity(record, "place-emberhold");
    const culture = entity(record, "culture-high-valyrian");
    house.fields.undeclaredRef = "place-coast";

    const index = buildLoreIndex(record.snapshot, [house, place, culture]);

    expect(index.referencesFrom("house-vael")).toEqual(["place-emberhold", "culture-high-valyrian"]);
    expect(index.referencesTo("place-emberhold")).toContain("house-vael");
    expect(index.referencesTo("culture-high-valyrian")).toContain("house-vael");
    expect(index.referencesFrom("house-vael")).not.toContain("place-coast");

    const partial = buildLoreIndex(record.snapshot, [house, culture]);
    expect(partial.referencesFrom("house-vael")).toEqual(["culture-high-valyrian"]);
    expect(partial.referencesTo("place-emberhold")).toEqual([]);
    expect(partial.has("place-emberhold")).toBe(false);
  });

  it("supports declared reference lists such as character gods", () => {
    const record = emptyRecord();
    const aurion = entity(record, "char-aurion");
    const god = entity(record, "god-vhael");

    const index = buildLoreIndex(record.snapshot, [aurion, god]);

    expect(index.referencesFrom("char-aurion")).toEqual(["god-vhael"]);
    expect(index.referencesTo("god-vhael")).toEqual(["char-aurion"]);
  });

  it("indexes visible markdown ID links and their backlinks while ignoring hidden or unknown targets", () => {
    const record = emptyRecord();
    const snapshot = structuredClone(record.snapshot);
    const house = snapshot.entities.find((item) => item.id === "house-vael")!;
    const harbor = snapshot.entities.find((item) => item.id === "place-harbor")!;
    const emberhold = snapshot.entities.find((item) => item.id === "place-emberhold")!;
    house.lore +=
      '\nSee [The Glass Harbor](place-harbor "port"), [Emberhold](<place-emberhold>), [private](char-not-visible), and [self](house-vael).\n![image](place-coast)';

    const index = buildLoreIndex(snapshot, [house, harbor, emberhold]);

    expect(index.linksFrom("house-vael")).toEqual([
      "place-harbor",
      "place-emberhold",
      "house-vael",
    ]);
    expect(index.linksTo("place-harbor")).toEqual(["house-vael"]);
    expect(index.backlinksTo("place-emberhold")).toContain("house-vael");
    expect(index.linksFrom("house-vael")).not.toContain("char-not-visible");
    expect(index.linksFrom("house-vael")).not.toContain("place-coast");
    expect(index.has("char-not-visible")).toBe(false);
  });

  it("also records markdown links inside declared text fields", () => {
    const record = emptyRecord();
    const snapshot = structuredClone(record.snapshot);
    const house = snapshot.entities.find((item) => item.id === "house-vael")!;
    const emberhold = snapshot.entities.find((item) => item.id === "place-emberhold")!;
    house.fields.motto = "Remember [Emberhold](place-emberhold).";

    const index = buildLoreIndex(snapshot, [house, emberhold]);

    expect(index.linksFrom("house-vael")).toEqual(["place-emberhold"]);
    expect(index.linksTo("place-emberhold")).toEqual(["house-vael"]);
  });

  it("traverses relationships in bounded, deterministic, cycle-safe order across references and links", () => {
    const record = emptyRecord();
    const snapshot = structuredClone(record.snapshot);
    const template = snapshot.entities.find((item) => item.id === "place-emberhold")!;
    const a: Entity = {
      ...structuredClone(template),
      id: "node-a",
      slug: "node-a",
      name: "Node A",
      fields: { explanation: "A", parent: "node-b" },
      lore: "[B](node-b) [hidden](node-hidden) [self](node-a)",
    };
    const b: Entity = {
      ...structuredClone(template),
      id: "node-b",
      slug: "node-b",
      name: "Node B",
      fields: { explanation: "B", parent: "node-c" },
      lore: "[A](node-a)",
    };
    const c: Entity = {
      ...structuredClone(template),
      id: "node-c",
      slug: "node-c",
      name: "Node C",
      fields: { explanation: "C", parent: "node-b" },
      lore: "",
    };
    snapshot.entities.push(a, b, c);

    const index = buildLoreIndex(snapshot, [a, b, c]);

    const traversed = index.traverseRelationships("node-a", { maxDepth: 10, maxNodes: 10 });
    expect(traversed.map((node) => node.id)).toEqual(["node-b", "node-c"]);
    expect(traversed.map((node) => node.depth)).toEqual([1, 2]);
    expect(traversed[0]).toMatchObject({ fromId: "node-a", edge: "reference", direction: "outgoing" });
    expect(index.traverseRelationships("node-a", { maxDepth: 1 }).map((node) => node.id)).toEqual(["node-b"]);
    expect(index.traverseRelationships("node-a", { maxDepth: 4, maxNodes: 1 }).map((node) => node.id)).toEqual([
      "node-b",
    ]);
    expect(index.traverseRelationships("node-a", { direction: "incoming", maxDepth: 1 }).map((node) => node.id)).toEqual([
      "node-b",
    ]);
    expect(index.traverseRelationships("node-hidden")).toEqual([]);
    expect(index.traverseRelationships("node-a", { includeReferences: false }).map((node) => node.id)).toEqual([
      "node-b",
    ]);
  });

  it("rejects non-string search input and returns copies of documents", () => {
    const record = emptyRecord();
    const aurion = entity(record, "char-aurion");
    const index = buildLoreIndex(record.snapshot, [aurion]);
    const doc = index.document("char-aurion")!;
    (doc.fields as Record<string, string>).bio = "mutated";
    (doc.links as string[]).push("place-harbor");
    expect(index.document("char-aurion")?.fields.bio).toContain("dragonblood heir");
    expect(index.document("char-aurion")?.links).toEqual([]);
    expect(index.search(null as unknown as string)).toEqual([]);
  });
});

describe("GM research with ephemeral lore index", () => {
  it("rebuilds lazily from the current visible scoped entities on each research call", () => {
    const record = emptyRecord();
    const actor = entity(record, "char-aurion");
    const gm = createGM(record, SAMPLE_CAMPAIGN_ID, actor.id);

    expect(gm.research("freshly-scribed-token")).toEqual([]);
    actor.lore += "\nfreshly-scribed-token";
    actor.fields.internal = "undeclared-hidden-token";
    record.snapshot.entities.push({
      ...structuredClone(actor),
      id: "char-other-campaign",
      layer: "campaign",
      campaignId: "campaign-other",
      slug: "other-secret",
      name: "Other Secret",
      fields: { bio: "other-campaign-token" },
      lore: "other-campaign-token",
    });

    expect(gm.research("freshly-scribed-token").map((hit) => hit.sourceId)).toContain(actor.id);
    expect(gm.research("undeclared-hidden-token")).toEqual([]);
    expect(gm.research("other-campaign-token")).toEqual([]);
  });
});
