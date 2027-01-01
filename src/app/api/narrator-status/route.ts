import { envKeys } from "@/story/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  const keys = envKeys();
  return Response.json({
    openai: Boolean(keys.openai),
    xai: Boolean(keys.xai),
    anthropic: Boolean(keys.anthropic),
    google: Boolean(keys.google),
  });
}
