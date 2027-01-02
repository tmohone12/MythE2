import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAuthoringServer } from "./server";
import { resolveHttpConfig } from "./http";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mythe2-mcp-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function connect() {
  const server = createAuthoringServer(dir);
  const client = new Client({ name: "mythe2-test", version: "0.0.1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { server, client };
}

function parseTool(result: unknown) {
  const record = result as { content?: Array<{ type: string; text?: string }>; isError?: boolean };
  const text = record.content?.find((item) => item.type === "text")?.text ?? "";
  return { isError: Boolean(record.isError), body: text ? JSON.parse(text) as unknown : null, text };
}

describe("MCP authoring tools", () => {
  it("lets an in-process client read the spec, build a small world, and validate it", async () => {
    const { server, client } = await connect();
    try {
      const spec = await client.readResource({ uri: "mythe2://story-spec" });
      const specText = spec.contents[0] && "text" in spec.contents[0] ? spec.contents[0].text : "";
      expect(specText).toMatch(/story package|World/i);
      expect(specText).toMatch(/type-bloodline/);
      expect(specText).toMatch(/physicalMarkers/);
      expect(specText).toMatch(/parent/);
      expect(specText).toMatch(/imprisoned|status/i);
      expect(specText).toMatch(/change log/i);
      expect(specText).toMatch(/eventTemplates|attitudePlayer|offscreenNpcGoals/);
      expect(specText).toMatch(/kind/);
      expect(specText).toMatch(/top-down|Top-down|Build the chain top-down/i);

      const init = parseTool(await client.callTool({ name: "init_story", arguments: { template: "blank" } }));
      expect(init.isError).toBe(false);

      const created = parseTool(await client.callTool({
        name: "create_record",
        arguments: {
          typeId: "type-place",
          id: "place-quay",
          name: "The Quay",
          values: { explanation: "A short stone quay.", parent: "place-start" },
        },
      }));
      expect(created.isError).toBe(false);

      const listed = parseTool(await client.callTool({ name: "list_records", arguments: { typeId: "type-place" } }));
      expect(JSON.stringify(listed.body)).toContain("place-quay");

      const validated = parseTool(await client.callTool({ name: "validate_story", arguments: {} }));
      expect(validated.body).toMatchObject({ ok: true });

      const started = parseTool(await client.callTool({ name: "start_campaign", arguments: { id: "first-night" } }));
      expect(started.isError).toBe(false);
      expect(JSON.stringify(started.body)).toContain("first-night");
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("rejects an invalid write and leaves the vault unchanged", async () => {
    const { server, client } = await connect();
    try {
      parseTool(await client.callTool({ name: "init_story", arguments: { template: "example" } }));
      const before = await readFile(join(dir, "world/world.json"), "utf8");
      const failed = parseTool(await client.callTool({
        name: "update_record",
        arguments: { id: "char-maera", values: { culture: "culture-missing" } },
      }));
      expect(failed.isError).toBe(true);
      expect(failed.text).toMatch(/exist|Culture|invalid/i);
      expect(await readFile(join(dir, "world/world.json"), "utf8")).toBe(before);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe("MCP HTTP bind rules", () => {
  it("refuses to bind beyond localhost without a bearer token", () => {
    expect(() => resolveHttpConfig({ host: "0.0.0.0", token: "" })).toThrow(/MYTHE2_MCP_TOKEN/);
    expect(resolveHttpConfig({ host: "127.0.0.1", token: "" }).host).toBe("127.0.0.1");
    expect(resolveHttpConfig({ host: "100.64.0.8", token: "secret" }).token).toBe("secret");
  });
});
