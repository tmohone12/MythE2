"use client";

import Link from "next/link";
import { use } from "react";
import { DefinitionBlocks, LinkedBlocks } from "@/components/DefinitionBlocks";
import { MissingWorld } from "@/components/MissingWorld";
import { PlayerShell } from "@/components/PlayerShell";
import { useAppData } from "@/components/AppData";
import { getFile, getFileBySlug, getType } from "@/world/lookup";
import { filePage } from "@/world/resolve";
import { ancestorPlaces, childrenOf, placeKindOf, worldPlaceLookup } from "@/world/places";

export default function PlacePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { world } = useAppData();
  const file = getFileBySlug(world, slug);
  const type = file ? getType(world, file.typeId) : undefined;
  if (!file || type?.designation !== "place") return <MissingWorld />;
  const page = filePage(world, file);
  const chain = ancestorPlaces(worldPlaceLookup(world), file.id);
  const kind = placeKindOf(file);
  const children = childrenOf(world, file.id);

  return (
    <PlayerShell>
      <main className="page narrow">
        <p className="kicker">{kind ? `Place · ${kind}` : "Place"}</p>
        {chain.length > 1 ? (
          <p className="place-breadcrumb">
            {chain
              .slice()
              .reverse()
              .map((node, index) => {
                const crumb = getFile(world, node.id);
                return (
                  <span key={node.id}>
                    {index > 0 ? " › " : ""}
                    {crumb ? <Link href={`/places/${crumb.slug}`}>{node.name}</Link> : node.name}
                  </span>
                );
              })}
          </p>
        ) : null}
        <h1>{page.name}</h1>
        <p className="prose narration">{page.explanation}</p>
        {children.length > 0 ? (
          <>
            <h2>Inside this place</h2>
            <div className="place-tree">
              {children.map((child) => (
                <Link key={child.id} className="place-tree-row" href={`/places/${child.slug}`}>
                  <strong>{child.name}</strong>
                  <span>{placeKindOf(child) || "place"}</span>
                </Link>
              ))}
            </div>
          </>
        ) : null}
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
