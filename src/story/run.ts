import { formatPlayerAction, isActionMode, type ActionMode } from "./actions";
import { buildNarratorContext, formatNarratorContext } from "./context";
import {
  keyFor,
  mergeKeys,
  NARRATOR_PROVIDERS,
  NARRATOR_SYSTEM,
  NarratorError,
  resolveProvider,
  streamProviderReply,
  type ChatTurn,
  type NarratorKeys,
  type NarratorProviderId,
} from "./providers";
import { streamStandInReply } from "./standin";
import type { StoryMessage } from "@/storage/types";
import { getFile, getFileBySlug } from "@/world/lookup";
import type { World } from "@/world/types";

const MAX_PLAYER_CHARS = 2000;
const HISTORY_LIMIT = 20;

export type TurnKind = "open" | "turn" | "continue" | "retry";

export interface NarratorTurnInput {
  world: World;
  characterId: string;
  characterSlug: string;
  placeId: string | null;
  history: StoryMessage[];
  kind: TurnKind;
  playerText?: string | null;
  mode?: ActionMode;
  provider?: string;
  keys?: Partial<NarratorKeys>;
}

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

function asProvider(value: string | undefined): NarratorProviderId {
  return NARRATOR_PROVIDERS.includes(value as NarratorProviderId) ? (value as NarratorProviderId) : "auto";
}

function storedKeys(keys: Partial<NarratorKeys> | undefined): NarratorKeys {
  return {
    openai: keys?.openai?.trim() ?? "",
    xai: keys?.xai?.trim() ?? "",
    anthropic: keys?.anthropic?.trim() ?? "",
    google: keys?.google?.trim() ?? "",
  };
}

export async function* runNarratorTurn(input: NarratorTurnInput): AsyncGenerator<string> {
  const character = getFile(input.world, input.characterId) ?? getFileBySlug(input.world, input.characterSlug);
  if (!character) throw new NarratorError("That character is no longer in this world. Start a new story.");

  const history = input.history.slice(-HISTORY_LIMIT);
  let actionText: string | null = null;
  if (input.kind === "turn") {
    if (!input.playerText) throw new NarratorError("Write what you do, then send it.");
    actionText = formatPlayerAction(input.mode ?? "do", input.playerText);
  }
  if (input.kind === "retry" || input.kind === "continue") {
    if (history.length === 0) throw new NarratorError("The story has not opened yet.");
    actionText = [...history].reverse().find((message) => message.role === "player")?.content ?? null;
  }

  const context = buildNarratorContext(input.world, character, input.placeId);
  const keys = mergeKeys(storedKeys(input.keys));
  const active = resolveProvider(asProvider(input.provider), keys);
  let full = "";
  const continued = input.kind === "continue";
  const retry = input.kind === "retry";

  try {
    if (active === "standin") {
      for await (const chunk of streamStandInReply(
        context,
        input.kind === "open" || input.kind === "continue" ? null : actionText,
        { retry, continued },
      )) {
        full += chunk;
        yield chunk;
      }
    } else {
      const messages = buildChat(context, history, input.kind === "open", continued, retry);
      const key = keyFor(active, keys);
      for await (const chunk of streamProviderReply(active, key, messages)) {
        full += chunk;
        yield chunk;
      }
    }
  } catch (error) {
    if (error instanceof NarratorError) throw error;
    throw new NarratorError();
  }

  if (!full.trim()) throw new NarratorError();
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
