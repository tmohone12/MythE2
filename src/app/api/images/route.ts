import { generateAndStore, loadArtDirection, previewImage, saveArtDirection, type ImageRequest } from "@/server/images";
import { ImageError, imageStatus } from "@/image/providers";
import { isArtPreset, normalizeArtDirection } from "@/image/art-direction";

export const dynamic = "force-dynamic";

function asKind(value: unknown): ImageRequest["kind"] | null {
  return value === "portrait" || value === "scene" ? value : null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const kind = asKind(url.searchParams.get("kind") ?? "portrait");
  const entityId = url.searchParams.get("id") ?? "";
  if (url.searchParams.get("status") === "1") {
    return Response.json({ status: imageStatus(), artDirection: await loadArtDirection() }, { headers: { "cache-control": "no-store" } });
  }
  if (!kind || !entityId) return Response.json({ error: "An image id is required." }, { status: 400 });
  try {
    const preview = await previewImage({
      kind,
      entityId,
      storyId: url.searchParams.get("storyId") ?? undefined,
    });
    return Response.json(preview, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not read the image." }, { status: 400 });
  }
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 20_000) return Response.json({ error: "Image request too large." }, { status: 413 });
  try {
    const body = JSON.parse(raw) as Record<string, unknown>;
    if (body.op === "saveArt") {
      const art = normalizeArtDirection(body.artDirection);
      if (!isArtPreset(art.preset)) throw new Error("Unknown art direction.");
      return Response.json({ artDirection: await saveArtDirection(art) });
    }
    const kind = asKind(body.kind);
    const entityId = typeof body.entityId === "string" ? body.entityId : "";
    if (!kind || !entityId) throw new Error("An image target is required.");
    const input: ImageRequest = {
      kind,
      entityId,
      storyId: typeof body.storyId === "string" ? body.storyId : undefined,
      framing: typeof body.framing === "string" ? body.framing : undefined,
      pose: typeof body.pose === "string" ? body.pose : undefined,
      setting: typeof body.setting === "string" ? body.setting : undefined,
    };
    if (body.op === "preview") return Response.json(await previewImage(input));
    return Response.json(await generateAndStore(input));
  } catch (error) {
    const message = error instanceof ImageError || error instanceof Error ? error.message : "The image could not be painted.";
    return Response.json({ error: message }, { status: 400 });
  }
}
