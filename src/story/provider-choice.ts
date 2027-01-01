export const NARRATOR_PROVIDERS = ["auto", "standin", "openai", "xai", "openrouter", "nanogpt", "compatible", "anthropic", "google"] as const;

export type NarratorProviderId = (typeof NARRATOR_PROVIDERS)[number];

export type LiveProviderId = Exclude<NarratorProviderId, "auto" | "standin">;

export interface NarratorKeys {
  openai: string;
  xai: string;
  openrouter: string;
  nanogpt: string;
  compatible: string;
  anthropic: string;
  google: string;
}

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const NANOGPT_BASE_URL = "https://api.nano-gpt.com/api/v1";

export function isLiveProvider(value: string): value is LiveProviderId {
  return NARRATOR_PROVIDERS.includes(value as NarratorProviderId) && value !== "auto" && value !== "standin";
}

export function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function isOpenRouterUrl(baseUrl: string): boolean {
  const host = hostOf(baseUrl);
  return host === "openrouter.ai" || host.endsWith(".openrouter.ai");
}

export function isNanoGptUrl(baseUrl: string): boolean {
  const host = hostOf(baseUrl);
  return host === "nano-gpt.com" || host.endsWith(".nano-gpt.com");
}

export function mapCompatibleProvider(provider: NarratorProviderId, baseUrl: string): NarratorProviderId {
  if (provider !== "compatible") return provider;
  if (isOpenRouterUrl(baseUrl)) return "openrouter";
  if (isNanoGptUrl(baseUrl)) return "nanogpt";
  return "compatible";
}

export function keyFor(provider: LiveProviderId, keys: NarratorKeys): string {
  return keys[provider];
}

export function resolveProvider(
  chosen: NarratorProviderId,
  keys: NarratorKeys,
): LiveProviderId | "standin" {
  if (chosen === "standin") return "standin";
  if (chosen !== "auto") return keyFor(chosen, keys) ? chosen : "standin";
  for (const provider of ["openrouter", "nanogpt", "compatible", "openai", "xai", "anthropic", "google"] as const) {
    if (keys[provider]) return provider;
  }
  return "standin";
}

export function emptyKeys(): NarratorKeys {
  return { openai: "", xai: "", openrouter: "", nanogpt: "", compatible: "", anthropic: "", google: "" };
}

export function fillKeys(keys: Partial<NarratorKeys> | undefined): NarratorKeys {
  return {
    openai: keys?.openai?.trim() ?? "",
    xai: keys?.xai?.trim() ?? "",
    openrouter: keys?.openrouter?.trim() ?? "",
    nanogpt: keys?.nanogpt?.trim() ?? "",
    compatible: keys?.compatible?.trim() ?? "",
    anthropic: keys?.anthropic?.trim() ?? "",
    google: keys?.google?.trim() ?? "",
  };
}
