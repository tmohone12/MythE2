import {
  aliasHostKeys,
  chosenProvider,
  envBaseUrl,
  envKeys,
  fillKeys,
  isLiveProvider,
  mergeKeys,
  NarratorError,
  resolvedBaseUrl,
  resolveProvider,
  type LiveProviderId,
  type NarratorKeys,
} from "./providers";
import type { NarratorSave } from "@/storage/types";

export interface NarratorModel {
  id: string;
  name: string;
  contextLength?: number;
  promptPrice?: number;
  completionPrice?: number;
}

export class ModelListError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ModelListError";
    this.status = status;
  }
}

const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; models: NarratorModel[] }>();

export function clearModelCache() {
  cache.clear();
}

export function modelsUrl(provider: LiveProviderId, baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (provider === "nanogpt") return `${trimmed}/models?detailed=true`;
  if (provider === "google") return "https://generativelanguage.googleapis.com/v1beta/models";
  if (provider === "anthropic") return "https://api.anthropic.com/v1/models";
  return `${trimmed}/models`;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function pricePerMillion(value: unknown, unit?: string): number | undefined {
  const amount = asNumber(value);
  if (amount === undefined) return undefined;
  if (amount < 0) return amount;
  if (unit === "per_million_tokens" || amount >= 0.01) return amount;
  return Math.round(amount * 1_000_000 * 1e8) / 1e8;
}

function contextOf(record: Record<string, unknown>): number | undefined {
  const top = record.top_provider && typeof record.top_provider === "object"
    ? asNumber((record.top_provider as { context_length?: unknown }).context_length)
    : undefined;
  return asNumber(record.context_length) ?? asNumber(record.contextLength) ?? asNumber(record.inputTokenLimit) ?? top;
}

export function normalizeModels(payload: unknown, provider: LiveProviderId): NarratorModel[] {
  const root = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const rows = Array.isArray(root.data) ? root.data : Array.isArray(root.models) ? root.models : [];
  const models: NarratorModel[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (record.available === false) continue;
    const rawId = typeof record.id === "string" ? record.id : typeof record.name === "string" ? record.name : "";
    const id = provider === "google" ? rawId.replace(/^models\//, "") : rawId;
    if (!id) continue;
    const name = typeof record.name === "string" && record.name && provider !== "google"
      ? record.name
      : typeof record.display_name === "string" && record.display_name
        ? record.display_name
        : typeof record.displayName === "string" && record.displayName
          ? record.displayName
          : id;
    const pricing = record.pricing && typeof record.pricing === "object" ? record.pricing as Record<string, unknown> : {};
    const unit = typeof pricing.unit === "string" ? pricing.unit : undefined;
    const model: NarratorModel = { id, name };
    const contextLength = contextOf(record);
    if (contextLength) model.contextLength = contextLength;
    const promptPrice = pricePerMillion(pricing.prompt ?? pricing.input, unit);
    const completionPrice = pricePerMillion(pricing.completion ?? pricing.output, unit);
    if (promptPrice !== undefined) model.promptPrice = promptPrice;
    if (completionPrice !== undefined) model.completionPrice = completionPrice;
    models.push(model);
  }
  return models.sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
}

function headersFor(provider: LiveProviderId, key: string): Record<string, string> {
  if (provider === "anthropic") {
    return { "x-api-key": key, "anthropic-version": "2023-06-01" };
  }
  if (provider === "google") {
    return { "x-goog-api-key": key };
  }
  return { authorization: `Bearer ${key}` };
}

export function listTarget(saved: NarratorSave, requested?: string): { provider: LiveProviderId; key: string; baseUrl: string } {
  const keys = aliasHostKeys(mergeKeys(fillKeys(saved.keys), envKeys()), saved.baseUrl?.trim() || envBaseUrl());
  const chosen = requested && requested !== "auto"
    ? (isLiveProvider(requested) ? requested : null)
    : chosenProvider(saved.provider, saved.baseUrl);
  if (!chosen || chosen === "standin" || chosen === "auto") {
    const active = resolveProvider(chosen === "auto" || !chosen ? "auto" : chosen, keys);
    if (active === "standin") throw new ModelListError("Pick a narrator that uses a model, then load the list.");
    return targetFor(active, keys, saved.baseUrl);
  }
  return targetFor(chosen, keys, saved.baseUrl);
}

function targetFor(provider: LiveProviderId, keys: NarratorKeys, savedBaseUrl?: string) {
  const key = keys[provider];
  if (!key) throw new ModelListError("The narrator key is missing. Add a key, then try again.");
  const baseUrl = resolvedBaseUrl(provider, savedBaseUrl);
  if (provider === "compatible" && !baseUrl) {
    throw new ModelListError("Set the OpenAI-compatible base URL in Settings, or set NARRATOR_BASE_URL.");
  }
  return { provider, key, baseUrl };
}

export async function listNarratorModels(
  saved: NarratorSave,
  requested?: string,
  fetcher: typeof fetch = fetch,
): Promise<{ provider: LiveProviderId; models: NarratorModel[] }> {
  const target = listTarget(saved, requested);
  const cacheKey = `${target.provider}|${target.baseUrl}|${target.key.slice(-6)}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return { provider: target.provider, models: hit.models };

  let response: Response;
  try {
    response = await fetcher(modelsUrl(target.provider, target.baseUrl), {
      method: "GET",
      headers: headersFor(target.provider, target.key),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ModelListError("The narrator provider could not be reached. Try again in a moment.", 502);
  }
  if (response.status === 401 || response.status === 403) {
    throw new ModelListError("The narrator key was rejected. Check the key and try again.", 401);
  }
  if (!response.ok) {
    throw new ModelListError("The narrator provider could not list models. Try again in a moment.", 502);
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ModelListError("The narrator provider returned a model list that could not be read.", 502);
  }
  const models = normalizeModels(payload, target.provider);
  cache.set(cacheKey, { at: Date.now(), models });
  return { provider: target.provider, models };
}

export function publicModelError(error: unknown): { error: string; status: number } {
  if (error instanceof ModelListError) return { error: error.message, status: error.status };
  if (error instanceof NarratorError) return { error: error.message, status: 400 };
  return { error: "The model list could not be loaded.", status: 500 };
}
