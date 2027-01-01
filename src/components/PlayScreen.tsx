"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAppData } from "@/components/AppData";
import type { SceneView } from "@/storage/types";
import { parseComposerCommand, type ActionMode } from "@/story/actions";
import { newId } from "@/world/ids";
import { StoryText } from "./StoryText";

const PLACEHOLDERS: Record<ActionMode, string> = {
  do: "What do you do?",
  say: "What do you say?",
  story: "What happens next?",
};

export function PlayScreen({ initial }: { initial: SceneView }) {
  const { world, refreshStories } = useAppData();
  const [current, setCurrent] = useState(initial);
  const {story, messages, latest} = current;
  const placeId = story.place_id;
  const receipt = latest?.receipt;
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<ActionMode>("do");
  const [composing, setComposing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);


  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy, composing]);

  useEffect(() => {
    if (started.current || initial.messages.length > 0) return;
    started.current = true;
    void narrate("open");
    // Opening runs once for a new story.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.messages.length, story.id]);

  useEffect(() => {
    if (composing) input.current?.focus();
  }, [composing]);

  async function narrate(kind: "open" | "turn" | "retry" | "undo" | "continue", body?: {text:string;mode:ActionMode}) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/narrate", {
        method:"POST", headers:{"content-type":"application/json"},
        body: JSON.stringify({kind, storyId:story.id, revision:current.revision, requestId:newId("request"), ...body}),
      });
      const result = await response.json();
      if (!response.ok) { setError(result.error || "Could not save turn."); return false; }
      setCurrent(result);
      void refreshStories().catch(() => setError("Saved. Reload to update the library."));
      return true;
    } catch {
      setError("Turn not confirmed. Reload before continuing.");
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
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
      await narrate("continue");
      return;
    }
    const text = draft.trim();
    if (!text) return;
    setComposing(false);
    if (await narrate("turn", { text, mode })) setDraft("");
    else setComposing(true);
  }

  async function onContinue() {
    if (busy) return;
    setComposing(false);
    await narrate("continue");
  }

  async function onRetry() {
    if (busy) return;
    setComposing(false);
    await narrate("retry");
  }

  async function onUndo() {
    setComposing(false);
    await narrate("undo");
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
        <p className="play-title">{story.character_name}</p>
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
                className={message.action_mode === "story" ? "player-line story-action" : "player-line"}
              >
                {message.action_mode && message.action_mode !== "story" ? (
                  <span className="action-tag">{message.action_mode === "say" ? "Say" : "Do"}</span>
                ) : null}
                {message.content}
              </p>
            ) : (
              <StoryText key={message.id} text={message.content} />
            ),
          )}
          {busy ? <p className="note">The story is writing…</p> : null}
          {receipt && latest ? (
            <details className="turn-receipt">
              <summary>Day {receipt.day} · {world.files.find(file => file.id === placeId)?.name} · {receipt.marks} marks · Inspect turn</summary>
              <p>{receipt.model} · {receipt.version} · {receipt.calls} model calls · {receipt.elapsedMs} ms</p>
              <p>Tools: {receipt.tools.join(", ") || "None"} · {receipt.historyIds.length} recent messages</p>
              <p>Sources: {receipt.sources.join(", ") || "None"} · {receipt.omitted} omitted</p>
              <p>Proposed: {receipt.proposed.map(change => change.kind).join(", ") || "None"}</p>
              <p>Committed: {latest.events.map(event => `${event.kind} (${event.id})`).join(", ") || "No changes"}</p>
              <p>Do: pay 2 marks to Lysara Vael · go to The Glass Harbor · wait 1 day</p>
            </details>
          ) : null}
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