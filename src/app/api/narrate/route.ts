import { playTurn } from "@/server/turn";
import { isSceneConflict } from "@/storage/scene";
import { NarratorError } from "@/story/providers";
import { EngineError } from "@/engine/types";

export const dynamic = "force-dynamic";

function failure(error: unknown): { error: string; status: number } {
  if (isSceneConflict(error)) return { error: "Story changed. Reload before continuing.", status: 409 };
  if (error instanceof NarratorError || error instanceof EngineError || error instanceof SyntaxError) {
    return { error: error instanceof SyntaxError ? "Malformed request or file." : error.message, status: 400 };
  }
  return { error: "Turn not confirmed. Reload before continuing.", status: 500 };
}

function wantsStream(request: Request): boolean {
  return (request.headers.get("accept") ?? "").includes("application/x-ndjson");
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 16000) return Response.json({error:"Turn too large."},{status:413});
  let body: unknown;
  try {
    body = JSON.parse(raw);
    if (!body || typeof body !== "object") throw new NarratorError("Invalid request.");
  } catch (error) {
    const failed = failure(error instanceof NarratorError || error instanceof SyntaxError ? error : new SyntaxError());
    return Response.json({ error: failed.error }, { status: failed.status });
  }

  if (!wantsStream(request)) {
    try {
      return Response.json(await playTurn(body as Record<string, unknown>), {headers:{"cache-control":"no-store"}});
    } catch (error) {
      const failed = failure(error);
      return Response.json({ error: failed.error }, { status: failed.status });
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          // The player may have left; the turn still finishes or fails on the server.
        }
      };
      try {
        const scene = await playTurn(body as Record<string, unknown>, undefined, (text) => {
          send({ event: "delta", text });
        });
        send({ event: "done", scene });
      } catch (error) {
        send({ event: "error", ...failure(error) });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
}
