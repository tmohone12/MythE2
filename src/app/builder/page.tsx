"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAppData } from "@/components/AppData";
import { filesOfType } from "@/world/lookup";
import { PlaceTree } from "@/components/PlaceTree";
import { getClientStore } from "@/storage/client";
import type { PlayRecordView } from "@/storage/types";

export default function BuilderHomePage() {
  const { world, restoreSample } = useAppData();
  const [busy, setBusy] = useState(false);
  const [playRecords, setPlayRecords] = useState<PlayRecordView[]>([]);

  useEffect(() => {
    void getClientStore().then((store) => store.listPlayRecords()).then(setPlayRecords).catch(() => setPlayRecords([]));
  }, []);

  async function onRestore() {
    setBusy(true);
    try {
      await restoreSample();
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page wide">
      <p className="builder-banner">World builder</p>
      <h1>Files</h1>
      <p className="lede">
        This is the workshop. Players never see these tools. Edit a shared culture here and every character who belongs to it will show the new wording.
      </p>
      <div className="actions">
        <Link className="button" href="/builder/files/new">
          New file
        </Link>
        <Link className="button" href="/builder/types/new">
          New file type
        </Link>
        <Link className="button" href="/builder/story">
          Story look
        </Link>
        <Link className="button" href="/builder/narrator">
          Narrator
        </Link>
        <Link className="button" href="/builder/story-settings">
          Story settings
        </Link>
        <button className="button" type="button" onClick={() => void onRestore()} disabled={busy}>
          {busy ? "Restoring…" : "Restore sample world"}
        </button>
      </div>

      <section>
        <h2 className="group-title">Created during play</h2>
        {playRecords.length === 0 ? <p className="note">The narrator has not added records yet.</p> : null}
        {playRecords.map((record) => (
          <Link key={`${record.storyId}-${record.id}`} className="row-link" href={`/builder/play/${record.storyId}/${record.slug}`}>
            <strong>{record.name}</strong>
            <span>Created by narrator · Edit</span>
          </Link>
        ))}
      </section>

      {world.types.map((type) => {
        const files = filesOfType(world, type.id);
        return (
          <section key={type.id}>
            <h2 className="group-title">
              {type.name}
              {type.builtIn ? "" : " · custom"}
            </h2>
            {files.length === 0 ? <p className="note">No files yet.</p> : null}
            {type.designation === "place" ? (
              <PlaceTree world={world} hrefFor={(slug) => `/builder/files/${slug}`} />
            ) : (
              files.map((file) => (
                <Link key={file.id} className="row-link" href={`/builder/files/${file.slug}`}>
                  <strong>{file.name}</strong>
                  <span>Edit</span>
                </Link>
              ))
            )}
          </section>
        );
      })}
    </main>
  );
}
