"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatPlayerAction, parseComposerCommand, type ActionMode } from "@/story/actions";
import { StoryText } from "./StoryText";

interface Message {
  id: string;
  role: "player" | "narrator";
  content: string;
  actionMode?: ActionMode | null;
}

const PLACEHOLDERS: Record<ActionMode, string> = {
  do: "What do you do?",
  say: "What do you say?",
  story: "What happens next?",
};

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
  const [mode, setMode] = useState<ActionMode>("do");
  const [composing, setComposing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [live, setLive] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, live, composing]);

  useEffect(() => {
    if (started.current || initialMessages.length > 0) return;
    started.current = true;
    void stream(`/api/stories/${storyId}/open`);
  }, [initialMessages.length, storyId]);

  useEffect(() => {
    if (composing) input.current?.focus();
  }, [composing]);

  async function stream(url: string, body?: { text: string; mode: ActionMode }) {
    setBusy(true);
    setError("");
    setLive("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(payload?.error || "The narrator could not answer. Try again in a moment.");
        return false;
      }
      if (!response.body) {
        setError("The narrator could not answer. Try again in a moment.");
        return false;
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
      return true;
    } catch {
      setError("The narrator could not answer. Check the connection and try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sendTurn(text: string, actionMode: ActionMode) {
    const formatted = formatPlayerAction(actionMode, text);
    setDraft("");
    setComposing(false);
    setMessages((current) => [
      ...current,
      { id: `player-${Date.now()}`, role: "player", content: formatted, actionMode },
    ]);
    await stream(`/api/stories/${storyId}/turn`, { text, mode: actionMode });
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const command = parseComposerCommand(draft);
    if (command.mode) {
      setMode(command.mode);
      setDraft(command.rest);
      return;
    }
    if (command.command === "continue") {
      setDraft("");
      setComposing(false);
      await stream(`/api/stories/${storyId}/continue`);
      return;
    }
    const text = draft.trim();
    if (!text) return;
    await sendTurn(text, mode);
  }

  async function onContinue() {
    if (busy) return;
    setComposing(false);
    await stream(`/api/stories/${storyId}/continue`);
  }

  async function onRetry() {
    if (busy) return;
    setComposing(false);
    setMessages((current) => (current.at(-1)?.role === "narrator" ? current.slice(0, -1) : current));
    await stream(`/api/stories/${storyId}/retry`);
  }

  async function onUndo() {
    if (busy) return;
    setComposing(false);
    setError("");
    try {
      const response = await fetch(`/api/stories/${storyId}/undo`, { method: "POST" });
      const payload = (await response.json()) as { messages?: Message[]; error?: string };
      if (!response.ok || !payload.messages) {
        setError(payload.error || "The last turn could not be undone.");
        return;
      }
      setMessages(
        payload.messages.map((message) => ({
          id: message.id,
          role: message.role,
          content: message.content,
          actionMode: message.actionMode ?? null,
        })),
      );
    } catch {
      setError("The last turn could not be undone.");
    }
  }

  const canUndo = messages.length > 1 && !busy;
  const canRetry = messages.at(-1)?.role === "narrator" && !busy;

  return (
    <div className="play-shell">
      <header className="play-top">
        <button
          className="icon-button"
          type="button"
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          onClick={() => setMenuOpen((value) => !value)}
        >
          <span />
          <span />
          <span />
        </button>
        <p className="play-title">{characterName}</p>
        <div className="play-tools">
          <button className="text-button" type="button" onClick={() => void onUndo()} disabled={!canUndo}>
            Undo
          </button>
          <button className="text-button" type="button" onClick={() => void onRetry()} disabled={!canRetry}>
            Retry
          </button>
        </div>
        {menuOpen ? (
          <div className="menu-panel play-menu">
            <Link href="/" onClick={() => setMenuOpen(false)}>
              World
            </Link>
            <Link href="/play" onClick={() => setMenuOpen(false)}>
              Stories
            </Link>
            <Link href="/builder" onClick={() => setMenuOpen(false)}>
              Builder
            </Link>
          </div>
        ) : null}
      </header>

      <main className="play-page">
        <div className="play-log">
          {messages.map((message) =>
            message.role === "player" ? (
              <p
                key={message.id}
                className={message.actionMode === "story" ? "player-line story-action" : "player-line"}
              >
                {message.actionMode && message.actionMode !== "story" ? (
                  <span className="action-tag">{message.actionMode === "say" ? "Say" : "Do"}</span>
                ) : null}
                {message.content}
              </p>
            ) : (
              <StoryText key={message.id} text={message.content} />
            ),
          )}
          {live ? <StoryText text={live} /> : null}
          {busy && !live ? <p className="note">The story is writing…</p> : null}
          <div ref={bottom} />
          {error ? <p className="error">{error}</p> : null}
        </div>

        <div className="play-dock">
          {composing ? (
            <form className="play-compose" onSubmit={onSubmit}>
              <div className="mode-row">
                {(["do", "say", "story"] as const).map((item) => (
                  <button
                    key={item}
                    className={item === mode ? "mode-chip active" : "mode-chip"}
                    type="button"
                    onClick={() => setMode(item)}
                  >
                    {item === "do" ? "Do" : item === "say" ? "Say" : "Story"}
                  </button>
                ))}
                <button className="text-button" type="button" onClick={() => setComposing(false)}>
                  Close
                </button>
              </div>
              <div className="compose-row">
                <textarea
                  ref={input}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                  rows={2}
                  placeholder={PLACEHOLDERS[mode]}
                  disabled={busy}
                />
                <button className="send-button" type="submit" disabled={busy || !draft.trim()} aria-label="Send">
                  Send
                </button>
              </div>
            </form>
          ) : (
            <div className="command-row">
              <button className="command" type="button" onClick={() => setComposing(true)} disabled={busy}>
                Take a turn
              </button>
              <button className="command" type="button" onClick={() => void onContinue()} disabled={busy || messages.length === 0}>
                Continue
              </button>
              <button className="command" type="button" onClick={() => void onRetry()} disabled={!canRetry}>
                Retry
              </button>
              <button className="command" type="button" onClick={() => void onUndo()} disabled={!canUndo}>
                Undo
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
