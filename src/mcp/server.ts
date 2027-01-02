import { readFile } from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  createRecord,
  createRecordType,
  exportStory,
  getRecord,
  getStory,
  importStory,
  initStory,
  issuesFromError,
  listRecords,
  resolveVaultPath,
  searchRecords,
  startCampaign,
  updateRecord,
  updateStoryMeta,
  validateStory,
} from "@/authoring/core";
import { formatIssues } from "@/authoring/issues";
import { STORY_JSON_SCHEMA } from "@/authoring/schema";
import { isTemplateName } from "@/authoring/template";
import type { Designation, FieldValues } from "@/world/types";
import type { TypeFieldInput } from "@/world/ops";
import { resolveInsideRoot, resolveMcpPathRoot } from "./paths";

const fieldValues = z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string()), z.null()]));

function textResult(value: unknown, isError = false) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return { content: [{ type: "text" as const, text }], isError };
}

async function run<T>(fn: () => Promise<T>) {
  try {
    return textResult(await fn());
  } catch (error) {
    const issues = issuesFromError(error);
    return textResult({ ok: false, error: error instanceof Error ? error.message : "Authoring failed.", issues, help: formatIssues(issues) }, true);
  }
}

async function specMarkdown(): Promise<string> {
  const candidates = [
    path.resolve(process.cwd(), "docs/STORY_SPEC.md"),
    path.resolve(process.cwd(), "../docs/STORY_SPEC.md"),
  ];
  for (const file of candidates) {
    try {
      return await readFile(file, "utf8");
    } catch {
      // try next
    }
  }
  return "Read docs/STORY_SPEC.md in the MythE2 repository. The JSON Schema is also available as the story-schema resource.";
}

