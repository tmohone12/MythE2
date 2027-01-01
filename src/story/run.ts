import { formatPlayerAction, isActionMode, type ActionMode } from "./actions";
import { buildNarratorContext, findMentionedPlace, formatNarratorContext } from "./context";
import {
  keyFor,
  NARRATOR_SYSTEM,
  NarratorError,
  streamProviderReply,
  type ChatTurn,
} from "./providers";
import { streamStandInReply } from "./standin";
import { loadNarratorRuntime } from "@/server/narrator-settings";
import {
  addMessage,
  characterForStory,
  getStory,
  listMessages,
  removeLastNarrator,
  setStoryPlace,
  type StoryMessage,
} from "@/server/stories";
import { loadWorld } from "@/server/store";

const MAX_PLAYER_CHARS = 2000;
const HISTORY_LIMIT = 20;

export type TurnKind = "open" | "turn" | "continue" | "retry";

export function cleanPlayerText(value: unknown): string {
  if (typeof value !== "string") throw new NarratorError("Write what you do, then send it.");
  const text = value.trim();
  if (!text) throw new NarratorError("Write what you do, then send it.");
  if (text.length > MAX_PLAYER_CHARS) {
    throw new NarratorError("That action is too long. Shorten it and try again.");
  }
  return text;
}

export function cleanActionMode(value: unknown): ActionMode {
  if (value == null || value === "") return "do";
  if (!isActionMode(value)) throw new NarratorError("Choose Do, Say, or Story.");
  return value;
}

export async function* runNarratorTurn(
  storyId: string,
  kind: TurnKind,
  playerText: string | null = null,
  mode: ActionMode = "do",
): AsyncGenerator<string> {
  const story = await getStory(storyId);
  if (!story) throw new NarratorError("That story is gone. Start a new one from Play.");
  const world = await loadWorld();
  const character = characterForStory(world, story);
  if (!character) throw new NarratorError("That character is no longer in this world. Start a new story.");

  let actionText = playerText;
  if (kind === "turn") {
    if (!playerText) throw new NarratorError("Write what you do, then send it.");
    actionText = formatPlayerAction(mode, playerText);
    const mentioned = findMentionedPlace(world, actionText);
    if (mentioned) {
      story.place_id = mentioned.id;
      await setStoryPlace(story.id, mentioned.id);
    }
    await addMessage(story.id, "player", actionText, mode);
  }

  if (kind === "retry") {
    await removeLastNarrator(story.id);
    const history = await listMessages(story.id);
    const lastPlayer = [...history].reverse().find((message) => message.role === "player");
    actionText = lastPlayer?.content ?? null;
  }

  if (kind === "continue") {
    const history = await listMessages(story.id);
    if (history.length === 0) throw new NarratorError("The story has not opened yet.");
    const lastPlayer = [...history].reverse().find((message) => message.role === "player");
    actionText = lastPlayer?.content ?? null;
  }

  const context = buildNarratorContext(world, character, story.place_id);
  const runtime = await loadNarratorRuntime();
  let full = "";
  const continued = kind === "continue";
  const retry = kind === "retry";

  try {
    if (runtime.active === "standin") {
      for await (const chunk of streamStandInReply(
        context,
        kind === "open" || kind === "continue" ? null : actionText,
        { retry, continued },
      )) {
        full += chunk;
        yield chunk;
      }
    } else {
      const history = (await listMessages(story.id)).slice(-HISTORY_LIMIT);
      const messages = buildChat(context, history, kind === "open", continued, retry);
      const key = keyFor(runtime.active, runtime.keys);
      for await (const chunk of streamProviderReply(runtime.active, key, messages)) {
        full += chunk;
        yield chunk;
      }
    }
  } catch (error) {
    if (error instanceof NarratorError) throw error;
    throw new NarratorError();
  }

  const reply = full.trim();
  if (!reply) throw new NarratorError();
  await addMessage(story.id, "narrator", reply);
}

function buildChat(
  context: ReturnType<typeof buildNarratorContext>,
  history: StoryMessage[],
  opening: boolean,
  continued: boolean,
  retry: boolean,
): ChatTurn[] {
  const messages: ChatTurn[] = [
    { role: "system", content: `${NARRATOR_SYSTEM}\n\n${formatNarratorContext(context)}` },
  ];
  if (opening) {
    messages.push({
      role: "user",
      content: "Open the story in the current place. Show the player character there, and let someone speak.",
    });
    return messages;
  }
  for (const message of history) {
    messages.push({
      role: message.role === "player" ? "user" : "assistant",
      content: message.content,
    });
  }
  if (continued) {
    messages.push({
      role: "user",
      content: "Continue the story from here. Do not wait for another player action.",
    });
  }
  if (retry) {
    messages.push({
      role: "user",
      content: "Write a different version of the latest narrator reply.",
    });
  }
  return messages;
}
