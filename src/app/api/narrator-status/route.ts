import { settings, vault } from "@/server/vault";
import {
  aliasHostKeys,
  chosenProvider,
  envBaseUrl,
  envKeys,
  envModel,
  fillKeys,
  mergeKeys,
  resolvedBaseUrl,
  resolvedModel,
  resolveProvider,
} from "@/story/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  const saved = await vault(settings);
  const keys = aliasHostKeys(mergeKeys(fillKeys(saved.keys), envKeys()), saved.baseUrl?.trim() || envBaseUrl());
  const env = envKeys();
  const provider = chosenProvider(saved.provider, saved.baseUrl);
  const active = resolveProvider(provider, keys);
  const model = active === "standin" ? (saved.model || envModel()) : resolvedModel(active, saved.model);
  const compatibleBaseUrl = saved.baseUrl || envBaseUrl();
  const baseUrl = active === "standin" || active === "anthropic" || active === "google"
    ? compatibleBaseUrl
    : resolvedBaseUrl(active, saved.baseUrl);
  return Response.json({
    openai: Boolean(keys.openai),
    xai: Boolean(keys.xai),
    openrouter: Boolean(keys.openrouter),
    nanogpt: Boolean(keys.nanogpt),
    compatible: Boolean(keys.compatible),
    anthropic: Boolean(keys.anthropic),
    google: Boolean(keys.google),
    env: {
      openai: Boolean(env.openai),
      xai: Boolean(env.xai),
      openrouter: Boolean(env.openrouter),
      nanogpt: Boolean(env.nanogpt),
      compatible: Boolean(env.compatible),
      anthropic: Boolean(env.anthropic),
      google: Boolean(env.google),
    },
    provider,
    active,
    model,
    savedModel: saved.model ?? "",
    baseUrl,
    compatibleBaseUrl,
  });
}
