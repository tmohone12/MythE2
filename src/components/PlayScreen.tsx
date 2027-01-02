"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAppData } from "@/components/AppData";
import type { SceneView, StoryMessage } from "@/storage/types";
import { formatPlayerAction, parseComposerCommand, type ActionMode } from "@/story/actions";
import { newId } from "@/world/ids";
import { StoryText } from "./StoryText";
import { PortraitPanel } from "./PortraitPanel";
import { placePathLabel, worldPlaceLookup } from "@/world/places";

const PLACEHOLDERS: Record<ActionMode, string> = {
  do: "What do you do?",
  say: "What do you say?",
  story: "What happens next?",
};

interface StreamEvent {
  event?: string;
  text?: string;
  scene?: SceneView;
  error?: string;
}

async function readTurnStream(
  response: Response,
  onDelta: (text: string) => void,
): Promise<SceneView> {
  if (!response.body) throw new Error("The narrator could not answer. Try again in a moment.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let scene: SceneView | null = null;
  const take = (line: string) => {
    if (!line.trim()) return;
    const payload = JSON.parse(line) as StreamEvent;
    if (payload.event === "delta" && payload.text) onDelta(payload.text);
    if (payload.event === "done" && payload.scene) scene = payload.scene;
    if (payload.event === "error") throw new Error(payload.error || "Could not save turn.");
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) take(line);
  }
  if (buffer.trim()) take(buffer);
  if (!scene) throw new Error("Turn not confirmed. Reload before continuing.");
  return scene;
}

