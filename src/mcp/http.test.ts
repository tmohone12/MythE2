import { mkdtemp, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_MCP_BODY, startHttpMcp, tokensMatch } from "./http";
import { resolveInsideRoot } from "./paths";

let dir: string;
let closeServer: (() => Promise<void>) | undefined;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mythe2-http-"));
});

afterEach(async () => {
  await closeServer?.();
  closeServer = undefined;
  await rm(dir, { recursive: true, force: true });
});

function call(port: number, options: { method?: string; headers?: Record<string, string>; body?: string }) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = httpRequest({
      host: "127.0.0.1",
      port,
      path: "/mcp",
      method: options.method ?? "POST",
      headers: options.headers,
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(chunk as Buffer));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

describe("MCP HTTP hardening", () => {
  it("compares bearer tokens in constant time", () => {
    expect(tokensMatch("secret", "secret")).toBe(true);
    expect(tokensMatch("secret", "secreT")).toBe(false);
    expect(tokensMatch("short", "longer-token")).toBe(false);
  });

  it("rejects a foreign Host or Origin, oversized bodies, and bad tokens", async () => {
    const started = await startHttpMcp({ host: "127.0.0.1", port: 0, token: "good-token", vaultPath: dir, pathRoot: dir });
    closeServer = () => new Promise((resolve, reject) => started.server.close((error) => error ? reject(error) : resolve()));

    const rebound = await call(started.port, {
      headers: { host: "evil.example", authorization: "Bearer good-token", "content-type": "application/json" },
      body: "{}",
    });
    expect(rebound.status).toBe(403);

    const origin = await call(started.port, {
      headers: { host: `127.0.0.1:${started.port}`, origin: "http://evil.example", authorization: "Bearer good-token", "content-type": "application/json" },
      body: "{}",
    });
    expect(origin.status).toBe(403);

    const badToken = await call(started.port, {
      headers: { host: `127.0.0.1:${started.port}`, authorization: "Bearer wrong-token", "content-type": "application/json" },
      body: "{}",
    });
    expect(badToken.status).toBe(401);

    const huge = await call(started.port, {
      headers: {
        host: `127.0.0.1:${started.port}`,
        authorization: "Bearer good-token",
        "content-type": "application/json",
        "content-length": String(MAX_MCP_BODY + 1),
      },
      body: "x".repeat(MAX_MCP_BODY + 1),
    });
    expect(huge.status).toBe(413);
  });

  it("keeps MCP import and export paths inside the configured root", () => {
    expect(resolveInsideRoot(dir, "story.json", "path")).toBe(join(dir, "story.json"));
    expect(() => resolveInsideRoot(dir, "../outside.json", "path")).toThrow(/outside/);
  });
});
