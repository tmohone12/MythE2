export const NARRATOR_PROVIDERS = ["auto", "standin", "openai", "xai", "compatible", "anthropic", "google"] as const;

export type NarratorProviderId = (typeof NARRATOR_PROVIDERS)[number];

export type LiveProviderId = Exclude<NarratorProviderId, "auto" | "standin">;

export interface NarratorKeys {
  openai: string;
  xai: string;
  compatible: string;
  anthropic: string;
  google: string;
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
  for (const provider of ["compatible", "openai", "xai", "anthropic", "google"] as const) {
    if (keys[provider]) return provider;
  }
  return "standin";
}
