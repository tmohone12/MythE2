"use client";

import Link from "next/link";
import { use } from "react";
import { DefinitionBlocks, LinkedBlocks } from "@/components/DefinitionBlocks";
import { MissingWorld } from "@/components/MissingWorld";
import { PlayerShell } from "@/components/PlayerShell";
import { StartStoryButton } from "@/components/StartStoryButton";
import { useAppData } from "@/components/AppData";
import { getFileBySlug, getType } from "@/world/lookup";
import { personaLines, personaOf } from "@/world/persona";
import { characterPage } from "@/world/resolve";

export default function CharacterPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { world } = useAppData();
  const file = getFileBySlug(world, slug);
  const type = file ? getType(world, file.typeId) : undefined;
  if (!file || type?.designation !== "character") return <MissingWorld />;
  const page = characterPage(world, file);
  const culture = page.definitions.find((group) => group.fieldKey === "culture")?.files[0];
  const race = page.definitions.find((group) => group.fieldKey === "race")?.files[0];

  return (
    <PlayerShell>
      <main className="page narrow">
        <p className="kicker">Character</p>
        <h1>{page.name}</h1>
        <p className="meta">{[race?.name, culture?.name].filter(Boolean).join(" · ")}</p>
        <StartStoryButton characterSlug={file.slug} label={`Play as ${page.name}`} />

        <h2>Bio</h2>
        <p className="prose narration">{page.bio}</p>

        <h2>Appearance</h2>
        <p className="prose narration">{page.appearance}</p>

        {personaLines(personaOf(file)).length > 0 ? (
          <>
            <h2>Persona</h2>
            {personaLines(personaOf(file)).map((row) => (
              <p key={row.label} className="prose narration"><strong>{row.label}.</strong> {row.text}</p>
            ))}
          </>
        ) : null}

        <DefinitionBlocks groups={page.definitions} />
        <LinkedBlocks groups={page.links} />

        <p className="meta" style={{ marginTop: 40 }}>
          <Link href="/">Back to the world</Link>
        </p>
      </main>
    </PlayerShell>
  );
}
