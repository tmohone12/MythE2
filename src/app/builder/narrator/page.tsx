"use client";

import { useEffect, useMemo, useState } from "react";
import { ModelPicker, type ListedModel } from "@/components/ModelPicker";
import { getClientStore } from "@/storage/client";
import { EMPTY_KEYS, type NarratorSave } from "@/storage/types";
import { NARRATOR_PROVIDERS, resolveProvider, type NarratorKeys, type NarratorProviderId } from "@/story/provider-choice";

interface EnvStatus {
  openai: boolean;
  xai: boolean;
  openrouter: boolean;
  nanogpt: boolean;
  compatible: boolean;
  anthropic: boolean;
  google: boolean;
  env: {
    openai: boolean;
    xai: boolean;
    openrouter: boolean;
    nanogpt: boolean;
    compatible: boolean;
    anthropic: boolean;
    google: boolean;
  };
  provider: string;
  active: string;
  model: string;
  savedModel: string;
  baseUrl: string;
  compatibleBaseUrl: string;
}

const KEY_FIELDS: { id: keyof NarratorKeys; label: string; clear: string }[] = [
  { id: "openai", label: "OpenAI", clear: "clearOpenai" },
  { id: "xai", label: "xAI", clear: "clearXai" },
  { id: "openrouter", label: "OpenRouter", clear: "clearOpenrouter" },
  { id: "nanogpt", label: "NanoGPT", clear: "clearNanogpt" },
  { id: "compatible", label: "OpenAI-compatible", clear: "clearCompatible" },
  { id: "anthropic", label: "Anthropic", clear: "clearAnthropic" },
  { id: "google", label: "Google", clear: "clearGoogle" },
];

function statusLine(configured: boolean, fromEnv: boolean, label: string): string {
  if (configured && fromEnv) return `${label} key is available from the app settings.`;
  if (configured) return `${label} key is saved.`;
  return `No ${label} key yet.`;
}

function asProvider(value: string): NarratorProviderId {
  return NARRATOR_PROVIDERS.includes(value as NarratorProviderId) ? (value as NarratorProviderId) : "auto";
}

const EMPTY_STATUS: EnvStatus = {
  openai: false, xai: false, openrouter: false, nanogpt: false, compatible: false, anthropic: false, google: false,
  env: { openai: false, xai: false, openrouter: false, nanogpt: false, compatible: false, anthropic: false, google: false },
  provider: "", active: "", model: "", savedModel: "", baseUrl: "", compatibleBaseUrl: "",
};

