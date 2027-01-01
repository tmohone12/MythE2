import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createAuthoringServer } from "./server";
import { resolveVaultPath } from "@/authoring/core";

export interface HttpMcpOptions {
  host?: string;
  port?: number;
  token?: string;
  vaultPath?: string;
}

export function isLoopbackHost(host: string): boolean {
  const value = host.trim().toLowerCase();
  return value === "127.0.0.1" || value === "::1" || value === "localhost";
}

export function resolveHttpConfig(options: HttpMcpOptions = {}) {
  const host = (options.host ?? process.env.MYTHE2_MCP_HOST ?? "127.0.0.1").trim() || "127.0.0.1";
  const port = options.port ?? Number(process.env.MYTHE2_MCP_PORT ?? "3310");
  const token = (options.token ?? process.env.MYTHE2_MCP_TOKEN ?? "").trim();
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("MYTHE2_MCP_PORT must be a valid TCP port.");
  }
  if (!isLoopbackHost(host) && !token) {
    throw new Error("Refusing to bind the MCP HTTP server beyond localhost without MYTHE2_MCP_TOKEN.");
  }
  return { host, port, token, vaultPath: resolveVaultPath(options.vaultPath) };
}

function authorized(req: IncomingMessage, token: string): boolean {
  if (!token) return true;
  const header = req.headers.authorization ?? "";
  return header === `Bearer ${token}`;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  if (chunks.length === 0) return undefined;
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return undefined;
  return JSON.parse(raw) as unknown;
}

export async function startHttpMcp(options: HttpMcpOptions = {}) {
  const config = resolveHttpConfig(options);
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (!authorized(req, config.token)) {
        res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: "Missing or invalid bearer token." }));
        return;
      }
      const url = req.url ?? "/";
      if (url !== "/mcp" && url !== "/") {
        res.writeHead(404).end();
        return;
      }
      const mcp = createAuthoringServer(config.vaultPath);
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
        res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({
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