export function createAuthoringServer(vaultPath = resolveVaultPath(), pathRoot = resolveMcpPathRoot()): McpServer {
  const server = new McpServer({ name: "mythe2", version: "0.1.0" });

  server.registerResource(
    "story-spec",
    "mythe2://story-spec",
    {
      title: "MythE2 story spec",
      description: "Human-readable spec for world, campaign, and story parameters. Read this before creating records.",
      mimeType: "text/markdown",
    },
    async () => ({
      contents: [{ uri: "mythe2://story-spec", mimeType: "text/markdown", text: await specMarkdown() }],
    }),
  );

  server.registerResource(
    "story-schema",
    "mythe2://story-schema",
    {
      title: "MythE2 story JSON Schema",
      description: "Machine-readable schema for a story package. It maps 1:1 onto vault types.",
      mimeType: "application/schema+json",
    },
    async () => ({
      contents: [{ uri: "mythe2://story-schema", mimeType: "application/schema+json", text: JSON.stringify(STORY_JSON_SCHEMA, null, 2) }],
    }),
  );

  server.registerTool(
    "get_story_spec",
    {
      title: "Get story spec",
      description: "Return the story spec and JSON Schema. Call this first so later writes use real vault fields, stable ids, and references. Places nest through parent; create the outer place before its children.",
      inputSchema: z.object({}),
    },
    async () => textResult({ spec: await specMarkdown(), schema: STORY_JSON_SCHEMA }),
  );

  server.registerTool(
    "init_story",
    {
      title: "Initialize a story",
      description: "Create a new world in an empty vault from a template: blank, ember, or example. Refuses to overwrite an existing world.",
      inputSchema: z.object({
        template: z.enum(["blank", "ember", "example"]).optional().describe("blank is a minimal playable world. ember is the sample Ember Coast. example is the Lantern Archive spec example."),
      }),
    },
    async ({ template }) => run(() => initStory(vaultPath, template && isTemplateName(template) ? template : "blank")),
  );

  server.registerTool(
    "get_story",
    {
      title: "Get the current story package",
      description: "Read the vault as a story package: world files, narrator instructions, premise, tone, rules, factions, and starting scene.",
      inputSchema: z.object({}),
    },
    async () => run(() => getStory(vaultPath)),
  );

  server.registerTool(
    "validate_story",
    {
      title: "Validate a story",
      description: "Dry-run validation. Pass a full story package to check it without writing, or omit it to validate the vault. Errors include a path, message, and a fix hint.",
      inputSchema: z.object({
        package: z.unknown().optional().describe("Optional story package JSON. If omitted, the current vault is validated."),
      }),
    },
    async ({ package: pkg }) => run(async () => {
      const result = await validateStory(vaultPath, pkg);
      return { ...result, help: formatIssues(result.issues) };
    }),
  );

  server.registerTool(
    "import_story",
    {
      title: "Import a story package",
      description: "Validate and write a whole story package through the vault lock and ledger. Re-importing the same package is idempotent. Invalid packages leave the vault unchanged. Filesystem paths must stay inside MYTHE2_MCP_PATH_ROOT. Exports and packages include secrets such as private knowledge.",
      inputSchema: z.object({
        package: z.unknown().optional().describe("Story package object with specVersion, world, narratorInstructions, and story."),
        path: z.string().optional().describe("Optional path under MYTHE2_MCP_PATH_ROOT to story.json or an export directory with JSON and Markdown."),
      }),
    },
    async ({ package: pkg, path: sourcePath }) => run(() => {
      if (pkg === undefined && !sourcePath) {
        throw new Error("Provide package JSON or a path to a story package.");
      }
      return importStory(vaultPath, sourcePath ? resolveInsideRoot(pathRoot, sourcePath, "path") : pkg);
    }),
  );

  server.registerTool(
    "export_story",
    {
      title: "Export the current story",
      description: "Return the current story package. Optionally write JSON plus Markdown to a directory under MYTHE2_MCP_PATH_ROOT. The export includes secrets such as private knowledge and narrator instructions.",
      inputSchema: z.object({
        outDir: z.string().optional().describe("Optional directory under MYTHE2_MCP_PATH_ROOT for story.json and Markdown lore files."),
      }),
    },
    async ({ outDir }) => run(() => exportStory(vaultPath, outDir ? resolveInsideRoot(pathRoot, outDir, "outDir") : undefined)),
  );

  server.registerTool(
    "list_records",
    {
      title: "List world records",
      description: "List file types and world files. Filter by typeId such as type-character, or by designation character, place, or definition.",
      inputSchema: z.object({
        typeId: z.string().optional(),
        designation: z.enum(["character", "place", "definition"]).optional(),
      }),
    },
    async ({ typeId, designation }) => run(() => listRecords(vaultPath, { typeId, designation: designation as Designation | undefined })),
  );

  server.registerTool(
    "get_record",
    {
      title: "Get one world record",
      description: "Read one world file by stable id or slug, including field values and references.",
      inputSchema: z.object({
        id: z.string().describe("Stable file id or slug."),
      }),
    },
    async ({ id }) => run(() => getRecord(vaultPath, id)),
  );

  server.registerTool(
    "search_records",
    {
      title: "Search world records",
      description: "Search world files by id, name, slug, or lore text.",
      inputSchema: z.object({
        query: z.string().describe("Name, id, or phrase to search for."),
      }),
    },
    async ({ query }) => run(() => searchRecords(vaultPath, query)),
  );

  server.registerTool(
    "create_record",
    {
      title: "Create a world record",
      description: "Create a typed world file. Prefer a stable id so later references can point at it. Cultures, races, bloodlines, gods, and places must exist before characters reference them. Build places top-down: create the parent place first, then set child.parent to that id. Optional place kind is region, realm, city, district, building, room, wilderness, or other.",
      inputSchema: z.object({
        typeId: z.string().describe("File type id, for example type-character, type-place, type-culture, type-bloodline, type-god."),
        name: z.string(),
        values: fieldValues.describe("Field values for that type. Use ids for reference fields, never copied lore."),
        id: z.string().optional().describe("Optional stable id. If omitted, the engine assigns one."),
        slug: z.string().optional(),
      }),
    },
    async ({ typeId, name, values, id, slug }) => run(() => createRecord(vaultPath, { typeId, name, values: values as FieldValues, id, slug })),
  );

  server.registerTool(
    "update_record",
    {
      title: "Update a world record",
      description: "Update a world file's name or fields. References must still point at existing files. Invalid updates leave the vault unchanged.",
      inputSchema: z.object({
        id: z.string(),
        name: z.string().optional(),
        values: fieldValues.optional(),
      }),
    },
    async ({ id, name, values }) => run(() => updateRecord(vaultPath, id, { name, values: values as FieldValues | undefined })),
  );

  server.registerTool(
    "create_type",
    {
      title: "Create a custom file type",
      description: "Add a custom type such as House. Built-in types stay as they are. Use type-faction for factions with goals, projects, strength, and attitudes.",
      inputSchema: z.object({
        name: z.string(),
        id: z.string().optional().describe("Optional stable type id. Use type-faction for faction files."),
        designation: z.enum(["character", "place", "definition"]).nullable().optional(),
        fields: z.array(z.object({
          key: z.string().optional(),
          label: z.string(),
          kind: z.enum(["text", "longtext", "number", "reference", "referenceList"]),
          required: z.boolean().optional(),
          targetTypeId: z.string().optional(),
          role: z.enum(["bio", "appearance", "explanation"]).optional(),
        })),
      }),
    },
    async ({ name, id, designation, fields }) => run(() => createRecordType(vaultPath, {
      name,
      id,
      designation: designation ?? null,
      fields: fields as TypeFieldInput[],
    })),
  );

  server.registerTool(
    "update_story",
    {
      title: "Update story parameters",
      description: "Update premise, tone, genre, POV, tense, content style, narrator instructions, rules, faction ids, starting scene, or world name and summary. Does not bypass validation.",
      inputSchema: z.object({
        name: z.string().optional(),
        summary: z.string().optional(),
        narratorInstructions: z.string().optional(),
        premise: z.string().optional(),
        tone: z.string().optional(),
        genre: z.string().optional(),
        pov: z.string().optional(),
        tense: z.string().optional(),
        contentStyle: z.string().optional(),
        factionIds: z.array(z.string()).optional(),
        eventTemplates: z.array(z.unknown()).optional(),
        offscreenNpcGoals: z.array(z.object({ characterId: z.string(), goal: z.string() })).optional(),
        rules: z.unknown().optional(),
        start: z.unknown().optional(),
      }),
    },
    async (patch) => run(() => updateStoryMeta(vaultPath, patch as Parameters<typeof updateStoryMeta>[1])),
  );

  server.registerTool(
    "get_campaign_state",
    {
      title: "Get campaign play state",
      description: "Read one playthrough's character statuses, lasting bonds, locations, held items, and records the narrator created during play. Older stories without these fields still load; missing status means alive.",
      inputSchema: z.object({
        storyId: z.string().describe("Campaign id started with start_campaign."),
      }),
    },
    async ({ storyId }) => run(async () => {
      const { loadCampaign } = await import("@/storage/story-files");
      const { restoreScene } = await import("@/story/journal");
      const { readWorldFiles } = await import("@/storage/world-files");
      const { withVault } = await import("@/storage/transaction");
      return withVault(vaultPath, async (tx) => {
        const world = await readWorldFiles(tx);
        const current = await loadCampaign(tx, storyId);
        if (!world || !current) throw new Error("Unknown story.");
        const restored = restoreScene(world, storyId, current.scene.story.character_id, current.scene.story.place_id, current.scene.story.journal ?? [], current.initial, current.overlay);
        const campaign = restored.snapshot.campaigns[0];
        return {
          storyId,
          statuses: campaign.statuses ?? {},
          bonds: campaign.bonds ?? [],
          locations: campaign.locations,
          heldItems: campaign.heldItems ?? {},
          createdIds: campaign.createdIds ?? [],
          threads: campaign.threads ?? [],
          promises: campaign.promises ?? [],
          factions: campaign.factions ?? {},
          news: campaign.newsQueue ?? [],
          offscreen: campaign.offscreen ?? {},
        };
      });
    }),
  );

  server.registerTool(
    "get_story_change_log",
    {
      title: "Get the story change log",
      description: "Read the append-only story change log for one playthrough. Each line is a turn's lasting changes, or a reversal after Undo.",
      inputSchema: z.object({
        storyId: z.string().describe("Campaign id started with start_campaign."),
      }),
    },
    async ({ storyId }) => run(async () => {
      const { withVault } = await import("@/storage/transaction");
      return withVault(vaultPath, async (tx) => {
        const raw = await tx.read(`stories/${storyId}/changes.jsonl`);
        return { storyId, log: raw ? raw.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [] };
      });
    }),
  );

  server.registerTool(
    "start_campaign",
    {
      title: "Start a campaign",
      description: "Start a playthrough from the authored story. Uses the starting scene, player character, and knowledge records. Starting the same campaign id again is idempotent.",
      inputSchema: z.object({
        id: z.string().optional().describe("Optional campaign id. Letters, digits, underscore, or hyphen."),
        characterId: z.string().optional().describe("Optional character id. Defaults to story.start.playerCharacterId."),
      }),
    },
    async ({ id, characterId }) => run(() => startCampaign(vaultPath, { id, characterId })),
  );

  return server;
}

export async function serveStdio(vaultPath = resolveVaultPath(), pathRoot = resolveMcpPathRoot()): Promise<void> {
  const server = createAuthoringServer(vaultPath, pathRoot);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("src/mcp/server.ts") || entry.endsWith("src/mcp/server.js")) {
  serveStdio().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
