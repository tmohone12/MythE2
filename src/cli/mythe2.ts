#!/usr/bin/env npx tsx
import { resolve } from "node:path";
import {
  exportStory,
  getRecord,
  getStory,
  importStory,
  initStory,
  issuesFromError,
  listRecords,
  resolveVaultPath,
  startCampaign,
  validateStory,
} from "@/authoring/core";
import { formatIssues } from "@/authoring/issues";
import { isTemplateName } from "@/authoring/template";
import { AuthoringError } from "@/authoring/types";

interface Args {
  vault: string;
  json: boolean;
  command: string;
  rest: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): Args {
  const flags: Record<string, string | boolean> = {};
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (item === "--json") flags.json = true;
    else if (item === "--vault" || item === "--out" || item === "--template" || item === "--type" || item === "--id" || item === "--character") {
      flags[item.slice(2)] = argv[++i] ?? "";
    } else if (item.startsWith("--")) {
      flags[item.slice(2)] = true;
    } else rest.push(item);
  }
  return {
    vault: resolveVaultPath(typeof flags.vault === "string" ? flags.vault : undefined),
    json: Boolean(flags.json),
    command: rest[0] ?? "help",
    rest: rest.slice(1),
    flags,
  };
}

function print(json: boolean, value: unknown, text: string) {
  if (json) process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
  else process.stdout.write(`${text}\n`);
}

function help(): string {
  return `MythE2 story builder

Usage:
  mythe2 [--vault PATH] [--json] <command>

Commands:
  init [--template blank|ember|example]   Create a story in an empty vault
  validate [PATH]                        Dry-run the vault or a package
  import PATH                            Import a JSON package or export directory
  export [--out DIR]                     Print or write the current story package
  list [--type TYPE_ID]                  List world files
  show ID                                Show one world file
  start [--id ID] [--character ID]       Start a campaign from the story
  get                                    Show the current story package

The vault defaults to MYTHE2_DATA_DIR or .mythe2.`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  try {
    switch (args.command) {
      case "help":
      case "--help":
        print(args.json, { help: help() }, help());
        return;
      case "init": {
        const template = typeof args.flags.template === "string" ? args.flags.template : "blank";
        if (!isTemplateName(template)) throw new AuthoringError("Unknown template.", [{ path: "template", message: "Unknown template.", hint: "Use blank, ember, or example." }]);
        const story = await initStory(args.vault, template);
        print(args.json, story, `Initialized ${story.world.name} in ${args.vault}\nPlayer: ${story.story.start.playerCharacterId}\nStart: ${story.story.start.locationId ?? "character home"}`);
        return;
      }
      case "validate": {
        const target = args.rest[0];
        const result = target
          ? await validateStory(args.vault, await (await import("@/authoring/markdown")).readPackagePath(resolve(target)))
          : await validateStory(args.vault);
        print(args.json, result, result.ok ? "The story is valid." : formatIssues(result.issues));
        if (!result.ok) process.exitCode = 1;
        return;
      }
      case "import": {
        const target = args.rest[0];
        if (!target) throw new Error("import needs a JSON file or export directory.");
        const result = await importStory(args.vault, resolve(target));
        print(args.json, result, result.unchanged ? `Already imported ${result.story.world.name}. No changes.` : `Imported ${result.story.world.name} into ${args.vault}`);
        return;
      }
      case "export": {
        const outDir = typeof args.flags.out === "string" ? resolve(args.flags.out) : undefined;
        const story = await exportStory(args.vault, outDir);
        print(args.json || !outDir, story, outDir ? `Exported ${story.world.name} to ${outDir}` : JSON.stringify(story, null, 2));
        return;
      }
      case "list": {
        const typeId = typeof args.flags.type === "string" ? args.flags.type : undefined;
        const listed = await listRecords(args.vault, { typeId });
        const text = listed.files.map((file) => `${file.id}\t${file.typeId}\t${file.name}`).join("\n") || "(no files)";
        print(args.json, listed, text);
        return;
      }
      case "show":
      case "get": {
        if (args.command === "get" || !args.rest[0]) {
          const story = await getStory(args.vault);
          print(true, story, JSON.stringify(story, null, 2));
          return;
        }
        const file = await getRecord(args.vault, args.rest[0]);
        print(args.json, file, `${file.name} (${file.id})\nType: ${file.typeId}\n${JSON.stringify(file.values, null, 2)}`);
        return;
      }
      case "start": {
        const started = await startCampaign(args.vault, {
          id: typeof args.flags.id === "string" ? args.flags.id : undefined,
          characterId: typeof args.flags.character === "string" ? args.flags.character : undefined,
        });
        print(args.json, started, `Started campaign ${started.id} as ${started.characterId}${started.placeId ? ` at ${started.placeId}` : ""}`);
        return;
      }
      default:
        throw new Error(`Unknown command "${args.command}".\n\n${help()}`);
    }
  } catch (error) {
    const issues = issuesFromError(error);
    if (args.json) process.stderr.write(`${JSON.stringify({ ok: false, issues }, null, 2)}\n`);
    else process.stderr.write(`${error instanceof Error ? error.message : "Command failed."}\n${formatIssues(issues)}\n`);
    process.exitCode = 1;
  }
}

void main();
