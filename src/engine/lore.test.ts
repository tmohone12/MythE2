import { expect, it } from "vitest";
import { createGM } from "./gm";
import { emptyRecord } from "./record";
import { SAMPLE_CAMPAIGN_ID } from "./migrate";

it("research retrieves sourced lore by body text without returning undeclared fields or private knowledge", () => {
  const record = emptyRecord();
  const actor = record.snapshot.entities.find(item => item.id === "char-aurion")!;
  actor.fields.internal = "hidden-index";
  const gm = createGM(record, SAMPLE_CAMPAIGN_ID, actor.id);
  expect(gm.research("sheathed blade")[0]).toMatchObject({ sourceId: actor.id });
  expect(gm.research("The fire remembers.")[0]?.text).toContain("The fire remembers.");
  expect(gm.research("hidden-index")).toEqual([]);
  expect(JSON.stringify(gm.find("Aurion"))).not.toContain("hidden-index");
  expect(gm.research("promised to the Harbor Compact")).toEqual([]);
});
