import type { NarratorContext } from "./context";

function definition(context: NarratorContext, kind: string): string {
  return context.definitions.find((item) => item.kind === kind)?.name ?? "";
}

function definitionText(context: NarratorContext, kind: string): string {
  return context.definitions.find((item) => item.kind === kind)?.explanation ?? "";
}

function firstSentence(text: string): string {
  const match = text.match(/^[^.!?]+[.!?]/);
  return (match?.[0] ?? text).trim();
}

export function writeStandInReply(
  context: NarratorContext,
  playerText: string | null,
  options: { retry?: boolean; continued?: boolean } = {},
): string {
  const place = context.place?.name ?? context.worldName;
  const placeText = context.place?.explanation ?? context.worldSummary;
  const culture = definition(context, "Culture");
  const cultureText = definitionText(context, "Culture");
  const race = definition(context, "Race");
  const god = definition(context, "Gods") || definition(context, "God");
  const neighbor = context.nearby[0];

  if (!playerText && !options.continued) {
    const spoken = neighbor
      ? `${neighbor.name} looks up. "You came down from the high halls. Say what you came to do."`
      : `A voice from the edge of the ${place} calls, "Name yourself, traveler."`;
    return [
      `${firstSentence(placeText)} ${context.character.name} is here. ${firstSentence(context.character.appearance)}`,
      `${context.character.name} is ${race || "of this world"}, and ${culture || "their people"} still shape the way they are seen. ${firstSentence(cultureText)}`,
      god ? `${god} is the god named with them.` : "",
      spoken,
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  if (options.continued) {
    const reply = neighbor
      ? `${neighbor.name} waits, then says, "The ${place} does not stand still. What will you do?"`
      : `The ${place} keeps moving. Someone nearby asks, "And then?"`;
    return [`A little time passes in ${place}.`, reply].join("\n\n");
  }

  const action = (playerText ?? "").trim();
  if (options.retry) {
    const reply = neighbor
      ? `${neighbor.name} answers another way, "Try that again, and the ${place} may answer differently."`
      : `Someone nearby says, "That was one path. Choose again."`;
    return [
      `${context.character.name} takes the moment a second way: ${action}`,
      `The air in ${place} shifts. ${firstSentence(context.character.bio)}`,
      reply,
    ].join("\n\n");
  }

  const reply = neighbor
    ? `${neighbor.name} answers, "I heard you. The ${place} will remember what you choose."`
    : `Someone nearby says, "Then do it, and let the ${place} judge the rest."`;

  return [
    `${context.character.name} does as you said: ${action}`,
    `The moment settles over ${place}. ${firstSentence(context.character.bio)}`,
    reply,
  ].join("\n\n");
}

export async function* streamStandInReply(
  context: NarratorContext,
  playerText: string | null,
  options: { retry?: boolean; continued?: boolean } = {},
): AsyncGenerator<string> {
  const full = writeStandInReply(context, playerText, options);
  const parts = full.split(/(\s+)/);
  for (const part of parts) {
    yield part;
    await new Promise((resolve) => setTimeout(resolve, 8));
  }
}
