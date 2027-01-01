import { streamStoryReply } from "@/story/stream-response";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return streamStoryReply(id, "continue");
}
