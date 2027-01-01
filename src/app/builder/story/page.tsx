"use client";

import { useEffect, useState } from "react";
import { ART_PRESETS, presetLabel, type ArtDirection, type ArtPresetId } from "@/image/art-direction";

export default function StorySettingsPage() {
  const [art, setArt] = useState<ArtDirection | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/images?status=1", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ artDirection: ArtDirection; status: { provider: string; model: string; standin: boolean } }>)
      .then((payload) => {
        setArt(payload.artDirection);
        setStatus(
          payload.status.standin
            ? "No image key is set, so portraits use a stand-in until you add OpenRouter or xAI."
            : `Images will use ${payload.status.provider} with model ${payload.status.model}.`,
        );
      })
      .catch(() => setError("Story image settings could not be opened."));
  }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!art) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/images", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "saveArt", artDirection: art }),
      });
      const payload = (await response.json()) as { artDirection?: ArtDirection; error?: string };
      if (!response.ok || !payload.artDirection) throw new Error(payload.error || "Could not save art direction.");
      setArt(payload.artDirection);
      setStatus("Art direction saved. New portraits will use it.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save art direction.");
    } finally {
      setBusy(false);
    }
  }

  if (!art) {
    return (
      <main className="page narrow">
        <p className="note">{error || "Opening story settings…"}</p>
      </main>
    );
  }

  return (
    <main className="page narrow">
      <p className="builder-banner">World builder</p>
      <h1>Story look</h1>
      <p className="lede">
        Every portrait starts with this painted direction, then the character, their ancestry, and how they look.
      </p>
      {status ? <p className="note" style={{ marginBottom: 20 }}>{status}</p> : null}
      <form className="stack" onSubmit={(event) => void onSubmit(event)}>
        <label>
          Art direction
          <select
            value={art.preset}
            onChange={(event) => setArt({ ...art, preset: event.target.value as ArtPresetId })}
          >
            {ART_PRESETS.map((preset) => (
              <option key={preset} value={preset}>
                {presetLabel(preset)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Extra painted direction
          <textarea
            value={art.custom}
            onChange={(event) => setArt({ ...art, custom: event.target.value })}
            placeholder="Optional. Example: forge-light, black cliffs, quiet faces."
          />
        </label>
        <label>
          Avoid
          <textarea value={art.avoid} onChange={(event) => setArt({ ...art, avoid: event.target.value })} />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <div className="actions">
          <button className="button primary" type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save story look"}
          </button>
        </div>
      </form>
    </main>
  );
}
