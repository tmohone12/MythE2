"use client";

import { useEffect, useRef, useState } from "react";
import { StoryText } from "./StoryText";

interface Message {
  id: string;
  role: "player" | "narrator";
  content: string;
}

export function PlayScreen({
  storyId,
  characterName,
  initialMessages,
}: {
  storyId: string;
  characterName: string;
  initialMessages: Message[];
}) {
  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState("");
  const [live, setLive] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, live]);

  useEffect(() => {
    if (started.current || initialMessages.length > 0) return;
    started.current = true;
    void stream(`/api/stories/${storyId}/open`);
  }, [initialMessages.length, storyId]);

  async function stream(url: string, text?: string) {
    setBusy(true);
    setError("");
    setLive("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: text ? { "content-type": "application/json" } : undefined,
        body: text ? JSON.stringify({ text }) : undefined,
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(payload?.error || "The narrator could not answer. Try again in a moment.");
        return;
      }
      if (!response.body) {
        setError("The narrator could not answer. Try again in a moment.");
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let full = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        full += decoder.decode(value, { stream: true });
        setLive(full);
      }
      const finished = full.trim();
      if (finished) {
        setMessages((current) => [
          ...current,
          { id: `live-${Date.now()}`, role: "narrator", content: finished },
        ]);
      }
      setLive("");
    } catch {
      setError("The narrator could not answer. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    setMessages((current) => [...current, { id: `player-${Date.now()}`, role: "player", content: text }]);
    await stream(`/api/stories/${storyId}/turn`, text);
  }

  return (
    <main className="play-page">
      <p className="kicker">Playing as {characterName}</p>
      <div className="play-log">
        {messages.map((message) =>
          message.role === "player" ? (
            <p key={message.id} className="player-line">
              {message.content}
            </p>
          ) : (
            <StoryText key={message.id} text={message.content} />
          ),
        )}
        {live ? <StoryText text={live} /> : null}
        {busy && !live ? <p className="note">The story is opening…</p> : null}
        <div ref={bottom} />
        {error ? <p className="error">{error}</p> : null}
      </div>
      <form className="play-compose" onSubmit={onSubmit}>
        <label>
          What do you do?
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={3}
            disabled={busy}
          />
        </label>
        <button className="button" type="submit" disabled={busy || !draft.trim()}>
          Continue
        </button>
      </form>
    </main>
  );
}
