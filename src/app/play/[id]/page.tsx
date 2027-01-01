"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { PlayScreen } from "@/components/PlayScreen";
import { useAppData } from "@/components/AppData";
import { getClientStore } from "@/storage/client";
import type { StoryMessage, StoryRecord } from "@/storage/types";

export default function PlayStoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { ready } = useAppData();
  const [story, setStory] = useState<StoryRecord | null>(null);
  const [messages, setMessages] = useState<StoryMessage[] | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void (async () => {
      const store = await getClientStore();
      const saved = await store.getStory(id);
      if (cancelled) return;
      if (!saved) {
        setMissing(true);
        return;
      }
      setStory(saved);
      setMessages(await store.listMessages(id));
    })();
    return () => {
      cancelled = true;
    };
  }, [id, ready]);

  if (missing) {
    return (
      <main className="page">
        <p className="kicker">Missing</p>
        <h1>That story is gone</h1>
        <p className="lede">Start a new one from Play.</p>
        <p className="meta">
          <Link href="/play">Back to stories</Link>
        </p>
      </main>
    );
  }

  if (!story || !messages) {
    return (
      <main className="page">
        <p className="note">Opening the story…</p>
      </main>
    );
  }

  return <PlayScreen story={story} initialMessages={messages} />;
}
