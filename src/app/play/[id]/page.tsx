import { notFound } from "next/navigation";
import { PlayerShell } from "@/components/PlayerShell";
import { PlayScreen } from "@/components/PlayScreen";
import { getStory, listMessages } from "@/server/stories";

export default async function PlayStoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const story = await getStory(id);
  if (!story) notFound();
  const messages = await listMessages(id);

  return (
    <PlayerShell>
      <PlayScreen
        storyId={story.id}
        characterName={story.character_name}
        initialMessages={messages.map((message) => ({
          id: message.id,
          role: message.role,
          content: message.content,
        }))}
      />
    </PlayerShell>
  );
}
