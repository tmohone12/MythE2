import { playTurn } from "@/server/turn";
import { isSceneConflict } from "@/storage/scene";
import { NarratorError } from "@/story/providers";
import { EngineError } from "@/engine/types";

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 16000) return Response.json({error:"Turn too large."},{status:413});
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object") throw new NarratorError("Invalid request.");
    return Response.json(await playTurn(body), {headers:{"cache-control":"no-store"}});
  } catch (error) {
    if (isSceneConflict(error)) return Response.json({error:"Story changed. Reload before continuing."},{status:409});
    if (error instanceof NarratorError || error instanceof EngineError || error instanceof SyntaxError) {
      return Response.json({error:error instanceof SyntaxError ? "Malformed request or file." : error.message},{status:400});
    }
    return Response.json({error:"Turn not confirmed. Reload before continuing."},{status:500});
  }
}
