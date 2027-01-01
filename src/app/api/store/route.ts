import type { TurnProposal } from "@/engine/types";
import { databaseConfigured } from "@/server/db";
import { createPostgresStore } from "@/storage/postgres";
import type { NarratorSave, StoryMessage, StoryRecord } from "@/storage/types";
import { isWorld } from "@/world/guard";
import type { World } from "@/world/types";

export const dynamic = "force-dynamic";

const MAX_BODY = 1_000_000;

function publicNarrator(settings: NarratorSave): NarratorSave {
  return {
    provider: settings.provider,
    keys: { openai: "", xai: "", anthropic: "", google: "" },
    saved: {
      openai: Boolean(settings.keys.openai),
      xai: Boolean(settings.keys.xai),
      anthropic: Boolean(settings.keys.anthropic),
      google: Boolean(settings.keys.google),
    },
  };
}

function nextKey(incoming: string, current: string): string {
  const trimmed = incoming.trim();
  return trimmed || current;
}

export async function POST(request: Request) {
  if (!databaseConfigured()) {
    return Response.json({ error: "This copy of the game keeps stories in the browser." }, { status: 404 });
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY) {
    return Response.json({ error: "That save is too large." }, { status: 413 });
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "The save could not be read." }, { status: 400 });
  }

  const store = createPostgresStore();
  try {
    switch (body.op) {
      case "loadWorld":
        return Response.json({ world: await store.loadWorld() });
      case "saveWorld":
        if (!isWorld(body.world)) return Response.json({ error: "That world could not be saved." }, { status: 400 });
        await store.saveWorld(body.world as World);
        return Response.json({ ok: true });
      case "resetSample":
        return Response.json({ world: await store.resetSample() });
      case "commitTurn":
        return Response.json({ result: await store.commitTurn(body.proposal as TurnProposal) });
      case "listStories":
        return Response.json({ stories: await store.listStories() });
      case "getStory":
        return Response.json({ story: await store.getStory(String(body.id ?? "")) });
      case "listMessages":
        return Response.json({ messages: await store.listMessages(String(body.storyId ?? "")) });
      case "saveStory":
        await store.saveStory(body.story as StoryRecord);
        return Response.json({ ok: true });
      case "saveMessages":
        await store.saveMessages(String(body.storyId ?? ""), (body.messages as StoryMessage[]) ?? []);
        return Response.json({ ok: true });
      case "loadNarrator":
        return Response.json({ narrator: publicNarrator(await store.loadNarrator()) });
      case "saveNarrator": {
        const incoming = body.settings as NarratorSave;
        const current = await store.loadNarrator();
        await store.saveNarrator({
          provider: incoming?.provider ?? current.provider,
          keys: {
            openai: nextKey(incoming?.keys?.openai ?? "", current.keys.openai),
            xai: nextKey(incoming?.keys?.xai ?? "", current.keys.xai),
            anthropic: nextKey(incoming?.keys?.anthropic ?? "", current.keys.anthropic),
            google: nextKey(incoming?.keys?.google ?? "", current.keys.google),
          },
        });
        return Response.json({ ok: true });
      }
      default:
        return Response.json({ error: "Unknown save request." }, { status: 400 });
    }
  } catch {
    return Response.json({ error: "The saved world could not be reached." }, { status: 500 });
  }
}
