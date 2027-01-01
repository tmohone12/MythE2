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
  const { world, refreshStories } = useAppData();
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
      const story = {
        id: newId("story"),
        character_id: character.id,
        character_slug: character.slug,
        character_name: character.name,
        place_id: typeof character.values.home === "string" ? character.values.home : null,
        updated_at: new Date().toISOString(),
      };
      await store.saveStory(story);
      await store.saveMessages(story.id, []);
      await refreshStories();
      router.push(`/play/${story.id}`);
    } catch {
      setError("The story could not start. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button className="button primary" type="button" onClick={() => void start()} disabled={busy}>
        {busy ? "Starting…" : label}
      </button>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}
