"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { PlayerShell } from "@/components/PlayerShell";
import { useAppData } from "@/components/AppData";
import { getClientStore } from "@/storage/client";
import type { PlayRecordView } from "@/storage/types";
import { getFile } from "@/world/lookup";

export default function PlayRecordPage({ params }: { params: Promise<{ id: string; slug: string }> }) {
  const { id, slug } = use(params);
  const { world } = useAppData();
  const [record, setRecord] = useState<PlayRecordView | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const store = await getClientStore();
      const scene = await store.scene(id);
      const found = scene?.playRecords?.find((item) => item.slug === slug) ?? null;
      if (cancelled) return;
      if (!found) setMissing(true);
      else setRecord(found);
    })().catch(() => {
      if (!cancelled) setMissing(true);
    });
    return () => {
      cancelled = true;
    };
  }, [id, slug]);

  if (missing) {
    return (
      <PlayerShell>
        <main className="page narrow">
          <p className="kicker">Missing</p>
          <h1>That record is gone</h1>
          <p className="meta"><Link href={`/play/${id}`}>Back to the story</Link></p>
        </main>
      </PlayerShell>
    );
  }

  if (!record) {
    return (
      <PlayerShell>
        <main className="page narrow">
          <p className="loading-state">Opening the record…</p>
        </main>
      </PlayerShell>
    );
  }

  const nameOf = (value: string | number | string[] | null) => {
    if (typeof value !== "string" || !value.trim()) return "";
    return getFile(world, value)?.name ?? value;
  };
  const lines = [
    ["Description", record.values.bio ?? record.values.explanation],
    ["Appearance", record.values.appearance],
    ["Role", record.values.socialRank],
    ["Race", nameOf(record.values.race ?? null)],
    ["Culture", nameOf(record.values.culture ?? null)],
    ["Bloodlines", Array.isArray(record.values.bloodlines) ? record.values.bloodlines.map((id) => nameOf(id)).filter(Boolean).join(", ") : ""],
    ["Place", nameOf(record.values.home ?? record.values.parent ?? null)],
    ["Persona", record.values.persona],
  ].filter((item) => typeof item[1] === "string" && String(item[1]).trim());

  return (
    <PlayerShell>
      <main className="page narrow">
        <p className="kicker">Created during play</p>
        <h1>{record.name}</h1>
        {lines.map(([label, value]) => (
          <p key={String(label)} className="lede"><strong>{label}.</strong> {String(value)}</p>
        ))}
        <p className="record-actions">
          <Link href={`/play/${id}`}>Back to the story</Link>
          <Link href={`/builder/play/${record.storyId}/${record.slug}`}>Edit in builder</Link>
        </p>
      </main>
    </PlayerShell>
  );
}
