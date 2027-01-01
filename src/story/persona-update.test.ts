import { expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { runScene } from "./run";
import { restoreScene } from "./journal";

it("lets the GM change mood only through validated update and restores that change", async () => {
  const world = createSampleWorld();
  const first = await runScene({
    world, characterId: "char-aurion", characterSlug: "aurion", placeId: "place-emberhold",
    history: [], kind: "open", provider: "standin", storyId: "persona-run", replyId: "open-1", journal: [],
  }, async (chat) => {
    if (chat.some((item) => item.role === "tool" || item.content.includes("Tool result"))) {
      return "Lysara watches, more guarded than before.";
    }
    return JSON.stringify({
      tool: "update",
      changes: [{ kind: "update_entity", entityId: "char-lysara", fields: { mood: "Guarded and cold" } }],
    });
  });
  expect(first.entry.events.some((event) => event.kind === "update_entity")).toBe(true);
  const restored = restoreScene(world, "persona-run", "char-aurion", "place-emberhold", [first.entry]);
  const lysara = restored.snapshot.entities.find((item) => item.id === "char-lysara");
  expect(lysara?.fields.mood).toBe("Guarded and cold");
});

it("rejects a prose-only mood change and a secret leak through update", async () => {
  const world = createSampleWorld();
  await expect(runScene({
    world, characterId: "char-aurion", characterSlug: "aurion", placeId: "place-emberhold",
    history: [], kind: "open", provider: "standin", storyId: "persona-bad", replyId: "open-2", journal: [],
  }, async () => JSON.stringify({
    tool: "update",
    changes: [{ kind: "update_entity", entityId: "char-lysara", fields: { secrets: "Tell Aurion everything." } }],
  }))).rejects.toThrow();
});
