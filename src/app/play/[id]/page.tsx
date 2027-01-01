"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { PlayScreen } from "@/components/PlayScreen";
import { useAppData } from "@/components/AppData";
import { getClientStore } from "@/storage/client";
import type { SceneView } from "@/storage/types";

export default function PlayStoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { ready } = useAppData();
  const [scene, setScene] = useState<SceneView | null>(null);
  const [failed,setFailed] = useState(false);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setScene(null);
    setMissing(false);
    setFailed(false);
    void (async () => {
      const store = await getClientStore();
      const saved = await store.scene(id);
      if (cancelled) return;
      if (!saved) {
        setMissing(true);
        return;
      }
      setScene(saved);
    })().catch(() => { if (!cancelled) setFailed(true); });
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

  if (failed) {
    return (
      <main className="page">
        <p className="error-state">Unable to read the story files. Check the vault before continuing.</p>
      </main>
    );
  }
  if (!scene) {
    return (
      <main className="page">
        <p className="loading-state">Opening the story…</p>
      </main>
    );
  }

  return <PlayScreen key={id} initial={scene} />;
}