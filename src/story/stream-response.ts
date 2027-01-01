import { NarratorError } from "./providers";
import { cleanActionMode, cleanPlayerText, runNarratorTurn, type TurnKind } from "./run";
import { listMessages } from "@/server/stories";

const locks = globalThis as unknown as { storyLocks?: Set<string> };

function lockStory(storyId: string): boolean {
  locks.storyLocks ??= new Set();
  if (locks.storyLocks.has(storyId)) return false;
  locks.storyLocks.add(storyId);
  return true;
}

function unlockStory(storyId: string) {
  locks.storyLocks?.delete(storyId);
}

export async function streamStoryReply(
  storyId: string,
  kind: TurnKind,
  playerText: string | null = null,
  mode: ReturnType<typeof cleanActionMode> = "do",
): Promise<Response> {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      if (!lockStory(storyId)) {
        controller.enqueue(encoder.encode("The narrator is still answering. Wait a moment, then try again."));
        controller.close();
        return;
      }
      try {
        if (kind === "open") {
          const existing = await listMessages(storyId);
          if (existing.length > 0) {
            controller.close();
            return;
          }
        }
        for await (const chunk of runNarratorTurn(storyId, kind, playerText, mode)) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      } catch (error) {
        const message =
          error instanceof NarratorError
            ? error.message
            : "The narrator could not answer. Try again in a moment.";
        controller.enqueue(encoder.encode(`\n\n${message}`));
        controller.close();
      } finally {
        unlockStory(storyId);
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function readTurnBody(request: Request): Promise<{ text: string; mode: ReturnType<typeof cleanActionMode> }> {
  const body = (await request.json()) as { text?: unknown; mode?: unknown };
  return { text: cleanPlayerText(body.text), mode: cleanActionMode(body.mode) };
}
