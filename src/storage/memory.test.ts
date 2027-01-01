import { describe, expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { createMemoryStore } from "./memory";

describe("saved world and stories", () => {
  it("keeps a world edit and a story after they are saved", async () => {
    const store = createMemoryStore();
    const world = await store.loadWorld();
    world.summary = "A changed coast.";
    await store.saveWorld(world);
    expect((await store.loadWorld()).summary).toBe("A changed coast.");

    await store.saveStory({
      id: "story-1",
      character_id: "char-aurion",
      character_slug: "aurion",
      character_name: "Aurion",
      place_id: "place-emberhold",
      updated_at: "2027-01-01T00:00:00.000Z",
    });
    await store.saveMessages("story-1", [
      { id: "msg-1", role: "narrator", content: "Emberhold waits.", action_mode: null },
    ]);

    expect((await store.listStories())[0]?.character_name).toBe("Aurion");
    expect((await store.listMessages("story-1"))[0]?.content).toBe("Emberhold waits.");
  });

  it("starts from the sample world when nothing has been saved", async () => {
    const store = createMemoryStore(createSampleWorld());
    expect((await store.loadWorld()).name).toBe("The Ember Coast");
  });
});
