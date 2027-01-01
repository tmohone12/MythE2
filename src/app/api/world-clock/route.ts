import { EngineError } from "@/engine/types";
import { advanceWorldClock, inspectWorldClock } from "@/server/world-clock";
import { isSceneConflict } from "@/storage/scene";

export const dynamic = "force-dynamic";

function failure(error: unknown): { error: string; status: number } {
  if (isSceneConflict(error)) return { error: "Story changed. Reload before continuing.", status: 409 };
  if (error instanceof EngineError || error instanceof Error) {
    return { error: error.message, status: 400 };
  }
  return { error: "World clock not confirmed. Reload before continuing.", status: 500 };
}

export async function GET(request: Request) {
  const storyId = new URL(request.url).searchParams.get("storyId") ?? "";
  try {
    return Response.json(await inspectWorldClock(storyId), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const failed = failure(error);
    return Response.json({ error: failed.error }, { status: failed.status });
  }
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 4000) return Response.json({ error: "World clock request too large." }, { status: 413 });
  try {
    const body = JSON.parse(raw) as { storyId?: string };
    if (!body?.storyId) throw new Error("A story id is required.");
    return Response.json(await advanceWorldClock(body.storyId), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const failed = failure(error);
    return Response.json({ error: failed.error }, { status: failed.status });
  }
}
