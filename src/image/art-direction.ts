export const ART_PRESETS = [
  "painted-classic",
  "ink-and-gold",
  "illuminated-manuscript",
  "quiet-realism",
  "custom",
] as const;

export type ArtPresetId = (typeof ART_PRESETS)[number];

export interface ArtDirection {
  preset: ArtPresetId;
  custom: string;
  avoid: string;
}

export const DEFAULT_AVOID =
  "text, letters, watermark, logo, extra fingers, deformed hands, modern clothing, photograph, blurry, low quality, cropped head";

export const ART_PRESET_TEXT: Record<Exclude<ArtPresetId, "custom">, string> = {
  "painted-classic":
    "Painted classic. Classical oil painting, museum portrait, rich chiaroscuro, visible brushwork, warm varnish, canvas texture, old-master lighting.",
  "ink-and-gold":
    "Ink and gold. Fine ink line, restrained wash, gold leaf accents, quiet negative space, storybook plate.",
  "illuminated-manuscript":
    "Illuminated manuscript. Tempera on vellum, gold leaf, jewel colors, medieval miniature, ornamental border kept outside the figure.",
  "quiet-realism":
    "Quiet realism. Painted realism, natural light, muted palette, filmic composition, no modern gloss.",
};

export function defaultArtDirection(): ArtDirection {
  return { preset: "painted-classic", custom: "", avoid: DEFAULT_AVOID };
}

export function isArtPreset(value: unknown): value is ArtPresetId {
  return typeof value === "string" && (ART_PRESETS as readonly string[]).includes(value);
}

export function normalizeArtDirection(raw: unknown): ArtDirection {
  const fallback = defaultArtDirection();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const record = raw as Record<string, unknown>;
  const preset = isArtPreset(record.preset) ? record.preset : fallback.preset;
  const custom = typeof record.custom === "string" ? record.custom.trim() : "";
  const avoid = typeof record.avoid === "string" && record.avoid.trim() ? record.avoid.trim() : fallback.avoid;
  return { preset, custom, avoid };
}

export function artDirectionText(direction: ArtDirection): string {
  if (direction.preset === "custom") {
    return direction.custom || ART_PRESET_TEXT["painted-classic"];
  }
  const preset = ART_PRESET_TEXT[direction.preset];
  return direction.custom ? `${preset} ${direction.custom}` : preset;
}

export function presetLabel(preset: ArtPresetId): string {
  if (preset === "painted-classic") return "Painted classic";
  if (preset === "ink-and-gold") return "Ink and gold";
  if (preset === "illuminated-manuscript") return "Illuminated manuscript";
  if (preset === "quiet-realism") return "Quiet realism";
  return "Custom";
}
