"use client";

import { useEffect, useState } from "react";
import { getClientStore } from "@/storage/client";

export default function StorySettingsPage() {
  const [ready, setReady] = useState(false);
  const [savedNote, setSavedNote] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    premise: "",
    tone: "",
    genre: "",
    pov: "",
    tense: "",
    contentStyle: "",
  });

  useEffect(() => {
    void (async () => {
      const store = await getClientStore();
      const story = await store.loadStorySettings();
      setForm({
        premise: story.premise ?? "",
        tone: story.tone ?? "",
        genre: story.genre ?? "",
        pov: story.pov ?? "",
        tense: story.tense ?? "",
        contentStyle: story.contentStyle ?? "",
      });
      setReady(true);
    })();
  }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSavedNote("");
    try {
      const store = await getClientStore();
      await store.saveStorySettings(form);
      setSavedNote("Story narration settings saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The story settings could not be saved.");
    }
  }

  if (!ready) {
    return (
      <main className="page narrow">
        <p className="note">Opening story settings…</p>
      </main>
    );
  }

  return (
    <main className="page narrow">
      <p className="builder-banner">World builder</p>
      <h1>Story settings</h1>
      <p className="lede">
        These settings tell the narrator how this story should sound. They stay with the story, not with a single character.
      </p>
      <form onSubmit={(event) => void onSubmit(event)} className="stack" style={{ marginTop: 28 }}>
        <label>
          Premise
          <textarea value={form.premise} onChange={(event) => setForm({ ...form, premise: event.target.value })} />
        </label>
        <label>
          Genre
          <input value={form.genre} onChange={(event) => setForm({ ...form, genre: event.target.value })} />
        </label>
        <label>
          Tone
          <input value={form.tone} onChange={(event) => setForm({ ...form, tone: event.target.value })} />
        </label>
        <label>
          Point of view
          <input value={form.pov} onChange={(event) => setForm({ ...form, pov: event.target.value })} />
        </label>
        <label>
          Tense
          <input value={form.tense} onChange={(event) => setForm({ ...form, tense: event.target.value })} />
        </label>
        <label>
          Content style
          <textarea value={form.contentStyle} onChange={(event) => setForm({ ...form, contentStyle: event.target.value })} />
        </label>
        {error ? <p className="error">{error}</p> : null}
        {savedNote ? <p className="ok">{savedNote}</p> : null}
        <div className="actions">
          <button className="button" type="submit">Save story settings</button>
        </div>
      </form>
    </main>
  );
}
