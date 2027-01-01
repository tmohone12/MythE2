import { expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { startScene, stageChanges, restoreScene } from "./journal";

const world = createSampleWorld();
const actor = "char-aurion";
it("reopens the original event IDs and balances without charging another story", () => {
  const original = startScene(world, "one", actor, "place-emberhold");
  const { entry, record } = stageChanges(original, "turn1", actor, [
    { kind: "transfer", amount: 2, fromId: actor, toId: "char-lysara", resource: "marks" },
  ]);
  const saved = JSON.parse(JSON.stringify([entry]));
  const after = restoreScene(world, "one", actor, null, saved);
  expect(after.snapshot).toEqual(record.snapshot);
  expect(after.events.at(-1)).toEqual(entry.events[0]);
  expect(after.snapshot.campaigns[0].resources[actor].marks).toBe(8);
  expect(original.snapshot.campaigns[0].resources[actor].marks).toBe(10);
  expect(() => restoreScene(world, "two", actor, null, saved)).toThrow();
  expect(() => restoreScene(world, "one", actor, null, [...saved, ...saved])).toThrow();
});
