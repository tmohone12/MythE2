import { readImageBytes } from "@/server/images";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  const kind = url.searchParams.get("kind") === "scene" ? "scene" : "portrait";
  try {
    const image = await readImageBytes(id, kind);
    if (!image) return new Response("Not found", { status: 404 });
    return new Response(image.bytes, {
      headers: {
        "content-type": image.mime,
        "cache-control": "no-store",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
