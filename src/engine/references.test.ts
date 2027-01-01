import { describe, expect, it } from "vitest";
import { EngineError } from "./types";
import { createSampleEngine, projectWorld } from "./migrate";
import { createMemoryEngineRepository } from "./memory";
import { SAMPLE_CAMPAIGN_ID } from "./migrate";
import { validateSnapshot } from "./validate";
import { getFileBySlug } from "@/world/lookup";

describe("reference integrity", () => {
  it("keeps sample characters pointing at canonical culture, race, and home records", () => {
    const snapshot = createSampleEngine();
    validateSnapshot(snapshot);
    const world = projectWorld(snapshot);
    const aurion = getFileBySlug(world, "aurion")!;
    expect(aurion.values.culture).toBe("culture-high-valyrian");
    expect(aurion.values.race).toBe("race-valyrian");
    expect(aurion.values.home).toBe("place-emberhold");
    expect(JSON.stringify(aurion.values)).not.toContain("Dragonblooded Valyrian");
    const culture = snapshot.entities.find((entity) => entity.id === "culture-high-valyrian");
    expect(culture?.lore).toContain("Dragonblooded Valyrian");
    expect(culture?.layer).toBe("world");
    expect(snapshot.campaigns[0]?.id).toBe(SAMPLE_CAMPAIGN_ID);
    expect(snapshot.scenes[0]?.locationId).toBe("place-emberhold");
  });

  it("refuses a change that points a character at a missing culture", async () => {
    const repo = createMemoryEngineRepository();
    await expect(
      repo.commitTurn({
        turnId: "turn-bad-ref",
        idempotencyKey: "bad-ref",
        campaignId: SAMPLE_CAMPAIGN_ID,
        changes: [
          {
            kind: "update_entity",
            entityId: "char-aurion",
            fields: { culture: "culture-missing" },
          },
        ],
      }),
    ).rejects.toBeInstanceOf(EngineError);

    const snapshot = createSampleEngine();
    const aurion = snapshot.entities.find((entity) => entity.id === "char-aurion")!;
    aurion.fields.culture = "culture-missing";
    expect(() => validateSnapshot(snapshot)).toThrow(EngineError);
  });
});
