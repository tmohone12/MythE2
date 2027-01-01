import { createStory } from "@/server/stories";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { characterSlug?: unknown };
    const slug = typeof body.characterSlug === "string" ? body.characterSlug.trim() : "";
    if (!slug) {
      return Response.json({ error: "Choose a character to play." }, { status: 400 });
    }
    const story = await createStory(slug);
    return Response.json({ id: story.id });
  } catch {
    return Response.json(
      { error: "The story could not start. Go back to Play and choose a character again." },
      { status: 400 },
    );
  }
}
