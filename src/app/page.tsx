import Link from "next/link";
import { PlayerShell } from "@/components/PlayerShell";
import { loadWorld } from "@/server/store";
import { listStories } from "@/server/stories";
import { charactersIn, placesIn } from "@/world/resolve";
import { textValue } from "@/world/lookup";

export default async function HomePage() {
  const world = await loadWorld();
  const characters = charactersIn(world);
  const places = placesIn(world);
  const stories = await listStories();

  return (
    <PlayerShell>
      <main className="page">
        <section className="hero-card">
          <p className="kicker">World</p>
          <h1>{world.name}</h1>
          <p className="lede">{world.summary}</p>
          <div className="actions">
            <Link className="button primary" href="/play">
              Play a story
            </Link>
          </div>
        </section>

        {stories.length > 0 ? (
          <>
            <h2>Saved stories</h2>
            <div className="card-grid">
              {stories.map((story) => (
                <Link key={story.id} className="card" href={`/play/${story.id}`}>
                  <strong>{story.character_name}</strong>
                  <span>Continue this story</span>
                </Link>
              ))}
            </div>
          </>
        ) : null}

        <h2>Characters</h2>
        <div className="card-grid">
          {characters.map((character) => (
            <Link key={character.id} className="card" href={`/characters/${character.slug}`}>
              <strong>{character.name}</strong>
              <span>{textValue(character, "bio").slice(0, 140)}…</span>
            </Link>
          ))}
        </div>

        <h2>Places</h2>
        <div className="card-grid">
          {places.map((place) => (
            <Link key={place.id} className="card" href={`/places/${place.slug}`}>
              <strong>{place.name}</strong>
              <span>{textValue(place, "explanation")}</span>
            </Link>
          ))}
        </div>
      </main>
    </PlayerShell>
  );
}
