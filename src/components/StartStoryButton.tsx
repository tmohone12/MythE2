"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAppData } from "@/components/AppData";
import { getClientStore } from "@/storage/client";
import { newId } from "@/world/ids";
import { getFileBySlug } from "@/world/lookup";
import { charactersIn } from "@/world/resolve";

export function StartStoryButton({ characterSlug, label }: { characterSlug: string; label: string }) {
  const router = useRouter();
  const { world, refreshStories, ready } = useAppData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setBusy(true);
    setError("");
    try {
      const character = getFileBySlug(world, characterSlug);
      const allowed = charactersIn(world).some((file) => file.slug === characterSlug);
      if (!character || !allowed) {
        setError("Choose a character from this world.");
        return;
      }
      const store = await getClientStore();
      const id = newId("story");
      await store.start(id,character.id);
      await refreshStories();
      router.push(`/play/${id}`);
    } catch {
      setError("The story could not start. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button className="button primary" type="button" onClick={() => void start()} disabled={!ready || busy}>
        {busy ? "Starting…" : label}
      </button>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}