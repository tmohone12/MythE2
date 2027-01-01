import { getStory, undoLastTurn } from "@/server/stories";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const story = await getStory(id);
  if (!story) return Response.json({ error: "That story is gone." }, { status: 404 });
  const messages = await undoLastTurn(id);
  return Response.json({
    messages: messages.map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      actionMode: message.action_mode,
    })),
  });
}
