import { NarratorError } from "@/story/providers";
import { readTurnBody, streamStoryReply } from "@/story/stream-response";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { text, mode } = await readTurnBody(request);
    return streamStoryReply(id, "turn", text, mode);
  } catch (error) {
    const message =
      error instanceof NarratorError
        ? error.message
        : "Write what you do, then send it.";
    return Response.json({ error: message }, { status: 400 });
  }
}
