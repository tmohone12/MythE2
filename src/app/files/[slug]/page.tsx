"use client";

import Link from "next/link";
import { use, useEffect } from "react";
import { useRouter } from "next/navigation";
import { DefinitionBlocks, LinkedBlocks } from "@/components/DefinitionBlocks";
import { MissingWorld } from "@/components/MissingWorld";
import { PlayerShell } from "@/components/PlayerShell";
import { useAppData } from "@/components/AppData";
import { getFileBySlug, getType, playerHref } from "@/world/lookup";
import { filePage } from "@/world/resolve";

export default function WorldFilePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();
  const { world } = useAppData();
  const file = getFileBySlug(world, slug);
  const type = file ? getType(world, file.typeId) : undefined;
  const redirectTo =
    file && (type?.designation === "character" || type?.designation === "place") ? playerHref(world, file) : null;

  useEffect(() => {
    if (redirectTo) router.replace(redirectTo);
  }, [redirectTo, router]);

  if (!file) return <MissingWorld />;
  if (redirectTo) return null;
  const page = filePage(world, file);

  return (
    <PlayerShell>
      <main className="page narrow">
        <p className="kicker">{page.typeName}</p>
        <h1>{page.name}</h1>
        {page.explanation ? <p className="prose narration">{page.explanation}</p> : null}
        {page.body.map((item) => (
          <section key={item.label}>
            <h2>{item.label}</h2>
            <p className="prose narration">{item.text}</p>
          </section>
        ))}
        <DefinitionBlocks groups={page.definitions} />
        <LinkedBlocks groups={page.links} />
        {page.referencedBy.length > 0 ? (
          <>
            <h2>Named by</h2>
            <div className="card-grid">
              {page.referencedBy.map((item) => (
                <Link key={`${item.slug}-${item.name}`} className="card" href={item.href}>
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
