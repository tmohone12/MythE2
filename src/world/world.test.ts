import { describe, expect, it } from "vitest";
import { TYPE_CHARACTER, TYPE_CULTURE } from "./builtins";
import { createFile, createType, deleteFile, updateFile } from "./ops";
import { characterPage } from "./resolve";
import { createSampleWorld } from "./seed";
import { getFileBySlug } from "./lookup";
import { WorldError } from "./validate";

describe("sample world", () => {
  it("seeds Aurion with shared race, culture, and gods", () => {
    const world = createSampleWorld();
    const aurion = getFileBySlug(world, "aurion");
    expect(aurion).toBeTruthy();
    const page = characterPage(world, aurion!);
    expect(page.bio.length).toBeGreaterThan(20);
    expect(page.appearance.length).toBeGreaterThan(20);
    const culture = page.definitions.find((group) => group.fieldKey === "culture");
    expect(culture?.files[0]?.name).toBe("High Valyrian");
    expect(culture?.files[0]?.explanation).toContain("Dragonblooded Valyrian");
    const race = page.definitions.find((group) => group.fieldKey === "race");
    expect(race?.files[0]?.name).toBe("Valyrian");
    expect(race?.files[0]?.explanation.length).toBeGreaterThan(20);
    const bloodline = page.definitions.find((group) => group.fieldKey === "bloodlines");
    expect(bloodline?.files[0]?.name).toBe("Dragonblood");
    expect(bloodline?.files[0]?.explanation).toContain("dragon affinity");
    expect(aurion?.values.socialRank).toBe("Heir of House Vael");
    const gods = page.definitions.find((group) => group.fieldKey === "gods");
    expect(gods?.files[0]?.name).toBe("Vhael the Unbound Flame");
  });

  it("does not store culture text on the character", () => {
    const world = createSampleWorld();
    const aurion = getFileBySlug(world, "aurion")!;
    expect(aurion.values.culture).toBe("culture-high-valyrian");
    expect(JSON.stringify(aurion.values)).not.toContain("Dragonblooded Valyrian");
    expect(aurion.values.bloodlines).toEqual(["bloodline-dragonblood"]);
    expect(JSON.stringify(aurion.values)).not.toContain("high dragon affinity");
  });
});

describe("shared definitions", () => {
  it("updates every character when the shared culture changes", () => {
    const world = createSampleWorld();
    const culture = getFileBySlug(world, "high-valyrian")!;
    const { world: next } = updateFile(world, culture.id, {
      name: culture.name,
      values: {
        ...culture.values,
        explanation:
          "High Valyrian is a Dragonblooded Valyrian culture, rewritten so every heir sees the new wording.",
      },
    });
    const aurion = characterPage(next, getFileBySlug(next, "aurion")!);
    const lysara = characterPage(next, getFileBySlug(next, "lysara")!);
    const expected =
      "High Valyrian is a Dragonblooded Valyrian culture, rewritten so every heir sees the new wording.";
    expect(aurion.definitions.find((group) => group.fieldKey === "culture")?.files[0]?.explanation).toBe(
      expected,
    );
    expect(lysara.definitions.find((group) => group.fieldKey === "culture")?.files[0]?.explanation).toBe(
      expected,
    );
  });
});

describe("typed files", () => {
  it("creates a custom type with a reference field and a file of that type", () => {
    let world = createSampleWorld();
    const createdType = createType(world, {
      name: "Guild",
      fields: [
        { label: "Explanation", kind: "longtext", required: true, role: "explanation" },
        { label: "Seat", kind: "reference", targetTypeId: "type-place" },
      ],
    });
    world = createdType.world;
    const createdFile = createFile(world, {
      typeId: createdType.type.id,
      name: "Harbor Guild",
      values: {
        explanation: "The guild that keeps the Glass Harbor Compact.",
        seat: "place-harbor",
      },
    });
    world = createdFile.world;
    expect(createdFile.file.slug).toBe("harbor-guild");
    expect(createdFile.file.values.seat).toBe("place-harbor");
  });

  it("refuses a reference to the wrong type", () => {
    const world = createSampleWorld();
    expect(() =>
      createFile(world, {
        typeId: TYPE_CHARACTER,
        name: "Broken",
        values: {
          bio: "A test character.",
          appearance: "None.",
          race: "culture-high-valyrian",
          culture: "culture-high-valyrian",
          gods: [],
          home: null,
        },
      }),
    ).toThrow(WorldError);
  });

  it("refuses to delete a definition that characters still use", () => {
    const world = createSampleWorld();
    expect(() => deleteFile(world, "culture-high-valyrian")).toThrow(/Aurion/);
  });

  it("lets a builder add a new culture and point a character at it", () => {
    let world = createSampleWorld();
    const created = createFile(world, {
      typeId: TYPE_CULTURE,
      name: "Ash Marches",
      values: { explanation: "A border culture of ash farmers and watchfires." },
    });
    world = created.world;
    const aurion = getFileBySlug(world, "aurion")!;
    const updated = updateFile(world, aurion.id, {
      name: aurion.name,
      values: { ...aurion.values, culture: created.file.id },
    });
    const page = characterPage(updated.world, getFileBySlug(updated.world, "aurion")!);
    expect(page.definitions.find((group) => group.fieldKey === "culture")?.files[0]?.name).toBe(
      "Ash Marches",
    );
  });
});
