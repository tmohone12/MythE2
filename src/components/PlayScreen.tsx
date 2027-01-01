"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAppData } from "@/components/AppData";
import { SAMPLE_CAMPAIGN_ID } from "@/engine/migrate";
import { getClientStore } from "@/storage/client";
import type { StoryMessage, StoryRecord } from "@/storage/types";
import { formatPlayerAction, parseComposerCommand, type ActionMode } from "@/story/actions";
import { findMentionedPlace } from "@/story/context";
import { undoLastTurn, withoutLastNarrator } from "@/story/history";
import { newId } from "@/world/ids";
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

function toView(message: StoryMessage): Message {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    actionMode: message.action_mode,
  };
}

function toStored(message: Message): StoryMessage {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    action_mode: message.actionMode ?? null,
  };
}

export function PlayScreen({
  story,
  initialMessages,
}: {
  story: StoryRecord;
  initialMessages: StoryMessage[];
}) {
  const { world, refreshStories } = useAppData();
  const [messages, setMessages] = useState<Message[]>(initialMessages.map(toView));
  const [placeId, setPlaceId] = useState(story.place_id);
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
  const storyRef = useRef(story);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, live, composing]);

  useEffect(() => {
    if (started.current || initialMessages.length > 0) return;
    started.current = true;
    void narrate("open", messages, placeId);
    // Opening runs once for a new story.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMessages.length, story.id]);

  useEffect(() => {
    if (composing) input.current?.focus();
  }, [composing]);

  async function persist(nextMessages: Message[], nextPlace = placeId) {
    const store = await getClientStore();
    const previousPlace = storyRef.current.place_id;
    const nextStory = {
      ...storyRef.current,
      place_id: nextPlace,
      updated_at: new Date().toISOString(),
    };
    storyRef.current = nextStory;
    await store.saveStory(nextStory);
    await store.saveMessages(nextStory.id, nextMessages.map(toStored));
    if (nextPlace && nextPlace !== previousPlace) {
      const lastPlayer = [...nextMessages].reverse().find((message) => message.role === "player");
      await store.commitTurn({
        turnId: lastPlayer?.id ?? newId("turn"),
        idempotencyKey: `story:${nextStory.id}:move:${lastPlayer?.id ?? "open"}:${nextPlace}`,
        campaignId: SAMPLE_CAMPAIGN_ID,
        changes: [{ kind: "move", entityId: nextStory.character_id, locationId: nextPlace }],
      });
    }
    await refreshStories();
  }

  async function narrate(
    kind: "open" | "turn" | "continue" | "retry",
    history: Message[],
    nextPlace: string | null,
    body?: { text: string; mode: ActionMode },
  ) {
    setBusy(true);
    setError("");
    setLive("");
    try {
      const store = await getClientStore();
      const narrator = await store.loadNarrator();
      const response = await fetch("/api/narrate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind,
          text: body?.text,
          mode: body?.mode,
          world,
          characterId: story.character_id,
          characterSlug: story.character_slug,
          placeId: nextPlace,
          history: history.map(toStored),
          provider: narrator.provider,
          keys: narrator.keys,
        }),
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
        const next = [
          ...history,
          { id: newId("msg"), role: "narrator" as const, content: finished, actionMode: null },
        ];
        setMessages(next);
        await persist(next, nextPlace);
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
    const mentioned = findMentionedPlace(world, formatted);
    const nextPlace = mentioned?.id ?? placeId;
    const next = [
      ...messages,
      { id: newId("msg"), role: "player" as const, content: formatted, actionMode },
    ];
    setDraft("");
    setComposing(false);
    setMessages(next);
    setPlaceId(nextPlace);
    await persist(next, nextPlace);
    await narrate("turn", next, nextPlace, { text, mode: actionMode });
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
      await narrate("continue", messages, placeId);
      return;
    }
    const text = draft.trim();
    if (!text) return;
    await sendTurn(text, mode);
  }

  async function onContinue() {
    if (busy) return;
    setComposing(false);
    await narrate("continue", messages, placeId);
  }

  async function onRetry() {
    if (busy) return;
    setComposing(false);
    const next = withoutLastNarrator(messages.map(toStored)).map(toView);
    setMessages(next);
    await persist(next);
    await narrate("retry", next, placeId);
  }

  async function onUndo() {
    if (busy) return;
    setComposing(false);
    setError("");
    const next = undoLastTurn(messages.map(toStored)).map(toView);
    setMessages(next);
    await persist(next);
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
