import { envBaseUrl, envKeys, envModel, envProvider } from "@/story/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  const keys = envKeys();
  return Response.json({
    openai: Boolean(keys.openai),
    xai: Boolean(keys.xai),
    compatible: Boolean(keys.compatible && envBaseUrl() && envModel()),
    anthropic: Boolean(keys.anthropic),
    google: Boolean(keys.google),
    provider: envProvider() ?? "",
    model: envModel(),
    baseUrl: Boolean(envBaseUrl()),
  });
}
