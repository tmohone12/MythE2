"use client";

import { useEffect, useState } from "react";
import { getClientStore } from "@/storage/client";
import { EMPTY_KEYS, type NarratorSave } from "@/storage/types";
import { NARRATOR_PROVIDERS, resolveProvider, type NarratorProviderId } from "@/story/provider-choice";

interface EnvStatus {
  openai: boolean;
  xai: boolean;
  anthropic: boolean;
  google: boolean;
}

function statusLine(configured: boolean, fromEnv: boolean, label: string): string {
  if (configured && fromEnv) return `${label} key is available from the app settings.`;
  if (configured) return `${label} key is saved.`;
  return `No ${label} key yet.`;
}

function asProvider(value: string): NarratorProviderId {
  return NARRATOR_PROVIDERS.includes(value as NarratorProviderId) ? (value as NarratorProviderId) : "auto";
}

export default function NarratorSettingsPage() {
  const [settings, setSettings] = useState<NarratorSave>({ provider: "auto", keys: { ...EMPTY_KEYS } });
  const [env, setEnv] = useState<EnvStatus>({ openai: false, xai: false, anthropic: false, google: false });
  const [ready, setReady] = useState(false);
  const [savedNote, setSavedNote] = useState("");

  useEffect(() => {
    void (async () => {
      const store = await getClientStore();
      const [narrator, status] = await Promise.all([
        store.loadNarrator(),
        fetch("/api/narrator-status", { cache: "no-store" }).then((response) => response.json() as Promise<EnvStatus>),
      ]);
      setSettings(narrator);
      setEnv(status);
      setReady(true);
    })();
  }, []);

  const saved = {
    openai: Boolean(settings.keys.openai || settings.saved?.openai),
    xai: Boolean(settings.keys.xai || settings.saved?.xai),
    anthropic: Boolean(settings.keys.anthropic || settings.saved?.anthropic),
    google: Boolean(settings.keys.google || settings.saved?.google),
  };
  const keys = {
    openai: settings.keys.openai || (env.openai ? "env" : ""),
    xai: settings.keys.xai || (env.xai ? "env" : ""),
    anthropic: settings.keys.anthropic || (env.anthropic ? "env" : ""),
    google: settings.keys.google || (env.google ? "env" : ""),
  };
  const usingStandIn = resolveProvider(settings.provider, keys) === "standin";

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const store = await getClientStore();
    const current = await store.loadNarrator();
    const next: NarratorSave = {
      provider: asProvider(String(formData.get("provider") ?? "auto")),
      keys: {
        openai: formData.get("clearOpenai") === "on" ? "" : String(formData.get("openaiKey") ?? "").trim() || current.keys.openai,
        xai: formData.get("clearXai") === "on" ? "" : String(formData.get("xaiKey") ?? "").trim() || current.keys.xai,
        anthropic:
          formData.get("clearAnthropic") === "on" ? "" : String(formData.get("anthropicKey") ?? "").trim() || current.keys.anthropic,
        google: formData.get("clearGoogle") === "on" ? "" : String(formData.get("googleKey") ?? "").trim() || current.keys.google,
      },
    };
    await store.saveNarrator(next);
    setSettings(await store.loadNarrator());
    setSavedNote("Narrator settings saved.");
    event.currentTarget.reset();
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
      <h1>Narrator</h1>
      <p className="lede">
        The narrator tells the story. Players never see keys, model names, or technical details.
      </p>
      {usingStandIn ? (
        <p className="note">
          No narrator key is set, so the game uses a built-in stand-in. You can play now. To use OpenAI or Grok, add a key below, or add it in the app secrets. Anthropic and Google keys work too.
        </p>
      ) : (
        <p className="ok">A narrator key is ready. New story turns will use it.</p>
      )}

      <form onSubmit={(event) => void onSubmit(event)} className="stack" style={{ marginTop: 28 }}>
        <label>
          Narrator
          <select name="provider" defaultValue={settings.provider}>
            <option value="auto">Use whichever key is available</option>
            <option value="standin">Built-in stand-in</option>
            <option value="openai">OpenAI</option>
            <option value="xai">xAI (Grok)</option>
            <option value="anthropic">Anthropic</option>
            <option value="google">Google</option>
          </select>
        </label>

        <label>
          OpenAI key
          <input name="openaiKey" type="password" autoComplete="off" placeholder="Leave blank to keep the current key" />
        </label>
        <p className="note">{statusLine(saved.openai || env.openai, env.openai && !saved.openai, "OpenAI")}</p>
        <label className="checks">
          <span>
            <input type="checkbox" name="clearOpenai" /> Remove saved OpenAI key
          </span>
        </label>

        <label>
          xAI key
          <input name="xaiKey" type="password" autoComplete="off" placeholder="Leave blank to keep the current key" />
        </label>
        <p className="note">{statusLine(saved.xai || env.xai, env.xai && !saved.xai, "xAI")}</p>
        <label className="checks">
          <span>
            <input type="checkbox" name="clearXai" /> Remove saved xAI key
          </span>
        </label>

        <label>
          Anthropic key
          <input name="anthropicKey" type="password" autoComplete="off" placeholder="Leave blank to keep the current key" />
        </label>
        <p className="note">{statusLine(saved.anthropic || env.anthropic, env.anthropic && !saved.anthropic, "Anthropic")}</p>
        <label className="checks">
          <span>
            <input type="checkbox" name="clearAnthropic" /> Remove saved Anthropic key
          </span>
        </label>

        <label>
          Google key
          <input name="googleKey" type="password" autoComplete="off" placeholder="Leave blank to keep the current key" />
        </label>
        <p className="note">{statusLine(saved.google || env.google, env.google && !saved.google, "Google")}</p>
        <label className="checks">
          <span>
            <input type="checkbox" name="clearGoogle" /> Remove saved Google key
          </span>
        </label>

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
