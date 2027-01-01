import { describe, expect, it } from "vitest";
import { EXAMPLE_STORY } from "@/authoring/example";
import { validateStoryPackage } from "@/authoring/validate";
import { TYPE_PLACE } from "./builtins";
import { createFile, updateFile } from "./ops";
import {
  ensurePlaceFields,
  formatPlacePath,
  nearbyPlaceNames,
  parentPickerOptions,
  placeCycleIds,
  placePathLabel,
  placeTree,
  worldPlaceLookup,
} from "./places";
import { createSampleWorld } from "./seed";
import { WorldError } from "./validate";
import type { World } from "./types";

function olderPlaces(): World {
  const world = structuredClone(EXAMPLE_STORY.world);
  const placeType = world.types.find((type) => type.id === TYPE_PLACE);
  if (!placeType) throw new Error("missing place type");
  placeType.fields = placeType.fields.filter((field) => field.key !== "kind");
  for (const file of world.files) {
    if (file.typeId === TYPE_PLACE) delete file.values.kind;
  }
  return world;
}

describe("nested places", () => {
  it("builds a compact path and nearby names for the sample nest", () => {
    const world = createSampleWorld();
    expect(placePathLabel(worldPlaceLookup(world), "place-emberhold-hall")).toBe(
      "The High Hall, in Emberhold, The Ember Coast",
    );
    expect(nearbyPlaceNames(world, "place-emberhold")).toEqual([
      "The Ember Coast",
      "The High Hall",
      "Highcairn",
      "The Glass Harbor",
    ]);
    expect(formatPlacePath([
      { id: "room", name: "Throne Room", parentId: "keep", kind: "room" },
      { id: "keep", name: "Red Keep", parentId: "city", kind: "building" },
      { id: "city", name: "King's Landing", parentId: "crown", kind: "city" },
      { id: "crown", name: "Crownlands", parentId: "west", kind: "region" },
      { id: "west", name: "Westeros", parentId: null, kind: "realm" },
    ])).toBe("Throne Room, in Red Keep, King's Landing, Crownlands, Westeros");
  });

  it("shows places as an indented tree and keeps descendants out of the parent picker", () => {
    const world = createSampleWorld();
    const names = placeTree(world).flatMap(function walk(node): string[] {
      return [node.file.name, ...node.children.flatMap(walk)];
    });
    expect(names[0]).toBe("The Ember Coast");
    expect(names).toContain("The High Hall");
    const picker = parentPickerOptions(world, "place-emberhold").map((item) => item.id);
    expect(picker).toContain("place-coast");
    expect(picker).not.toContain("place-emberhold");
    expect(picker).not.toContain("place-emberhold-hall");
  });

  it("rejects a parent cycle and still loads an older world without kind", () => {
    const world = createSampleWorld();
    expect(() =>
      updateFile(world, "place-coast", {
        name: "The Ember Coast",
        values: { ...world.files.find((file) => file.id === "place-coast")!.values, parent: "place-emberhold-hall" },
      }),
    ).toThrow(WorldError);

    const older = olderPlaces();
    const upgraded = ensurePlaceFields(older);
    expect(upgraded.types.find((type) => type.id === TYPE_PLACE)?.fields.some((field) => field.key === "kind")).toBe(true);
    expect(validateStoryPackage({ ...EXAMPLE_STORY, world: older }).ok).toBe(true);

    const cyclic = structuredClone(EXAMPLE_STORY);
    const harbor = cyclic.world.files.find((file) => file.id === "place-harbor")!;
    const archive = cyclic.world.files.find((file) => file.id === "place-archive")!;
    harbor.values.parent = "place-archive";
    archive.values.parent = "place-harbor";
    const result = validateStoryPackage(cyclic);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => /cycle/i.test(issue.message))).toBe(true);
    expect(placeCycleIds(cyclic.world).length).toBeGreaterThan(0);
  });

  it("refuses an unknown place kind", () => {
    const world = createSampleWorld();
    expect(() =>
      createFile(world, {
        typeId: TYPE_PLACE,
        name: "Odd Shelf",
        values: { explanation: "A shelf.", parent: "place-emberhold", kind: "castle" },
      }),
    ).toThrow(/Kind/);
  });
});
