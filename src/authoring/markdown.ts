import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getType } from "@/world/lookup";
import type { World } from "@/world/types";
import type { StoryPackage } from "./types";

function longtextKeys(world: World, typeId: string): string[] {
  return (getType(world, typeId)?.fields ?? [])
    .filter((field) => field.kind === "longtext")
    .map((field) => field.key);
}

export function packageMarkdownFiles(pkg: StoryPackage): Record<string, string> {
  const files: Record<string, string> = {
    "STORY.md": renderStoryMarkdown(pkg),
    "world/summary.md": pkg.world.summary,
    "gm/instructions.md": pkg.narratorInstructions,
  };
  for (const file of pkg.world.files) {
    for (const key of longtextKeys(pkg.world, file.typeId)) {
      const value = file.values[key];
      if (typeof value === "string") {
        files[`world/files/${file.id}/${key}.md`] = value;
      }
    }
  }
  return files;
}

export function renderStoryMarkdown(pkg: StoryPackage): string {
  const lines = [
    `# ${pkg.world.name}`,
    "",
    pkg.story.premise || pkg.world.summary,
    "",
    `- Genre: ${pkg.story.genre || "(none)"}`,
    `- Tone: ${pkg.story.tone || "(none)"}`,
    `- Player character: ${pkg.story.start.playerCharacterId}`,
    `- Starting place: ${pkg.story.start.locationId ?? "(character home)"}`,
    "",
    "## World lore",
    "",
    pkg.world.summary,
    "",
    "## Files",
    "",
  ];
  for (const file of pkg.world.files) {
    const type = getType(pkg.world, file.typeId);
    lines.push(`- ${file.name} (\`${file.id}\`, ${type?.name ?? file.typeId})`);
  }
  if (pkg.story.start.knowledge.length) {
    lines.push("", "## Knowledge and secrets", "");
    for (const record of pkg.story.start.knowledge) {
      lines.push(`- ${record.holderId}: ${record.statement} (${record.visibility}${record.believedTrue ? "" : ", believed false"})`);
    }
  }
  if (pkg.story.factionIds.length) {
    lines.push("", "## Factions", "");
    for (const id of pkg.story.factionIds) lines.push(`- ${id}`);
  }
  lines.push("");
  return lines.join("\n");
}

export async function writePackageDirectory(dir: string, pkg: StoryPackage): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(path.join(dir, "story.json"), `${JSON.stringify(pkg, null, 2)}\n`, { mode: 0o600 });
  for (const [rel, text] of Object.entries(packageMarkdownFiles(pkg))) {
    const target = path.join(dir, rel);
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await writeFile(target, text, { mode: 0o600 });
  }
}

async function readIfPresent(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function readPackagePath(source: string): Promise<unknown> {
  const statPath = path.resolve(source);
  let raw: string;
  try {
    raw = await readFile(statPath, "utf8");
    return JSON.parse(raw) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EISDIR" && (error as NodeJS.ErrnoException).code !== "ENOENT") {
      if (error instanceof SyntaxError) throw new Error(`Story package is not valid JSON: ${statPath}`);
    }
  }

  const dir = statPath;
  const jsonPath = path.join(dir, "story.json");
  const jsonText = await readIfPresent(jsonPath);
  if (jsonText === null) {
    throw new Error(`No story.json found at ${dir}. Pass a story package JSON file or an export directory.`);
  }
  const pkg = JSON.parse(jsonText) as StoryPackage;
  const summary = await readIfPresent(path.join(dir, "world/summary.md"));
  if (summary !== null && pkg.world) pkg.world.summary = summary;
  const instructions = await readIfPresent(path.join(dir, "gm/instructions.md"));
  if (instructions !== null) pkg.narratorInstructions = instructions;
  const filesRoot = path.join(dir, "world/files");
  try {
    const ids = await readdir(filesRoot);
    for (const id of ids) {
      const file = pkg.world?.files.find((item) => item.id === id);
      if (!file) continue;
      for (const key of longtextKeys(pkg.world, file.typeId)) {
        const text = await readIfPresent(path.join(filesRoot, id, `${key}.md`));
        if (text !== null) file.values[key] = text;
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return pkg;
}
