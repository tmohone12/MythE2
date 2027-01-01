"use client";

import Link from "next/link";
import { use } from "react";
import { DefinitionBlocks, LinkedBlocks } from "@/components/DefinitionBlocks";
import { MissingWorld } from "@/components/MissingWorld";
import { PlayerShell } from "@/components/PlayerShell";
import { useAppData } from "@/components/AppData";
import { getFileBySlug, getType } from "@/world/lookup";
import { filePage } from "@/world/resolve";

export default function PlacePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { world } = useAppData();
  const file = getFileBySlug(world, slug);
  const type = file ? getType(world, file.typeId) : undefined;
  if (!file || type?.designation !== "place") return <MissingWorld />;
  const page = filePage(world, file);

  return (
    <PlayerShell>
      <main className="page narrow">
        <p className="kicker">Place</p>
        <h1>{page.name}</h1>
        <p className="prose narration">{page.explanation}</p>
        <DefinitionBlocks groups={page.definitions} />
        <LinkedBlocks groups={page.links} />
        {page.referencedBy.length > 0 ? (
          <>
            <h2>Tied to this place</h2>
            <div className="card-grid">
              {page.referencedBy.map((item) => (
                <Link key={item.slug} className="card" href={item.href}>
                  <strong>{item.name}</strong>
                  <span>{item.typeName}</span>
                </Link>
              ))}
            </div>
          </>
        ) : null}
        <p className="meta" style={{ marginTop: 40 }}>
          <Link href="/">Back to the world</Link>
        </p>
      </main>
    </PlayerShell>
  );
}