export function PlayScreen({ initial }: { initial: SceneView }) {
  const { world, refreshStories } = useAppData();
  const [current, setCurrent] = useState(initial);
  const {story, messages, latest} = current;
  const placeId = story.place_id;
  const placeLookup = (id: string) => {
    const fromWorld = worldPlaceLookup(world)(id);
    if (fromWorld) return fromWorld;
    const created = current.playRecords?.find((record) => record.id === id && record.typeId === "type-place");
    if (!created) return undefined;
    return {
      id: created.id,
      name: created.name,
      parentId: typeof created.values.parent === "string" ? created.values.parent : null,
      kind: typeof created.values.kind === "string" ? created.values.kind : "",
    };
  };
  const placePath = placeId ? placePathLabel(placeLookup, placeId) : "";
  const receipt = latest?.receipt;
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<ActionMode>("do");
  const [composing, setComposing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [journalTab, setJournalTab] = useState<"threads" | "promises" | "chapters" | "world">("threads");
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [live, setLive] = useState("");
  const [pendingPlayer, setPendingPlayer] = useState<StoryMessage | null>(null);
  const [replacing, setReplacing] = useState(false);
  const started = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);


  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, live, pendingPlayer, busy, composing]);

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
    setLive("");
    setReplacing(kind === "retry");
    if (kind === "turn" && body) {
      setPendingPlayer({
        id: "pending-player",
        role: "player",
        content: formatPlayerAction(body.mode, body.text),
        action_mode: body.mode,
      });
    } else {
      setPendingPlayer(null);
    }
    try {
      const response = await fetch("/api/narrate", {
        method:"POST",
        headers:{"content-type":"application/json", accept:"application/x-ndjson"},
        body: JSON.stringify({kind, storyId:story.id, revision:current.revision, requestId:newId("request"), ...body}),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        setError(result?.error || "Could not save turn.");
        setPendingPlayer(null);
        setReplacing(false);
        setLive("");
        return false;
      }
      const scene = await readTurnStream(response, (chunk) => {
        setLive((currentLive) => currentLive + chunk);
      });
      setCurrent(scene);
      setPendingPlayer(null);
      setReplacing(false);
      setLive("");
      void refreshStories().catch(() => setError("Saved. Reload to update the library."));
      return true;
    } catch (caught) {
      setPendingPlayer(null);
      setReplacing(false);
      setLive("");
      setError(caught instanceof Error ? caught.message : "Turn not confirmed. Reload before continuing.");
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
    else {
      setDraft(draft);
      setMode(mode);
      setComposing(true);
    }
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
  const visible = replacing && messages.at(-1)?.role === "narrator" ? messages.slice(0, -1) : messages;
  const shown = pendingPlayer ? [...visible, pendingPlayer] : visible;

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
        <div className="play-heading">
          <p className="play-title">{story.character_name}</p>
          {placePath ? <p className="play-place">{placePath}</p> : null}
        </div>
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
            <Link href="/builder/story" onClick={() => setMenuOpen(false)}>
              Story look
            </Link>
            <button
              className="menu-link"
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setLogOpen(true);
              }}
            >
              Story log
            </button>
            <button
              className="menu-link"
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setJournalOpen(true);
              }}
            >
              Journal
            </button>
            <button
              className="menu-link"
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setSheetOpen(true);
              }}
            >
              Character
            </button>
          </div>
        ) : null}
      </header>

      <main className="play-page">
        <div className="play-log">
          <details className="scene-art">
            <summary className="note">Scene image</summary>
            <PortraitPanel entityId={story.id} kind="scene" storyId={story.id} title={story.character_name} />
          </details>
          {shown.map((message, index) =>
            message.role === "player" ? (
              <p
                key={message.id}
                className={message.action_mode === "story" ? "player-line story-action" : "player-line"}
              >
                {message.action_mode && message.action_mode !== "story" ? (
                  <span className="action-tag">{message.action_mode === "say" ? "Say" : "Do"}</span>
                ) : message.action_mode === "story" ? (
                  <span className="action-tag">Story</span>
                ) : null}
                <span className="player-line-text">{message.content}</span>
              </p>
            ) : (
              <div key={message.id}>
                <StoryText text={message.content} />
                {index === shown.length - 1 && (current.checks?.length || current.changes?.length) && !busy ? (
                  <div className="change-chips">
                    {(current.checks ?? []).map((check) => (
                      <span key={check.label} className="change-chip roll-chip">{check.label}</span>
                    ))}
                    {(current.changes ?? []).map((chip) =>
                      chip.href ? (
                        <Link key={`${chip.label}-${chip.recordId}`} className="change-chip" href={chip.href}>
                          {chip.label}
                        </Link>
                      ) : (
                        <span key={chip.label} className="change-chip">{chip.label}</span>
                      ),
                    )}
                  </div>
                ) : null}
              </div>
            ),
          )}
          {live ? <StoryText text={live} /> : null}
          {busy && !live ? <p className="note">The story is writing…</p> : null}
          {receipt && latest && !busy ? (
            <details className="turn-receipt">
              <summary>Day {receipt.day} · {placePath || world.files.find(file => file.id === placeId)?.name} · {receipt.marks} marks · Inspect turn</summary>
              <p>{receipt.version} · {receipt.calls} model calls · {receipt.elapsedMs} ms</p>
              <p>Tools: {receipt.tools.join(", ") || "None"} · {receipt.historyIds.length} recent messages</p>
              <p>Sources: {receipt.sources.join(", ") || "None"} · {receipt.omitted} omitted</p>
              {receipt.omittedDetails?.length ? <p>Omitted: {receipt.omittedDetails.join(", ")}</p> : null}
              <p>Proposed: {receipt.proposed.map(change => change.kind).join(", ") || "None"}</p>
              <p>Committed: {latest.events.map(event => `${event.kind} (${event.id})`).join(", ") || "No changes"}</p>
              {latest.events.filter(event => event.kind === "record_sim_tick").map(event => {
                const tick = (event.payload as { tick?: { candidates?: { id: string }[]; director?: { candidateIds?: string[]; why?: string; source?: string }; dice?: { label: string; result: number }[]; committedEventIds?: string[] } }).tick;
                return tick ? (
                  <p key={event.id}>
                    World clock: {tick.candidates?.length ?? 0} candidates · dice {(tick.dice ?? []).map(item => `${item.label}=${item.result}`).join(", ") || "none"} · director {tick.director?.source ?? "none"} picked {(tick.director?.candidateIds ?? []).join(", ") || "nothing"} ({tick.director?.why ?? "no reason"}) · committed {(tick.committedEventIds ?? []).join(", ") || "none"}
                  </p>
                ) : null;
              })}
              <p>Do: pay 2 marks to Lysara Vael · go to The Glass Harbor · wait 1 day</p>
              <p><a href={`/api/world-clock?storyId=${story.id}`}>World clock inspect</a></p>
            </details>
          ) : null}
          <div ref={bottom} />
          {error ? <p className="error">{error}</p> : null}
        </div>

        {sheetOpen ? (
          <div className="story-log journal-panel" role="dialog" aria-label="Character sheet">
            <div className="story-log-head">
              <h2>{current.sheet?.name ?? story.character_name}</h2>
              <button className="text-button" type="button" onClick={() => setSheetOpen(false)}>
                Close
              </button>
            </div>
            <p className="note">Condition: {current.sheet?.health ?? "healthy"}</p>
            {current.sheet?.injuries?.length ? <p>Injuries: {current.sheet.injuries.join(", ")}</p> : null}
            {current.sheet?.effects?.length ? <p>Effects: {current.sheet.effects.join(", ")}</p> : null}
            <p>Skills: {current.sheet?.skills || "none listed"}</p>
            <p>Marks: {current.sheet?.marks ?? 0}</p>
            <h3>Inventory</h3>
            {(current.sheet?.items ?? []).length === 0 ? <p className="note">Nothing carried.</p> : (
              <div className="journal-list">
                {(current.sheet?.items ?? []).map((item) => (
                  <article key={item.name} className="journal-card">
                    <h3>{item.name}{item.quantity > 1 ? ` ×${item.quantity}` : ""}{item.equipped ? " · equipped" : ""}</h3>
                    {item.description ? <p>{item.description}</p> : null}
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {journalOpen ? (
          <div className="story-log journal-panel" role="dialog" aria-label="Journal">
            <div className="story-log-head">
              <h2>Journal</h2>
              <button className="text-button" type="button" onClick={() => setJournalOpen(false)}>
                Close
              </button>
            </div>
            <div className="journal-tabs" role="tablist" aria-label="Journal sections">
              {(["threads", "promises", "chapters", "world"] as const).map((tab) => (
                <button
                  key={tab}
                  className={tab === journalTab ? "mode-chip active" : "mode-chip"}
                  type="button"
                  role="tab"
                  aria-selected={tab === journalTab}
                  onClick={() => setJournalTab(tab)}
                >
                  {tab === "threads" ? "Threads" : tab === "promises" ? "Promises" : tab === "chapters" ? "Chapters" : "World"}
                </button>
              ))}
            </div>
            {journalTab === "threads" ? (
              (current.journalView?.threads ?? []).length === 0 ? <p className="note">No threads yet.</p> : (
                <div className="journal-list">
                  {(current.journalView?.threads ?? []).map((thread) => (
                    <article key={thread.id} className="journal-card">
                      <div className="change-chips">
                        <span className="change-chip">{thread.status === "resolved" ? "Resolved" : "Open"} · {thread.kind}</span>
                      </div>
                      <h3>{thread.title}</h3>
                      <p>{thread.summary}</p>
                    </article>
                  ))}
                </div>
              )
            ) : null}
            {journalTab === "promises" ? (
              (current.journalView?.promises ?? []).length === 0 ? <p className="note">No promises yet.</p> : (
                <div className="journal-list">
                  {(current.journalView?.promises ?? []).map((promise) => (
                    <article key={promise.id} className="journal-card">
                      <div className="change-chips">
                        <span className="change-chip">{promise.overdue ? "Overdue" : promise.status}</span>
                      </div>
                      <h3>{promise.from} → {promise.to}</h3>
                      <p>{promise.what}</p>
                      {promise.due ? <p className="note">Due: {promise.due}</p> : null}
                    </article>
                  ))}
                </div>
              )
            ) : null}
            {journalTab === "world" ? (
              <>
                {(current.journalView?.world?.factions ?? []).length === 0 ? <p className="note">No factions recorded.</p> : (
                  <div className="journal-list">
                    {(current.journalView?.world?.factions ?? []).map((faction) => (
                      <article key={faction.id} className="journal-card">
                        <div className="change-chips">
                          <span className="change-chip">{faction.standing}</span>
                        </div>
                        <h3>{faction.name}</h3>
                        <div className="standing-meter" aria-label={`${faction.name} standing ${faction.standing}`}>
                          <span style={{ width: `${faction.meter}%` }} />
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                <h3 className="journal-subhead">News and rumors</h3>
                {(current.journalView?.world?.news ?? []).length === 0 ? <p className="note">No news has reached you yet.</p> : (
                  <div className="journal-list">
                    {(current.journalView?.world?.news ?? []).map((item) => (
                      <article key={item.id} className="journal-card">
                        <p className="kicker">Day {item.day}</p>
                        <p>{item.text}</p>
                      </article>
                    ))}
                  </div>
                )}
                <h3 className="journal-subhead">Known projects</h3>
                {(current.journalView?.world?.projects ?? []).length === 0 ? <p className="note">No known faction projects.</p> : (
                  <div className="journal-list">
                    {(current.journalView?.world?.projects ?? []).map((project) => (
                      <article key={project.id} className="journal-card">
                        <p className="kicker">{project.faction}</p>
                        <h3>{project.title}</h3>
                        <div className="standing-meter" aria-label={`${project.title} ${project.progress} percent`}>
                          <span style={{ width: `${project.progress}%` }} />
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </>
            ) : null}
            {journalTab === "chapters" ? (
              <>
                {current.journalView?.arcSummary ? <p className="journal-arc">{current.journalView.arcSummary}</p> : null}
                {(current.journalView?.chapters ?? []).length === 0 ? <p className="note">No closed chapters yet.</p> : (
                  <div className="journal-list">
                    {(current.journalView?.chapters ?? []).map((chapter) => (
                      <article key={chapter.number} className="journal-card">
                        <p className="kicker">Chapter {chapter.number}</p>
                        <h3>{chapter.title}</h3>
                        <p>{chapter.synopsis}</p>
                      </article>
                    ))}
                  </div>
                )}
              </>
            ) : null}
          </div>
        ) : null}

        {logOpen ? (
          <div className="story-log" role="dialog" aria-label="Story log">
            <div className="story-log-head">
              <h2>Story log</h2>
              <button className="text-button" type="button" onClick={() => setLogOpen(false)}>
                Close
              </button>
            </div>
            {(current.storyLog ?? []).length === 0 ? <p className="note">No lasting changes yet.</p> : null}
            {(current.storyLog ?? []).map((turn, index) => (
              <section key={turn.turnId} className="story-log-turn">
                <p className="kicker">Turn {index + 1}</p>
                <div className="change-chips">
                  {turn.changes.map((chip) =>
                    chip.href ? (
                      <Link key={`${turn.turnId}-${chip.label}`} className="change-chip" href={chip.href}>
                        {chip.label}
                      </Link>
                    ) : (
                      <span key={`${turn.turnId}-${chip.label}`} className="change-chip">{chip.label}</span>
                    ),
                  )}
                </div>
              </section>
            ))}
          </div>
        ) : null}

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
