import { describe, expect, it } from "vitest";
import { createSampleWorld } from "./seed";
import { listFactions, parseFaction, validateFactionWorld } from "./factions";
import { getFile } from "./lookup";

describe("faction records", () => {
  it("parses Ember Coast factions as typed records with holdings, rivals and pressures", () => {
    const world = createSampleWorld();
    validateFactionWorld(world);
    const factions = listFactions(world);
    expect(factions.map((item) => item.id)).toEqual(["faction-compact", "faction-vael"]);
    const compact = parseFaction(getFile(world, "faction-compact")!);
    const vael = parseFaction(getFile(world, "faction-vael")!);
    expect(compact.holdings).toEqual(["place-harbor"]);
    expect(compact.members).toEqual(["char-maera"]);
    expect(compact.rivals).toEqual(["faction-vael"]);
    expect(compact.pressure.kind).toBe("failed_harvest");
    expect(vael.pressure.kind).toBe("debt");
    expect(vael.members).toContain("char-lysara");
    expect(vael.lore).toContain("Emberhold");
  });
});
