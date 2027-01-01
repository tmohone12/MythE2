import { expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { buildArchive } from "./archive";
import { stageChanges, startScene } from "./journal";

const actor = "char-aurion";
const initial = startScene(createSampleWorld(), "demo", actor, null);
const messages = Array.from({length:6}, (_, i) => ({
  role:"narrator" as const, id:`r${i}`, content:`scene ${i} ` + "x".repeat(6200), action_mode:null,
}));
const journal = messages.map(m => stageChanges(initial, m.id, actor, []).entry);

it("groups completed chapters into arcs while retaining the current turn", () => {
  const result = buildArchive("demo", actor, journal, messages);
  expect(result.arcs.map(a => a.endings.map(e=>e.id))).toEqual([["r0","r1","r2","r3"],["r4"]]);
  expect(result.current).toEqual(messages.slice(-1));
  expect(result.archived).toEqual(messages.slice(0,-1));
});

it("rejects another campaign or actor before selecting archived prose", () => {
  expect(() => buildArchive("other", actor, journal, messages)).toThrow(/scope/);
  expect(() => buildArchive("demo", "char-lysara", journal, messages)).toThrow(/scope/);
});
