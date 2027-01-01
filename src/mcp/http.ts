import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createAuthoringServer } from "./server";
import { resolveVaultPath } from "@/authoring/core";
import { MAX_WORLD_REQUEST_BYTES } from "@/world/limits";
import { resolveMcpPathRoot } from "./paths";

export const MAX_MCP_BODY = MAX_WORLD_REQUEST_BYTES;

export interface HttpMcpOptions {
  host?: string;
  port?: number;
  token?: string;
  vaultPath?: string;
  pathRoot?: string;
  allowedHosts?: string[];
}

export function isLoopbackHost(host: string): boolean {
  const value = host.trim().toLowerCase();
  return value === "127.0.0.1" || value === "::1" || value === "localhost";
}

export function tokensMatch(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

function hostnameOf(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? trimmed : trimmed.slice(1, end);
  }
  return trimmed.replace(/:\d+$/, "");
}

export function allowedHostSet(bindHost: string, extra: string[] = []): Set<string> {
  const hosts = new Set(["localhost", "127.0.0.1", "::1", hostnameOf(bindHost)]);
  for (const item of extra) {
    const host = hostnameOf(item);
    if (host) hosts.add(host);
  }
  return hosts;
}

export function requestHostAllowed(req: IncomingMessage, allowed: Set<string>): boolean {
  const host = hostnameOf(String(req.headers.host ?? ""));
  if (!host || !allowed.has(host)) return false;
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin.trim()) {
    try {
      const originHost = hostnameOf(new URL(origin).hostname);
      if (!allowed.has(originHost)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function resolveHttpConfig(options: HttpMcpOptions = {}) {
  const host = (options.host ?? process.env.MYTHE2_MCP_HOST ?? "127.0.0.1").trim() || "127.0.0.1";
  const port = options.port ?? Number(process.env.MYTHE2_MCP_PORT ?? "3310");
  const token = (options.token ?? process.env.MYTHE2_MCP_TOKEN ?? "").trim();
  const allowedHosts = options.allowedHosts ?? (process.env.MYTHE2_MCP_ALLOWED_HOSTS ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("MYTHE2_MCP_PORT must be a valid TCP port.");
  }
  if (!isLoopbackHost(host) && !token) {
    throw new Error("Refusing to bind the MCP HTTP server beyond localhost without MYTHE2_MCP_TOKEN.");
  }
  return {
    host,
    port,
    token,
    vaultPath: resolveVaultPath(options.vaultPath),
    pathRoot: resolveMcpPathRoot(options.pathRoot),
    allowedHosts: allowedHostSet(host, allowedHosts),
  };
}

function authorized(req: IncomingMessage, token: string): boolean {
  if (!token) return true;
  const header = req.headers.authorization ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return tokensMatch(header.slice(prefix.length), token);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const declared = Number(req.headers["content-length"] ?? "0");
  if (Number.isFinite(declared) && declared > MAX_MCP_BODY) {
    throw Object.assign(new Error("Request too large."), { status: 413 });
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_MCP_BODY) {
      throw Object.assign(new Error("Request too large."), { status: 413 });
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) return undefined;
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return undefined;
  return JSON.parse(raw) as unknown;
}

export async function startHttpMcp(options: HttpMcpOptions = {}) {
  const config = resolveHttpConfig(options);
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (!requestHostAllowed(req, config.allowedHosts)) {
        res.writeHead(403, { "content-type": "application/json" }).end(JSON.stringify({ error: "Host or Origin is not allowed." }));
        return;
      }
      if (!authorized(req, config.token)) {
        res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: "Missing or invalid bearer token." }));
        return;
      }
      const url = req.url ?? "/";
      if (url !== "/mcp" && url !== "/") {
        res.writeHead(404).end();
        return;
      }
      const mcp = createAuthoringServer(config.vaultPath, config.pathRoot);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      await mcp.connect(transport);
      const parsed = req.method === "POST" ? await readBody(req) : undefined;
      await transport.handleRequest(req, res, parsed);
      res.on("close", () => {
        void transport.close();
        void mcp.close();
      });
    } catch (error) {
      if (!res.headersSent) {
        const status = typeof error === "object" && error && "status" in error && error.status === 413 ? 413 : 500;
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({
          error: error instanceof Error ? error.message : "MCP HTTP request failed.",
        }));
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, config.host, () => resolve());
  });

  const address = server.address();
  const boundPort = typeof address === "object" && address ? address.port : config.port;
  console.error(`MythE2 MCP HTTP listening on http://${config.host}:${boundPort}/mcp`);
  return { server, ...config, port: boundPort };
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("src/mcp/http.ts") || entry.endsWith("src/mcp/http.js")) {
  startHttpMcp().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
