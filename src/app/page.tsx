"use client";

import Link from "next/link";
import { PlayerShell } from "@/components/PlayerShell";
import { useAppData } from "@/components/AppData";
import { charactersIn, placesIn } from "@/world/resolve";
import { filesOfType, textValue } from "@/world/lookup";
import { TYPE_BLOODLINE } from "@/world/builtins";

export default function HomePage() {
  const { world, stories, ready, error } = useAppData();
  const characters = charactersIn(world);
  const places = placesIn(world);
  const bloodlines = filesOfType(world, TYPE_BLOODLINE);

  return (
    <PlayerShell>
      <main className="page">
        {!ready ? <p className="loading-state">Opening the library…</p> : null}
        {error ? <p className="error-state">{error}</p> : null}

        <section className="hero-card">
          <p className="kicker">Library</p>
          <h1>{world.name}</h1>
          <p className="lede">{world.summary}</p>
          <div className="actions">
            <Link className="button primary" href="/play">
              Start a story
            </Link>
            <Link className="button" href="/builder">
              Open the workshop
            </Link>
          </div>
        </section>

        <h2>Saved stories</h2>
        {stories.length > 0 ? (
          <div className="card-grid">
            {stories.map((story) => (
              <Link key={story.id} className="card story-card" href={`/play/${story.id}`}>
                <strong>{story.character_name}</strong>
                <span>Continue · {new Date(story.updated_at).toLocaleString()}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="empty-state">No saved stories yet. Choose a character and begin.</p>
        )}

        <h2>Characters</h2>
        {characters.length > 0 ? (
          <div className="card-grid">
            {characters.map((character) => (
              <Link key={character.id} className="card" href={`/characters/${character.slug}`}>
                <strong>{character.name}</strong>
                <span>{textValue(character, "bio").slice(0, 140)}…</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="empty-state">No characters yet. Add one in the workshop.</p>
        )}

        <h2>Bloodlines</h2>
        {bloodlines.length > 0 ? (
          <div className="card-grid">
            {bloodlines.map((bloodline) => (
              <Link key={bloodline.id} className="card" href={`/files/${bloodline.slug}`}>
                <strong>{bloodline.name}</strong>
                <span>{textValue(bloodline, "summary") || textValue(bloodline, "explanation")}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="empty-state">No bloodlines yet. Add one in the workshop.</p>
        )}

        <h2>Places</h2>
        {places.length > 0 ? (
          <div className="card-grid">
            {places.map((place) => (
              <Link key={place.id} className="card" href={`/places/${place.slug}`}>
                <strong>{place.name}</strong>
                <span>{textValue(place, "explanation")}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="empty-state">No places yet.</p>
        )}
      </main>
    </PlayerShell>
  );
}
