import Link from "next/link";
import { PlayerShell } from "@/components/PlayerShell";
import { loadWorld } from "@/server/store";
import { charactersIn, placesIn } from "@/world/resolve";
import { textValue } from "@/world/lookup";

export default async function HomePage() {
  const world = await loadWorld();
  const characters = charactersIn(world);
  const places = placesIn(world);

  return (
    <PlayerShell>
      <main className="page">
        <p className="kicker">Sample world</p>
        <h1>{world.name}</h1>
        <p className="lede">{world.summary}</p>
        <p className="meta">Open a character to read who they are, or play a story as them.</p>
        <div className="actions">
          <Link className="button" href="/play">
            Play a story
          </Link>
        </div>

        <h2>Characters</h2>
        <div className="list">
          {characters.map((character) => (
            <Link key={character.id} href={`/characters/${character.slug}`}>
              <strong>{character.name}</strong>
              <span>{textValue(character, "bio").slice(0, 140)}…</span>
            </Link>
          ))}
        </div>

        <h2>Places</h2>
        <div className="list">
          {places.map((place) => (
            <Link key={place.id} href={`/places/${place.slug}`}>
              <strong>{place.name}</strong>
              <span>{textValue(place, "explanation")}</span>
            </Link>
          ))}
        </div>
      </main>
    </PlayerShell>
  );
}
