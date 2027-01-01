"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getClientStore } from "@/storage/client";
import type { PlayRecordView } from "@/storage/types";

export default function EditPlayRecordPage({ params }: { params: Promise<{ storyId: string; slug: string }> }) {
  const { storyId, slug } = use(params);
  const router = useRouter();
  const [record, setRecord] = useState<PlayRecordView | null>(null);
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const store = await getClientStore();
      const records = await store.listPlayRecords();
      const found = records.find((item) => item.storyId === storyId && item.slug === slug) ?? null;
      setRecord(found);
      setName(found?.name ?? "");
      const text = found?.values.bio ?? found?.values.explanation ?? "";
      setBio(typeof text === "string" ? text : "");
    })().catch((caught) => setError(caught instanceof Error ? caught.message : "Could not open that record."));
  }, [storyId, slug]);

  if (!record && !error) {
    return (
      <main className="page">
        <p className="loading-state">Opening the record…</p>
      </main>
    );
  }

  return (
    <main className="page">
      <p className="builder-banner">Created during play</p>
      <h1>{record?.name ?? "Missing record"}</h1>
      <p className="lede">The narrator made this record in one story. Editing it does not change the shared world.</p>
      {record ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setError("");
            void (async () => {
              try {
                const store = await getClientStore();
                const key = record.typeId === "type-character" ? "bio" : "explanation";
                await store.savePlayRecord(storyId, record.id, { name, values: { [key]: bio } });
                router.push("/builder");
              } catch (caught) {
                setError(caught instanceof Error ? caught.message : "Could not save.");
              } finally {
                setBusy(false);
              }
            })();
          }}
        >
          <label>
            Name
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>
            Description
            <textarea value={bio} onChange={(event) => setBio(event.target.value)} rows={6} />
          </label>
          <div className="actions">
            <button className="button" type="submit" disabled={busy}>Save changes</button>
            <button
              className="button danger"
              type="button"
              disabled={busy}
              onClick={() => {
                void (async () => {
                  try {
                    const store = await getClientStore();
                    await store.deletePlayRecord(storyId, record.id);
                    router.push("/builder");
                  } catch (caught) {
                    setError(caught instanceof Error ? caught.message : "Could not delete.");
                  }
                })();
              }}
            >
              Delete record
            </button>
          </div>
        </form>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      <p className="meta"><Link href="/builder">Back to builder</Link></p>
    </main>
  );
}
