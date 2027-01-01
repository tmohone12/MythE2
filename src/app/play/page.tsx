import Link from "next/link";
import { PlayerShell } from "@/components/PlayerShell";
import { StartStoryButton } from "@/components/StartStoryButton";
import { loadWorld } from "@/server/store";
import { listStories } from "@/server/stories";
import { textValue } from "@/world/lookup";
import { charactersIn } from "@/world/resolve";

export default async function PlayHomePage() {
  const world = await loadWorld();
  const characters = charactersIn(world);
  const stories = await listStories();

  return (
    <PlayerShell>
      <main className="page">
        <p className="kicker">Play</p>
        <h1>Begin a story</h1>
        <p className="lede">Choose who you are. The narrator reads this world and answers what you do.</p>

        {stories.length > 0 ? (
          <>
            <h2>Continue</h2>
            <div className="list">
              {stories.map((story) => (
                <Link key={story.id} href={`/play/${story.id}`}>
                  <strong>{story.character_name}</strong>
                  <span>Resume this story</span>
                </Link>
              ))}
            </div>
          </>
        ) : null}

        <h2>Characters</h2>
        <div className="list">
          {characters.map((character) => (
            <div key={character.id} className="play-pick">
              <div>
                <strong>{character.name}</strong>
                <span>{textValue(character, "bio").slice(0, 140)}…</span>
              </div>
              <StartStoryButton characterSlug={character.slug} label={`Play as ${character.name}`} />
            </div>
          ))}
        </div>
      </main>
    </PlayerShell>
  );
}
