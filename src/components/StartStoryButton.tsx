"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function StartStoryButton({ characterSlug, label }: { characterSlug: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/stories", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ characterSlug }),
      });
      const payload = (await response.json()) as { id?: string; error?: string };
      if (!response.ok || !payload.id) {
        setError(payload.error || "The story could not start. Try again.");
        return;
      }
      router.push(`/play/${payload.id}`);
    } catch {
      setError("The story could not start. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button className="button primary" type="button" onClick={start} disabled={busy}>
        {busy ? "Starting…" : label}
      </button>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}
