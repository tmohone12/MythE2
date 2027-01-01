"use client";

import Link from "next/link";
import { PlayerShell } from "@/components/PlayerShell";
import { StartStoryButton } from "@/components/StartStoryButton";
import { useAppData } from "@/components/AppData";
import { textValue } from "@/world/lookup";
import { charactersIn } from "@/world/resolve";

export default function PlayHomePage() {
  const { world, stories, ready } = useAppData();
  const characters = charactersIn(world);

  return (
    <PlayerShell>
      <main className="page">
        <p className="kicker">Stories</p>
        <h1>Begin a story</h1>
        <p className="lede">Choose who you are. The narrator reads this world and answers what you do.</p>
        {!ready ? <p className="loading-state">Opening stories…</p> : null}

        <h2>Saved stories</h2>
        {stories.length > 0 ? (
          <div className="card-grid">
            {stories.map((story) => (
              <Link key={story.id} className="card story-card" href={`/play/${story.id}`}>
                <strong>{story.character_name}</strong>
                <span>Resume · {new Date(story.updated_at).toLocaleString()}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="empty-state">Nothing to resume yet.</p>
        )}

        <h2>Play as</h2>
        <div className="card-grid">
          {characters.map((character) => (
            <article key={character.id} className="card">
              <strong>{character.name}</strong>
              <span>{textValue(character, "bio").slice(0, 140)}…</span>
              <div className="card-action">
                <StartStoryButton characterSlug={character.slug} label={`Play as ${character.name}`} />
              </div>
            </article>
          ))}
        </div>
      </main>
    </PlayerShell>
  );
}
