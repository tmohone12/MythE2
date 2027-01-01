"use client";

import Link from "next/link";
import { use } from "react";
import { DefinitionBlocks, LinkedBlocks } from "@/components/DefinitionBlocks";
import { MissingWorld } from "@/components/MissingWorld";
import { PlayerShell } from "@/components/PlayerShell";
import { PortraitPanel } from "@/components/PortraitPanel";
import { StartStoryButton } from "@/components/StartStoryButton";
import { useAppData } from "@/components/AppData";
import { appearanceOf } from "@/world/appearance";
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
  const look = appearanceOf(file);
  const culture = page.definitions.find((group) => group.fieldKey === "culture")?.files[0];
  const race = page.definitions.find((group) => group.fieldKey === "race")?.files[0];
  const bloodlines = page.definitions.find((group) => group.fieldKey === "bloodlines")?.files ?? [];
  const socialRank = typeof file.values.socialRank === "string" ? file.values.socialRank.trim() : "";
  const lookBits = [
    ["Age", look.age],
    ["Build", look.build],
    ["Face", look.face],
    ["Hair", look.hair],
    ["Eyes", look.eyes],
    ["Skin", look.skin],
    ["Clothing", look.clothing],
    ["Marks", look.marks],
  ].filter((item) => item[1]);

  return (
    <PlayerShell>
      <main className="page">
        <p className="kicker">Character</p>
        <div className="character-layout">
          <PortraitPanel entityId={file.id} title={page.name} />
          <div>
            <h1>{page.name}</h1>
            <p className="meta">{[race?.name, ...bloodlines.map((item) => item.name), culture?.name, socialRank].filter(Boolean).join(" · ")}</p>
            <StartStoryButton characterSlug={file.slug} label={`Play as ${page.name}`} />

            <h2>Bio</h2>
            <p className="prose narration">{page.bio}</p>

            <h2>Appearance</h2>
            {lookBits.length > 0 ? (
              <div className="look-list">
                {lookBits.map(([label, value]) => (
                  <div key={label}>
                    <span>{label}</span>
                    {value}
                  </div>
                ))}
              </div>
            ) : null}
            <p className="prose narration">{look.summary || page.appearance}</p>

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
          </div>
        </div>

        <p className="meta" style={{ marginTop: 40 }}>
          <Link href="/">Back to the library</Link>
        </p>
      </main>
    </PlayerShell>
  );
}
