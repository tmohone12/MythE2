"use client";

import { useEffect, useState } from "react";

interface Layer {
  id: string;
  label: string;
  text: string;
}

interface ImagePayload {
  composed: { prompt: string; layers: Layer[] };
  image: { href: string; prompt: string; createdAt: string; provider: string } | null;
  error?: string;
}

export function PortraitPanel({
  entityId,
  kind = "portrait",
  storyId,
  title,
}: {
  entityId: string;
  kind?: "portrait" | "scene";
  storyId?: string;
  title: string;
}) {
  const [data, setData] = useState<ImagePayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [openPrompt, setOpenPrompt] = useState(false);

  async function load() {
    const params = new URLSearchParams({ kind, id: entityId });
    if (storyId) params.set("storyId", storyId);
    const response = await fetch(`/api/images?${params}`, { cache: "no-store" });
    const payload = (await response.json()) as ImagePayload & { error?: string };
    if (!response.ok) throw new Error(payload.error || "Could not read the image.");
    setData(payload);
  }

  useEffect(() => {
    void load().catch((caught) => setError(caught instanceof Error ? caught.message : "Could not read the image."));
    // Load once for this entity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId, kind, storyId]);

  async function generate() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/images", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, entityId, storyId }),
      });
      const payload = (await response.json()) as ImagePayload & { error?: string };
      if (!response.ok) throw new Error(payload.error || "The image could not be painted.");
      setData(payload);
      setOpenPrompt(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The image could not be painted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="portrait-panel">
      <div className="portrait-frame">
        {data?.image ? (
          // Vault images are served by the app, not a public CDN.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.image.href} alt={title} />
        ) : (
          <div className="portrait-empty">
            <p>{kind === "scene" ? "No scene image yet." : "No portrait yet."}</p>
            <p className="note">Images are painted only when you ask.</p>
          </div>
        )}
      </div>
      <div className="portrait-actions">
        <button className="button primary" type="button" onClick={() => void generate()} disabled={busy}>
          {busy ? "Painting…" : data?.image ? "Regenerate" : kind === "scene" ? "Paint this scene" : "Paint portrait"}
        </button>
        <button className="button" type="button" onClick={() => setOpenPrompt((value) => !value)}>
          {openPrompt ? "Hide prompt" : "Show prompt"}
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {openPrompt && data ? (
        <div className="prompt-box">
          <p className="kicker">Composed prompt</p>
          {data.composed.layers.map((layer) => (
            <p key={layer.id}>
              <strong>{layer.label}.</strong> {layer.text}
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}
