import { expect, it } from "vitest";
import { emptyRecord } from "@/engine/record";
import { createGM } from "@/engine/gm";
import { sceneTools } from "./gm-tools";

it("separates resolution, selective reads and evidence and rejects extra identity arguments", () => {
  const record = emptyRecord();
  const gm = createGM(record, record.snapshot.campaigns[0].id, "char-aurion");
  const tools = sceneTools(gm, gm, [], []);
  expect(tools.invoke({ tool: "find", query: "lysara" })).toEqual([{ id: "char-lysara", name: "Lysara Vael" }]);
  expect(tools.invoke({ tool: "read", id: "char-lysara", fields: ["bio"] })).toMatchObject({ fields: { bio: expect.stringContaining("cousin") } });
  expect(() => tools.invoke({ tool: "research", query: "blade", actorId: "char-lysara" })).toThrow();
  expect(JSON.stringify(tools.invoke({ tool: "research", query: "blade" }))).not.toContain("know-lysara-promise");
  expect(tools.sources).toContain("char-lysara");
});
it("previews mechanics without granting the model permission to perform them", () => {
  const record = emptyRecord();
  const gm = createGM(record, record.snapshot.campaigns[0].id, "char-aurion");
  const approved = gm.run_rule("wait 1 day");
  const tools = sceneTools(gm, gm, approved, approved);
  expect(tools.invoke({ tool: "run_rule", text: "wait 2 days" })).toEqual({preview: gm.run_rule("wait 2 days")});
  expect(() => tools.invoke({ tool:"update", changes: gm.run_rule("wait 2 days") })).toThrow();
  expect(tools.invoke({ tool:"update", changes: approved })).toEqual({ approved });
  expect(record.snapshot.campaigns[0].calendarDay).toBe(1);
});
it("accepts a lasting character introduction through the native tool", () => {
  const record = emptyRecord();
  const gm = createGM(record, record.snapshot.campaigns[0].id, "char-aurion");
  const tools = sceneTools(gm, gm, [], [], ["char-aurion", "char-lysara"]);
  const result = tools.invoke({
    tool: "introduce_character",
    name: "Daenora",
    description: "A harbor scout.",
    appearance: "A salt-stained coat.",
    place: "Emberhold",
  }) as { approved: { kind: string; name: string; raceId: string; cultureId: string }[] };
  expect(result.approved[0].kind).toBe("create_character");
  expect(result.approved[0].name).toBe("Daenora");
  expect(result.approved[0].raceId).toBe("");
  expect(result.approved[0].cultureId).toBe("");
});
