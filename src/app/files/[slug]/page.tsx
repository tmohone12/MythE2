import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DefinitionBlocks, LinkedBlocks } from "@/components/DefinitionBlocks";
import { PlayerShell } from "@/components/PlayerShell";
import { loadWorld } from "@/server/store";
import { getFileBySlug, getType, playerHref } from "@/world/lookup";
import { filePage } from "@/world/resolve";

export default async function WorldFilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const world = await loadWorld();
  const file = getFileBySlug(world, slug);
  if (!file) notFound();
  const type = getType(world, file.typeId);
  if (type?.designation === "character" || type?.designation === "place") {
    redirect(playerHref(world, file));
  }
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