export default function NarratorSettingsPage() {
  const [settings, setSettings] = useState<NarratorSave>({ provider: "auto", keys: { ...EMPTY_KEYS }, model: "", baseUrl: "" });
  const [env, setEnv] = useState<EnvStatus>(EMPTY_STATUS);
  const [provider, setProvider] = useState<NarratorProviderId>("auto");
  const [model, setModel] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [models, setModels] = useState<ListedModel[]>([]);
  const [modelError, setModelError] = useState("");
  const [loadingModels, setLoadingModels] = useState(false);
  const [ready, setReady] = useState(false);
  const [savedNote, setSavedNote] = useState("");

  async function loadModels(nextProvider: string) {
    if (nextProvider === "standin") {
      setModels([]);
      setModelError("");
      return;
    }
    setLoadingModels(true);
    setModelError("");
    try {
      const response = await fetch(`/api/narrator/models?provider=${encodeURIComponent(nextProvider)}`, { cache: "no-store" });
      const payload = (await response.json()) as { models?: ListedModel[]; error?: string };
      if (!response.ok) throw new Error(payload.error || "The model list could not be loaded.");
      setModels(payload.models ?? []);
    } catch (caught) {
      setModels([]);
      setModelError(caught instanceof Error ? caught.message : "The model list could not be loaded.");
    } finally {
      setLoadingModels(false);
    }
  }

  useEffect(() => {
    void (async () => {
      const store = await getClientStore();
      const [narrator, status] = await Promise.all([
        store.loadNarrator(),
        fetch("/api/narrator-status", { cache: "no-store" }).then((response) => response.json() as Promise<EnvStatus>),
      ]);
      const active = asProvider(status.provider || narrator.provider);
      setSettings(narrator);
      setEnv(status);
      setProvider(active);
      setModel(status.model || narrator.model || "");
      setCustomModel(status.model || narrator.model || "");
      setBaseUrl(narrator.baseUrl || status.compatibleBaseUrl || "");
      setReady(true);
      await loadModels(active);
    })();
  }, []);

  const saved = {
    openai: Boolean(settings.saved?.openai),
    xai: Boolean(settings.saved?.xai),
    openrouter: Boolean(settings.saved?.openrouter),
    nanogpt: Boolean(settings.saved?.nanogpt),
    compatible: Boolean(settings.saved?.compatible),
    anthropic: Boolean(settings.saved?.anthropic),
    google: Boolean(settings.saved?.google),
  };
  const keys = {
    openai: saved.openai || env.openai ? "set" : "",
    xai: saved.xai || env.xai ? "set" : "",
    openrouter: saved.openrouter || env.openrouter ? "set" : "",
    nanogpt: saved.nanogpt || env.nanogpt ? "set" : "",
    compatible: saved.compatible || env.compatible ? "set" : "",
    anthropic: saved.anthropic || env.anthropic ? "set" : "",
    google: saved.google || env.google ? "set" : "",
  };
  const usingStandIn = resolveProvider(provider, keys) === "standin";
  const chosenModel = customModel.trim() || model;

  const pickerModels = useMemo(() => {
    if (!chosenModel || models.some((item) => item.id === chosenModel)) return models;
    return [{ id: chosenModel, name: chosenModel }, ...models];
  }, [chosenModel, models]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const store = await getClientStore();
    const nextProvider = asProvider(String(formData.get("provider") ?? provider));
    const next: NarratorSave = {
      provider: nextProvider,
      model: chosenModel,
      baseUrl: String(formData.get("baseUrl") ?? baseUrl).trim(),
      keys: {
        openai: String(formData.get("openaiKey") ?? "").trim(),
        xai: String(formData.get("xaiKey") ?? "").trim(),
        openrouter: String(formData.get("openrouterKey") ?? "").trim(),
        nanogpt: String(formData.get("nanogptKey") ?? "").trim(),
        compatible: String(formData.get("compatibleKey") ?? "").trim(),
        anthropic: String(formData.get("anthropicKey") ?? "").trim(),
        google: String(formData.get("googleKey") ?? "").trim(),
      },
      clear: {
        openai: formData.get("clearOpenai") === "on",
        xai: formData.get("clearXai") === "on",
        openrouter: formData.get("clearOpenrouter") === "on",
        nanogpt: formData.get("clearNanogpt") === "on",
        compatible: formData.get("clearCompatible") === "on",
        anthropic: formData.get("clearAnthropic") === "on",
        google: formData.get("clearGoogle") === "on",
      },
    };
    await store.saveNarrator(next);
    const status = await fetch("/api/narrator-status", { cache: "no-store" }).then((response) => response.json() as Promise<EnvStatus>);
    setSettings(await store.loadNarrator());
    setEnv(status);
    setProvider(asProvider(status.provider || nextProvider));
    setModel(status.model || chosenModel);
    setSavedNote("Narrator settings saved. New story turns will use this choice.");
    form.reset();
    await loadModels(asProvider(status.provider || nextProvider));
  }

  if (!ready) {
    return (
      <main className="page narrow">
        <p className="note">Opening narrator settings…</p>
      </main>
    );
  }

  return (
    <main className="page narrow">
      <p className="builder-banner">World builder</p>
      <h1>Settings</h1>
      <p className="lede">
        The narrator tells the story. Players never see keys, model names, or technical details. This Settings page is for you, so model names are shown here. Image keys live on the server.
      </p>
      <p className="note" style={{ marginTop: 16 }}>
        Lasting story changes need a model that can call tools. OpenAI, xAI, Anthropic, Google, and most OpenRouter or NanoGPT chat models receive the tool list with tool choice set to auto. If a model writes a stranger and never calls a tool, nothing breaks: the turn still saves as prose. Models that usually call tools well include GPT-4o mini, GPT-4.1, Claude Sonnet, Gemini Flash, Grok, and DeepSeek V3. Some flash or small models, including GLM Flash and some DeepSeek Pro builds, may narrate a new person without calling a tool. Prefer a tool-capable model when new characters, places, threads, or promises must be saved.
      </p>
      <p className="note" style={{ marginTop: 12 }}>
        Memory search uses OpenRouter embeddings when an OpenRouter key is set. With no embedding key, the story falls back to keyword search. Chapter summaries are written by the engine when a chapter closes, with no extra narrator call.
      </p>
      {env.provider ? (
        <p className="note">The server is using narrator provider {env.provider}{env.model ? ` with model ${env.model}` : ""}.</p>
      ) : null}
      {usingStandIn ? (
        <p className="note">
          No narrator key is set, so the game uses a built-in stand-in. You can play now. To use OpenAI, Grok, OpenRouter, NanoGPT, or another OpenAI-compatible service, add a key below or set it on the server.
        </p>
      ) : (
        <p className="ok">A narrator key is ready. New story turns will use it.</p>
      )}

      <form onSubmit={(event) => void onSubmit(event)} className="stack" style={{ marginTop: 28 }}>
        <label>
          Narrator
          <select
            name="provider"
            value={provider}
            onChange={(event) => {
              const next = asProvider(event.target.value);
              setProvider(next);
              void loadModels(next);
            }}
          >
            <option value="auto">Use whichever key is available</option>
            <option value="standin">Built-in stand-in</option>
            <option value="openai">OpenAI</option>
            <option value="xai">xAI (Grok)</option>
            <option value="openrouter">OpenRouter</option>
            <option value="nanogpt">NanoGPT</option>
            <option value="compatible">OpenAI-compatible</option>
            <option value="anthropic">Anthropic</option>
            <option value="google">Google</option>
          </select>
        </label>

        {provider !== "standin" ? (
          <>
            <p className="note">Current model: {chosenModel || "none chosen yet"}.</p>
            <ModelPicker
              models={pickerModels}
              current={chosenModel}
              loading={loadingModels}
              error={modelError}
              onPick={(id) => {
                setModel(id);
                setCustomModel(id);
              }}
            />
            <label>
              Custom model id
              <input
                name="customModel"
                value={customModel}
                onChange={(event) => {
                  setCustomModel(event.target.value);
                  setModel(event.target.value);
                }}
                placeholder="Leave the list choice, or type a model id"
                autoComplete="off"
              />
            </label>
          </>
        ) : null}

        {provider === "compatible" ? (
          <label>
            OpenAI-compatible base URL
            <input
              name="baseUrl"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://example.com/v1"
              autoComplete="off"
            />
          </label>
        ) : (
          <input type="hidden" name="baseUrl" value={baseUrl} />
        )}

        {KEY_FIELDS.map((field) => (
          <div key={field.id} className="stack">
            <label>
              {field.label} key
              <input name={`${field.id}Key`} type="password" autoComplete="off" placeholder="Leave blank to keep the current key" />
            </label>
            <p className="note">{statusLine(saved[field.id] || env[field.id], env.env[field.id] && !saved[field.id], field.label)}</p>
            <label className="checks">
              <span>
                <input type="checkbox" name={field.clear} /> Remove saved {field.label} key
              </span>
            </label>
          </div>
        ))}

        {provider === "compatible" ? (
          <p className="note">Save the base URL and key first if the model list cannot load yet.</p>
        ) : null}

        {savedNote ? <p className="ok">{savedNote}</p> : null}
        <div className="actions">
          <button className="button" type="submit">
            Save narrator settings
          </button>
        </div>
      </form>
    </main>
  );
}
