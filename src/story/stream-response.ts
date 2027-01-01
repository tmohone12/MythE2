import { NarratorError } from "./providers";
import { runNarratorTurn, type NarratorTurnInput } from "./run";

export async function streamNarratorReply(input: NarratorTurnInput): Promise<Response> {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of runNarratorTurn(input)) {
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
