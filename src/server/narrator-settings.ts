import {
  envKeys,
  mergeKeys,
  NARRATOR_PROVIDERS,
  resolveProvider,
  type NarratorKeys,
  type NarratorProviderId,
} from "@/story/providers";
import { sql } from "./db";

const SETTINGS_ID = "default";

interface SettingsRow {
  provider: string;
  openai_key: string | null;
  xai_key: string | null;
  anthropic_key: string | null;
  google_key: string | null;
}

export interface NarratorSettingsView {
  provider: NarratorProviderId;
  active: ReturnType<typeof resolveProvider>;
  openaiConfigured: boolean;
  xaiConfigured: boolean;
  anthropicConfigured: boolean;
  googleConfigured: boolean;
  openaiFromEnv: boolean;
  xaiFromEnv: boolean;
  anthropicFromEnv: boolean;
  googleFromEnv: boolean;
}

function asProvider(value: string): NarratorProviderId {
  return NARRATOR_PROVIDERS.includes(value as NarratorProviderId)
    ? (value as NarratorProviderId)
    : "auto";
}

async function loadRow(): Promise<SettingsRow> {
  const rows = await sql<SettingsRow>(
    "select provider, openai_key, xai_key, anthropic_key, google_key from narrator_settings where id = $1",
    [SETTINGS_ID],
  );
  return (
    rows[0] ?? {
      provider: "auto",
      openai_key: null,
      xai_key: null,
      anthropic_key: null,
      google_key: null,
    }
  );
}

function storedKeys(row: SettingsRow): NarratorKeys {
  return {
    openai: row.openai_key?.trim() ?? "",
    xai: row.xai_key?.trim() ?? "",
    anthropic: row.anthropic_key?.trim() ?? "",
    google: row.google_key?.trim() ?? "",
  };
}

export async function loadNarratorRuntime(): Promise<{
  provider: NarratorProviderId;
  active: ReturnType<typeof resolveProvider>;
  keys: NarratorKeys;
}> {
  const row = await loadRow();
  const keys = mergeKeys(storedKeys(row));
  const provider = asProvider(row.provider);
  return { provider, active: resolveProvider(provider, keys), keys };
}

export async function loadNarratorSettingsView(): Promise<NarratorSettingsView> {
  const row = await loadRow();
  const stored = storedKeys(row);
  const fromEnv = envKeys();
  const keys = mergeKeys(stored, fromEnv);
  const provider = asProvider(row.provider);
  return {
    provider,
    active: resolveProvider(provider, keys),
    openaiConfigured: Boolean(keys.openai),
    xaiConfigured: Boolean(keys.xai),
    anthropicConfigured: Boolean(keys.anthropic),
    googleConfigured: Boolean(keys.google),
    openaiFromEnv: Boolean(fromEnv.openai) && !stored.openai,
    xaiFromEnv: Boolean(fromEnv.xai) && !stored.xai,
    anthropicFromEnv: Boolean(fromEnv.anthropic) && !stored.anthropic,
    googleFromEnv: Boolean(fromEnv.google) && !stored.google,
  };
}

function nextKey(incoming: string, clear: boolean, current: string | null): string | null {
  if (clear) return null;
  const trimmed = incoming.trim();
  if (trimmed) return trimmed;
  return current;
}

export async function saveNarratorSettings(input: {
  provider: string;
  openaiKey: string;
  xaiKey: string;
  anthropicKey: string;
  googleKey: string;
  clearOpenai: boolean;
  clearXai: boolean;
  clearAnthropic: boolean;
  clearGoogle: boolean;
}): Promise<void> {
  const row = await loadRow();
  const provider = asProvider(input.provider);
  await sql(
    `insert into narrator_settings (id, provider, openai_key, xai_key, anthropic_key, google_key, updated_at)
     values ($1, $2, $3, $4, $5, $6, now())
     on conflict (id) do update set
       provider = excluded.provider,
       openai_key = excluded.openai_key,
       xai_key = excluded.xai_key,
       anthropic_key = excluded.anthropic_key,
       google_key = excluded.google_key,
       updated_at = now()`,
    [
      SETTINGS_ID,
      provider,
      nextKey(input.openaiKey, input.clearOpenai, row.openai_key),
      nextKey(input.xaiKey, input.clearXai, row.xai_key),
      nextKey(input.anthropicKey, input.clearAnthropic, row.anthropic_key),
      nextKey(input.googleKey, input.clearGoogle, row.google_key),
    ],
  );
}
