import { describe, expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import type { FileType, World, WorldFile } from "@/world/types";
import {
  readWorldFiles,
  writeWorldFiles,
  type WorldIO,
} from "./world-files";

const MANIFEST = "world/world.json";
const SUMMARY = "world/summary.md";

interface RawFileEntry {
  id: string;
  slug: string;
  typeId: string;
  name: string;
  values: Record<string, unknown>;
  markdown: Record<string, string>;
}

interface RawType {
  id: string;
  slug: string;
  name: string;
  builtIn: boolean;
  designation: string | null;
  fields: Array<Record<string, unknown>>;
}

interface RawManifest {
  format: string;
  version: number;
  id: string;
  name: string;
  summary: string;
  types: RawType[];
  files: RawFileEntry[];
}

interface MemoryIO extends WorldIO {
  files: Map<string, string>;
  reads: string[];
}

function memoryIO(initial: Record<string, string> = {}): MemoryIO {
  const files = new Map(Object.entries(initial));
  const reads: string[] = [];
  return {
    files,
    reads,
    async read(path) {
      reads.push(path);
      return files.has(path) ? files.get(path)! : null;
    },
    write(path, text) {
      files.set(path, text);
    },
  };
}

function manifestOf(io: MemoryIO): RawManifest {
  return JSON.parse(io.files.get(MANIFEST) ?? "null") as RawManifest;
}

function sampleWith(mutate: (world: World) => void): World {
  const world = createSampleWorld();
  mutate(world);
  return world;
}

function customWorld(): World {
  const types: FileType[] = [
    {
      id: "type-place",
      slug: "place",
      name: "Place",
      builtIn: true,
      designation: "place",
      fields: [
        {
          key: "explanation",
          label: "Description",
          kind: "longtext",
          role: "explanation",
          required: true,
        },
      ],
    },
    {
      id: "type-faction",
      slug: "faction",
      name: "Faction",
      builtIn: false,
      designation: null,
      fields: [
        { key: "history", label: "History", kind: "longtext", role: "explanation" },
        { key: "motto", label: "Motto", kind: "text" },
        { key: "members", label: "Members", kind: "number", required: false },
        {
          key: "seat",
          label: "Seat",
          kind: "reference",
          targetTypeId: "type-place",
          required: true,
        },
        {
          key: "rivals",
          label: "Rivals",
          kind: "referenceList",
          targetTypeId: "type-faction",
        },
      ],
    },
  ];
  const files: WorldFile[] = [
    {
      id: "place-hall",
      slug: "hall",
      typeId: "type-place",
      name: "Hall",
      values: { explanation: "A long hall with a cold hearth." },
    },
    {
      id: "faction-red",
      slug: "red",
      typeId: "type-faction",
      name: "The Red",
      values: {
        history: "Founded before the river froze.",
        motto: "Hold the bridge.",
        members: 12,
        seat: "place-hall",
        rivals: ["faction-blue"],
      },
    },
    {
      id: "faction-blue",
      slug: "blue",
      typeId: "type-faction",
      name: "The Blue",
      values: {
        history: "",
        members: null,
        seat: "place-hall",
        rivals: [],
      },
    },
  ];
  return {
    id: "custom-world",
    name: "A Custom World",
    summary: "A short summary.\n\nWith a second paragraph.",
    types,
    files,
  };
}

describe("world file storage", () => {
  it("returns null when no manifest exists", async () => {
    const io = memoryIO({ "world/notes.md": "unrelated" });
    await expect(readWorldFiles(io)).resolves.toBeNull();
  });

  it("round-trips the sample world through JSON and Markdown files", async () => {
    const io = memoryIO();
    const world = createSampleWorld();
    const snapshot = structuredClone(world);

    writeWorldFiles(io, world);

    expect(world).toEqual(snapshot);
    expect(io.files.get(SUMMARY)).toBe(world.summary);
    const aurion = world.files.find((file) => file.id === "char-aurion")!;
    expect(io.files.get("world/files/char-aurion/bio.md")).toBe(aurion.values.bio);
    expect(io.files.get("world/files/char-aurion/appearance.md")).toBe(
      aurion.values.appearance,
    );
    const culture = world.files.find((file) => file.id === "culture-high-valyrian")!;
    expect(io.files.get("world/files/culture-high-valyrian/explanation.md")).toBe(
      culture.values.explanation,
    );
    const god = world.files.find((file) => file.id === "god-vhael")!;
    expect(io.files.get("world/files/god-vhael/explanation.md")).toBe(
      god.values.explanation,
    );

    const manifest = manifestOf(io);
    expect(manifest.id).toBe(world.id);
    expect(manifest.name).toBe(world.name);
    expect(manifest.summary).toBe(SUMMARY);
    expect(manifest.types).toEqual(world.types);
    expect(JSON.stringify(manifest)).not.toContain(world.summary);
    expect(JSON.stringify(manifest)).not.toContain(String(aurion.values.bio));
    const aurionEntry = manifest.files.find((file) => file.id === "char-aurion")!;
    expect(aurionEntry.values.bio).toBeUndefined();
    expect(aurionEntry.values.appearance).toBeUndefined();
    expect(aurionEntry.values.race).toBe("race-valyrian");
    expect(aurionEntry.markdown).toMatchObject({
      bio: "world/files/char-aurion/bio.md",
      appearance: "world/files/char-aurion/appearance.md",
      persona: "world/files/char-aurion/persona.md",
      secrets: "world/files/char-aurion/secrets.md",
    });

    const loaded = await readWorldFiles(io);
    expect(loaded).toEqual(world);
  });

  it("round-trips custom types, optional fields, and empty/null values exactly", async () => {
    const io = memoryIO();
    const world = customWorld();

    writeWorldFiles(io, world);

    expect(io.files.get("world/files/faction-blue/history.md")).toBe("");
    expect(io.files.get("world/files/faction-red/motto.md")).toBeUndefined();
    const loaded = await readWorldFiles(io);
    expect(loaded).toEqual(world);
    expect(loaded?.types[1].fields[0]).not.toHaveProperty("required");
    expect(loaded?.files[2].values).not.toHaveProperty("motto");
    expect(loaded?.files[2].values.members).toBeNull();
  });

  it("reflects direct Markdown edits for summary, NPC bios, cultures, religions, and lore", async () => {
    const io = memoryIO();
    writeWorldFiles(io, createSampleWorld());

    io.files.set(SUMMARY, "An edited world summary.\n");
    io.files.set("world/files/char-aurion/bio.md", "Edited bio.\nSecond line.");
    io.files.set("world/files/culture-cliff-clans/explanation.md", "Edited culture lore.");
    io.files.set("world/files/god-witness/explanation.md", "Edited religion lore.");
    io.files.set("world/files/place-harbor/explanation.md", "Edited place lore.");

    const loaded = await readWorldFiles(io);
    expect(loaded?.summary).toBe("An edited world summary.\n");
    expect(loaded?.files.find((file) => file.id === "char-aurion")?.values.bio).toBe(
      "Edited bio.\nSecond line.",
    );
    expect(
      loaded?.files.find((file) => file.id === "culture-cliff-clans")?.values.explanation,
    ).toBe("Edited culture lore.");
    expect(
      loaded?.files.find((file) => file.id === "god-witness")?.values.explanation,
    ).toBe("Edited religion lore.");
    expect(
      loaded?.files.find((file) => file.id === "place-harbor")?.values.explanation,
    ).toBe("Edited place lore.");
    expect(
      loaded?.files.find((file) => file.id === "char-aurion")?.values.race,
    ).toBe("race-valyrian");
  });

  it("preserves unrelated files", async () => {
    const io = memoryIO({
      "world/notes.md": "keep me",
      "world/files/char-aurion/notes.txt": "also keep me",
      "elsewhere/data.json": "{\"keep\":true}",
    });
    writeWorldFiles(io, createSampleWorld());
    expect(io.files.get("world/notes.md")).toBe("keep me");
    expect(io.files.get("world/files/char-aurion/notes.txt")).toBe("also keep me");
    expect(io.files.get("elsewhere/data.json")).toBe("{\"keep\":true}");
    expect(io.files.has(MANIFEST)).toBe(true);
  });

  it("prevents path traversal through file ids and field keys", async () => {
    const idWorld = sampleWith((world) => {
      world.files[0].id = "../escape";
    });
    const idIO = memoryIO({ "keep.txt": "safe" });
    expect(() => writeWorldFiles(idIO, idWorld)).toThrow();
    expect([...idIO.files.keys()]).toEqual(["keep.txt"]);

    const fieldWorld = customWorld();
    fieldWorld.types[1].fields[1].key = "../motto";
    const fieldIO = memoryIO();
    expect(() => writeWorldFiles(fieldIO, fieldWorld)).toThrow();
    expect(fieldIO.files.size).toBe(0);

    const backslashWorld = sampleWith((world) => {
      world.files[0].id = "..\\escape";
    });
    expect(() => writeWorldFiles(memoryIO(), backslashWorld)).toThrow();
  });

  it("rejects a manifest path that escapes or does not match the expected layout", async () => {
    const io = memoryIO();
    writeWorldFiles(io, createSampleWorld());
    const manifest = manifestOf(io);
    const aurion = manifest.files.find((file) => file.id === "char-aurion")!;
    aurion.markdown.bio = "../secret.md";
    io.files.set(MANIFEST, JSON.stringify(manifest));
    await expect(readWorldFiles(io)).rejects.toThrow();

    const second = memoryIO();
    writeWorldFiles(second, createSampleWorld());
    const evilIdManifest = manifestOf(second);
    evilIdManifest.files[0].id = "../escape";
    second.files.set(MANIFEST, JSON.stringify(evilIdManifest));
    await expect(readWorldFiles(second)).rejects.toThrow();
  });

  it("rejects missing Markdown files", async () => {
    const noSummary = memoryIO();
    writeWorldFiles(noSummary, createSampleWorld());
    noSummary.files.delete(SUMMARY);
    await expect(readWorldFiles(noSummary)).rejects.toThrow(/summary/i);

    const noBio = memoryIO();
    writeWorldFiles(noBio, createSampleWorld());
    noBio.files.delete("world/files/char-aurion/bio.md");
    await expect(readWorldFiles(noBio)).rejects.toThrow(/char-aurion\/bio\.md/);
  });

  it("rejects malformed manifests and schemas", async () => {
    const invalidJson = memoryIO({ [MANIFEST]: "{not json" });
    await expect(readWorldFiles(invalidJson)).rejects.toThrow(/manifest/i);

    const wrongFormat = memoryIO();
    writeWorldFiles(wrongFormat, createSampleWorld());
    const wrongFormatManifest = manifestOf(wrongFormat);
    wrongFormatManifest.format = "something-else";
    wrongFormat.files.set(MANIFEST, JSON.stringify(wrongFormatManifest));
    await expect(readWorldFiles(wrongFormat)).rejects.toThrow();

    const badKind = memoryIO();
    writeWorldFiles(badKind, createSampleWorld());
    const badKindManifest = manifestOf(badKind);
    badKindManifest.types[0].fields[0].kind = "html";
    badKind.files.set(MANIFEST, JSON.stringify(badKindManifest));
    await expect(readWorldFiles(badKind)).rejects.toThrow();

    const longtextInJson = memoryIO();
    writeWorldFiles(longtextInJson, createSampleWorld());
    const longtextManifest = manifestOf(longtextInJson);
    longtextManifest.files.find((file) => file.id === "char-aurion")!.values.bio =
      "should live in markdown";
    longtextInJson.files.set(MANIFEST, JSON.stringify(longtextManifest));
    await expect(readWorldFiles(longtextInJson)).rejects.toThrow();

    const badPathKey = memoryIO();
    writeWorldFiles(badPathKey, createSampleWorld());
    const badPathManifest = manifestOf(badPathKey);
    badPathManifest.files.find((file) => file.id === "char-aurion")!.markdown.race =
      "world/files/char-aurion/race.md";
    badPathKey.files.set(MANIFEST, JSON.stringify(badPathManifest));
    await expect(readWorldFiles(badPathKey)).rejects.toThrow();

    const badFields = memoryIO();
    writeWorldFiles(badFields, createSampleWorld());
    const badFieldsManifest = manifestOf(badFields);
    badFieldsManifest.types = "nope" as unknown as RawType[];
    badFields.files.set(MANIFEST, JSON.stringify(badFieldsManifest));
    await expect(readWorldFiles(badFields)).rejects.toThrow();
  });

  it("rejects duplicate ids and duplicate field keys on write and read", async () => {
    const duplicateFile = sampleWith((world) => {
      world.files.push(structuredClone(world.files[0]));
    });
    expect(() => writeWorldFiles(memoryIO(), duplicateFile)).toThrow(/duplicate/i);

    const duplicateType = sampleWith((world) => {
      world.types.push(structuredClone(world.types[0]));
    });
    expect(() => writeWorldFiles(memoryIO(), duplicateType)).toThrow(/duplicate/i);

    const duplicateField = customWorld();
    duplicateField.types[1].fields.push({
      key: "motto",
      label: "Another motto",
      kind: "text",
    });
    expect(() => writeWorldFiles(memoryIO(), duplicateField)).toThrow(/duplicate/i);

    const readIO = memoryIO();
    writeWorldFiles(readIO, createSampleWorld());
    const manifest = manifestOf(readIO);
    manifest.files.push(structuredClone(manifest.files[0]));
    readIO.files.set(MANIFEST, JSON.stringify(manifest));
    await expect(readWorldFiles(readIO)).rejects.toThrow(/duplicate/i);

    const readTypeIO = memoryIO();
    writeWorldFiles(readTypeIO, createSampleWorld());
    const typeManifest = manifestOf(readTypeIO);
    typeManifest.types.push(structuredClone(typeManifest.types[0]));
    readTypeIO.files.set(MANIFEST, JSON.stringify(typeManifest));
    await expect(readWorldFiles(readTypeIO)).rejects.toThrow(/duplicate/i);
  });

  it("rejects dangling, wrong-type, and self references on write", async () => {
    const dangling = sampleWith((world) => {
      const aurion = world.files.find((file) => file.id === "char-aurion")!;
      aurion.values.race = "race-missing";
    });
    expect(() => writeWorldFiles(memoryIO(), dangling)).toThrow(/race/i);

    const wrongType = sampleWith((world) => {
      const aurion = world.files.find((file) => file.id === "char-aurion")!;
      aurion.values.race = "place-coast";
    });
    expect(() => writeWorldFiles(memoryIO(), wrongType)).toThrow(/race/i);

    const danglingList = sampleWith((world) => {
      const aurion = world.files.find((file) => file.id === "char-aurion")!;
      aurion.values.gods = ["god-vhael", "god-missing"];
    });
    expect(() => writeWorldFiles(memoryIO(), danglingList)).toThrow(/gods/i);

    const selfRef = sampleWith((world) => {
      const coast = world.files.find((file) => file.id === "place-coast")!;
      coast.values.parent = "place-coast";
    });
    expect(() => writeWorldFiles(memoryIO(), selfRef)).toThrow();

    const cycle = sampleWith((world) => {
      const coast = world.files.find((file) => file.id === "place-coast")!;
      coast.values.parent = "place-emberhold";
    });
    expect(() => writeWorldFiles(memoryIO(), cycle)).toThrow(/cycle|within itself/i);
  });

  it("loads an older world whose places have no kind field", async () => {
    const io = memoryIO();
    const world = createSampleWorld();
    const placeType = world.types.find((type) => type.id === "type-place")!;
    placeType.fields = placeType.fields.filter((field) => field.key !== "kind");
    for (const file of world.files) {
      if (file.typeId === "type-place") delete file.values.kind;
    }
    writeWorldFiles(io, world);
    const loaded = await readWorldFiles(io);
    expect(loaded?.files.find((file) => file.id === "place-emberhold")?.values.parent).toBe("place-coast");
    expect(loaded?.types.find((type) => type.id === "type-place")?.fields.some((field) => field.key === "kind")).toBe(false);
  });

  it("rejects dangling and wrong-type references found in a manifest", async () => {
    const danglingIO = memoryIO();
    writeWorldFiles(danglingIO, createSampleWorld());
    const danglingManifest = manifestOf(danglingIO);
    danglingManifest.files.find((file) => file.id === "char-aurion")!.values.race =
      "race-missing";
    danglingIO.files.set(MANIFEST, JSON.stringify(danglingManifest));
    await expect(readWorldFiles(danglingIO)).rejects.toThrow(/race/i);

    const wrongIO = memoryIO();
    writeWorldFiles(wrongIO, createSampleWorld());
    const wrongManifest = manifestOf(wrongIO);
    wrongManifest.files.find((file) => file.id === "char-aurion")!.values.race =
      "place-coast";
    wrongIO.files.set(MANIFEST, JSON.stringify(wrongManifest));
    await expect(readWorldFiles(wrongIO)).rejects.toThrow(/race/i);
  });
});
