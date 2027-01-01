import { settings, vault } from "@/server/vault";
import { listNarratorModels, publicModelError } from "@/story/narrator-models";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const provider = url.searchParams.get("provider") ?? "";
  try {
    const saved = await vault(settings);
    const listed = await listNarratorModels(saved, provider || undefined);
    return Response.json(listed, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const failed = publicModelError(error);
    return Response.json({ error: failed.error }, { status: failed.status, headers: { "cache-control": "no-store" } });
  }
}
