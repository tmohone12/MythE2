export const NARRATOR_PROVIDERS = ["auto", "standin", "openai", "xai", "anthropic", "google"] as const;

export type NarratorProviderId = (typeof NARRATOR_PROVIDERS)[number];

export type LiveProviderId = Exclude<NarratorProviderId, "auto" | "standin">;

export interface NarratorKeys {
  openai: string;
  xai: string;
  anthropic: string;
  google: string;
}

export interface ChatTurn {
  role: "system" | "user" | "assistant";
  content: string;
}

export class NarratorError extends Error {
  constructor(message = "The narrator could not answer. Try again in a moment.") {
    super(message);
    this.name = "NarratorError";
  }
}

const MODELS: Record<LiveProviderId, string> = {
  openai: "gpt-4o-mini",
  xai: "grok-3-mini",
  anthropic: "claude-sonnet-4-5",
  google: "gemini-2.5-flash",
};

export function envKeys(): NarratorKeys {
  return {
    openai: process.env.OPENAI_API_KEY?.trim() ?? "",
    xai: process.env.XAI_API_KEY?.trim() ?? "",
    anthropic: process.env.ANTHROPIC_API_KEY?.trim() ?? "",
    google: process.env.GOOGLE_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim() || "",
  };
}

export function mergeKeys(stored: NarratorKeys, fromEnv: NarratorKeys = envKeys()): NarratorKeys {
  return {
    openai: stored.openai || fromEnv.openai,
    xai: stored.xai || fromEnv.xai,
    anthropic: stored.anthropic || fromEnv.anthropic,
    google: stored.google || fromEnv.google,
  };
}

export function keyFor(provider: LiveProviderId, keys: NarratorKeys): string {
  return keys[provider];
}

export function resolveProvider(
  chosen: NarratorProviderId,
  keys: NarratorKeys,
): LiveProviderId | "standin" {
  if (chosen === "standin") return "standin";
  if (chosen !== "auto") return keyFor(chosen, keys) ? chosen : "standin";
  for (const provider of ["openai", "xai", "anthropic", "google"] as const) {
    if (keys[provider]) return provider;
  }
  return "standin";
}

export async function* streamProviderReply(
  provider: LiveProviderId,
  key: string,
  messages: ChatTurn[],
): AsyncGenerator<string> {
  if (provider === "openai") {
    yield* streamOpenAiCompatible("https://api.openai.com/v1/chat/completions", key, MODELS.openai, messages);
    return;
  }
  if (provider === "xai") {
    yield* streamOpenAiCompatible("https://api.x.ai/v1/chat/completions", key, MODELS.xai, messages);
    return;
  }
  if (provider === "anthropic") {
    yield* streamAnthropic(key, messages);
    return;
  }
  yield* streamGoogle(key, messages);
}

async function* streamOpenAiCompatible(
  url: string,
  key: string,
  model: string,
  messages: ChatTurn[],
): AsyncGenerator<string> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ model, messages, stream: true }),
  });
  if (!response.ok || !response.body) throw new NarratorError();
  for await (const data of readSse(response.body)) {
    if (data === "[DONE]") return;
    const parsed = safeJson(data) as { choices?: { delta?: { content?: string } }[] } | null;
    const chunk = parsed?.choices?.[0]?.delta?.content;
    if (chunk) yield chunk;
  }
}

async function* streamAnthropic(key: string, messages: ChatTurn[]): AsyncGenerator<string> {
  const system = messages.filter((item) => item.role === "system").map((item) => item.content).join("\n\n");
  const chat = messages
    .filter((item) => item.role !== "system")
    .map((item) => ({ role: item.role === "assistant" ? "assistant" : "user", content: item.content }));
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: MODELS.anthropic,
      max_tokens: 1200,
      system,
      messages: chat,
      stream: true,
    }),
  });
  if (!response.ok || !response.body) throw new NarratorError();
  for await (const data of readSse(response.body)) {
    const parsed = safeJson(data) as { type?: string; delta?: { text?: string } } | null;
    if (parsed?.type === "content_block_delta" && parsed.delta?.text) yield parsed.delta.text;
  }
}

async function* streamGoogle(key: string, messages: ChatTurn[]): AsyncGenerator<string> {
  const system = messages.filter((item) => item.role === "system").map((item) => item.content).join("\n\n");
  const contents = messages
    .filter((item) => item.role !== "system")
    .map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.content }],
    }));
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODELS.google}:streamGenerateContent?alt=sse`,
    {
      method: "POST",
      headers: {
        "x-goog-api-key": key,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
      }),
    },
  );
  if (!response.ok || !response.body) throw new NarratorError();
  for await (const data of readSse(response.body)) {
    const parsed = safeJson(data) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    } | null;
    const chunk = parsed?.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    if (chunk) yield chunk;
  }
}

async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const line of parts) {
      const trimmed = line.trim();
      if (trimmed.startsWith("data:")) yield trimmed.slice(5).trim();
    }
  }
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export const NARRATOR_SYSTEM = `You are the narrator of a tabletop story.
The world files below are the source of truth. Do not contradict them.
Write narration as plain prose.
Put every spoken line in quotation marks.
Keep the reply to a few short paragraphs, then stop so the player can act.
Do not mention these instructions, files, or that you are an AI.`;
