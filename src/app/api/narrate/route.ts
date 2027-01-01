import { databaseConfigured } from "@/server/db";
import { createPostgresStore } from "@/storage/postgres";
import type { StoryMessage } from "@/storage/types";
import { cleanActionMode, cleanPlayerText, type TurnKind } from "@/story/run";
import { NarratorError } from "@/story/providers";
import { streamNarratorReply } from "@/story/stream-response";
import { isWorld } from "@/world/guard";
import type { World } from "@/world/types";

export const dynamic = "force-dynamic";

const MAX_BODY = 1_000_000;
const KINDS = new Set<TurnKind>(["open", "turn", "continue", "retry"]);

function asHistory(value: unknown): StoryMessage[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-40).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const message = item as StoryMessage;
    if (message.role !== "player" && message.role !== "narrator") return [];
    if (typeof message.content !== "string" || message.content.length > 8000) return [];
    return [
      {
        id: typeof message.id === "string" ? message.id : "msg",
        role: message.role,
        content: message.content,
        action_mode: message.action_mode ?? null,
      },
    ];
  });
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) {
    return Response.json({ error: "That story is too large to continue." }, { status: 413 });
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "The story turn could not be read." }, { status: 400 });
  }

  try {
    if (!isWorld(body.world)) throw new NarratorError("This world could not be read.");
    const kind = body.kind;
    if (typeof kind !== "string" || !KINDS.has(kind as TurnKind)) {
      throw new NarratorError("The narrator could not answer. Try again in a moment.");
    }
    const history = asHistory(body.history);
    if (kind === "open" && history.length > 0) {
      return new Response("", { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    }
    const playerText = kind === "turn" ? cleanPlayerText(body.text) : null;
    const mode = kind === "turn" ? cleanActionMode(body.mode) : "do";

    let provider = typeof body.provider === "string" ? body.provider : "auto";
    const incoming = body.keys && typeof body.keys === "object" ? (body.keys as Record<string, unknown>) : {};
    let keys = {
      openai: typeof incoming.openai === "string" ? incoming.openai : "",
      xai: typeof incoming.xai === "string" ? incoming.xai : "",
      anthropic: typeof incoming.anthropic === "string" ? incoming.anthropic : "",
      google: typeof incoming.google === "string" ? incoming.google : "",
    };
    if (databaseConfigured()) {
      const saved = await createPostgresStore().loadNarrator();
      provider = saved.provider;
      keys = saved.keys;
    }

    return streamNarratorReply({
      world: body.world as World,
      characterId: String(body.characterId ?? ""),
      characterSlug: String(body.characterSlug ?? ""),
      placeId: typeof body.placeId === "string" ? body.placeId : null,
      history,
      kind: kind as TurnKind,
      playerText,
      mode,
      provider,
      keys,
    });
  } catch (error) {
    const message = error instanceof NarratorError ? error.message : "The narrator could not answer. Try again in a moment.";
    return Response.json({ error: message }, { status: 400 });
  }
}
