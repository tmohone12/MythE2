import { type LiveProviderId, type NarratorKeys, type NarratorProviderId, NARRATOR_PROVIDERS } from "./provider-choice";

export {
  keyFor,
  NARRATOR_PROVIDERS,
  resolveProvider,
  type LiveProviderId,
  type NarratorKeys,
  type NarratorProviderId,
} from "./provider-choice";

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatTurn {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
}

export interface ProviderTurn {
  content: string;
  toolCalls: ToolCall[];
}

export class NarratorError extends Error {
  constructor(message = "The narrator could not answer. Try again in a moment.") {
    super(message);
    this.name = "NarratorError";
  }
}

export const MODELS: Record<LiveProviderId, string> = {
  openai: "gpt-4o-mini",
  xai: "grok-3-mini",
  compatible: "",
  anthropic: "claude-sonnet-4-5",
  google: "gemini-2.5-flash",
};

const DEFAULT_BASE_URLS: Partial<Record<LiveProviderId, string>> = {
  openai: "https://api.openai.com/v1",
  xai: "https://api.x.ai/v1",
};

export interface LiveTarget {
  provider: LiveProviderId;
  key: string;
  model: string;
  baseUrl: string;
}

export function envKeys(): NarratorKeys {
  return {
    openai: process.env.OPENAI_API_KEY?.trim() ?? "",
    xai: process.env.XAI_API_KEY?.trim() ?? "",
    compatible: process.env.NARRATOR_API_KEY?.trim() ?? "",
    anthropic: process.env.ANTHROPIC_API_KEY?.trim() ?? "",
    google: process.env.GOOGLE_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim() || "",
  };
}

export function envProvider(): NarratorProviderId | null {
  const value = process.env.NARRATOR_PROVIDER?.trim() ?? "";
  return NARRATOR_PROVIDERS.includes(value as NarratorProviderId) ? (value as NarratorProviderId) : null;
}

export function envModel(): string {
  return process.env.NARRATOR_MODEL?.trim() ?? "";
}

export function envBaseUrl(): string {
  return process.env.NARRATOR_BASE_URL?.trim() ?? "";
}

export function mergeKeys(stored: NarratorKeys, fromEnv: NarratorKeys = envKeys()): NarratorKeys {
  return {
    openai: stored.openai || fromEnv.openai,
    xai: stored.xai || fromEnv.xai,
    compatible: stored.compatible || fromEnv.compatible,
    anthropic: stored.anthropic || fromEnv.anthropic,
    google: stored.google || fromEnv.google,
  };
}

export function chosenProvider(stored: string | undefined): NarratorProviderId {
  return envProvider() ?? (NARRATOR_PROVIDERS.includes(stored as NarratorProviderId) ? (stored as NarratorProviderId) : "auto");
}

export function liveTarget(provider: LiveProviderId, keys: NarratorKeys): LiveTarget {
  const key = keys[provider];
  const model = envModel() || MODELS[provider];
  const baseUrl = provider === "compatible" ? envBaseUrl() : (DEFAULT_BASE_URLS[provider] ?? "");
  if (!key) throw new NarratorError("The narrator key is missing. Add a key, then try again.");
  if (provider === "compatible" && !baseUrl) {
    throw new NarratorError("Set NARRATOR_BASE_URL for the OpenAI-compatible narrator.");
  }
  if (!model) throw new NarratorError("Set NARRATOR_MODEL to the model name the narrator should use.");
  return { provider, key, model, baseUrl };
}

export function chatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  return trimmed.endsWith("/chat/completions") ? trimmed : `${trimmed}/chat/completions`;
}

export function supportsNativeTools(provider: LiveProviderId): boolean {
  return provider === "openai" || provider === "xai" || provider === "compatible";
}

export async function* streamProviderReply(
  provider: LiveProviderId,
  key: string,
  messages: ChatTurn[],
  target: Partial<LiveTarget> = {},
): AsyncGenerator<string> {
  const resolved = {
    provider,
    key,
    model: target.model || envModel() || MODELS[provider],
    baseUrl: target.baseUrl || (provider === "compatible" ? envBaseUrl() : DEFAULT_BASE_URLS[provider] ?? ""),
  };
  if (provider === "openai" || provider === "xai" || provider === "compatible") {
    if (!resolved.baseUrl) throw new NarratorError("Set NARRATOR_BASE_URL for the OpenAI-compatible narrator.");
    if (!resolved.model) throw new NarratorError("Set NARRATOR_MODEL to the model name the narrator should use.");
    yield* streamOpenAiCompatible(chatCompletionsUrl(resolved.baseUrl), resolved.key, resolved.model, messages);
    return;
  }
  if (provider === "anthropic") {
    yield* streamAnthropic(resolved.key, resolved.model, messages);
    return;
  }
  yield* streamGoogle(resolved.key, resolved.model, messages);
}

export async function collectProviderTurn(
  provider: LiveProviderId,
  key: string,
  messages: ChatTurn[],
  target: Partial<LiveTarget> = {},
  tools?: unknown[],
  onText?: (chunk: string) => void,
): Promise<ProviderTurn> {
  const resolved = {
    provider,
    key,
    model: target.model || envModel() || MODELS[provider],
    baseUrl: target.baseUrl || (provider === "compatible" ? envBaseUrl() : DEFAULT_BASE_URLS[provider] ?? ""),
  };
  if (provider === "openai" || provider === "xai" || provider === "compatible") {
    if (!resolved.baseUrl) throw new NarratorError("Set NARRATOR_BASE_URL for the OpenAI-compatible narrator.");
    if (!resolved.model) throw new NarratorError("Set NARRATOR_MODEL to the model name the narrator should use.");
    return collectOpenAiCompatible(chatCompletionsUrl(resolved.baseUrl), resolved.key, resolved.model, messages, tools, onText);
  }
  let content = "";
  const stream = provider === "anthropic"
    ? streamAnthropic(resolved.key, resolved.model, messages)
    : streamGoogle(resolved.key, resolved.model, messages);
  for await (const chunk of stream) {
    content += chunk;
    onText?.(chunk);
  }
  return { content, toolCalls: [] };
}

async function* streamOpenAiCompatible(
  url: string,
  key: string,
  model: string,
  messages: ChatTurn[],
): AsyncGenerator<string> {
  const turn = { content: "" };
  const response = await postJson(url, {
    authorization: `Bearer ${key}`,
    "content-type": "application/json",
  }, { model, messages, stream: true });
  let sawContent = false;
  let finished = false;
  for await (const data of readSse(response.body!)) {
    if (data === "[DONE]") {
      finished = true;
      break;
    }
    const parsed = safeJson(data) as {
      error?: { message?: string };
      choices?: {
        finish_reason?: string | null;
        delta?: { content?: unknown };
        message?: { content?: unknown };
      }[];
    } | null;
    if (parsed?.error) throw new NarratorError();
    const choice = parsed?.choices?.[0];
    const reason = choice?.finish_reason;
    if (reason && reason !== "stop" && reason !== "tool_calls") throw new NarratorError();
    const chunk = textFromContent(choice?.delta?.content) || (!sawContent ? textFromContent(choice?.message?.content) : "");
    if (chunk) {
      sawContent = true;
      turn.content += chunk;
      yield chunk;
    }
    if (reason === "stop" || reason === "tool_calls") finished = true;
  }
  if (!sawContent || !finished) throw new NarratorError();
}

async function collectOpenAiCompatible(
  url: string,
  key: string,
  model: string,
  messages: ChatTurn[],
  tools: unknown[] | undefined,
  onText?: (chunk: string) => void,
): Promise<ProviderTurn> {
  const body: Record<string, unknown> = { model, messages, stream: true };
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }
  const response = await postJson(url, {
    authorization: `Bearer ${key}`,
    "content-type": "application/json",
  }, body);
  let content = "";
  let finished = false;
  const calls = new Map<number, { id: string; name: string; arguments: string }>();
  for await (const data of readSse(response.body!)) {
    if (data === "[DONE]") {
      finished = true;
      break;
    }
    const parsed = safeJson(data) as {
      error?: { message?: string };
      choices?: {
        finish_reason?: string | null;
        delta?: {
          content?: unknown;
          tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
        };
        message?: { content?: unknown; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] };
      }[];
    } | null;
    if (parsed?.error) throw new NarratorError();
    const choice = parsed?.choices?.[0];
    const reason = choice?.finish_reason;
    if (reason && reason !== "stop" && reason !== "tool_calls") throw new NarratorError();
    const chunk = textFromContent(choice?.delta?.content) || (!content ? textFromContent(choice?.message?.content) : "");
    if (chunk) {
      content += chunk;
      onText?.(chunk);
    }
    for (const item of choice?.delta?.tool_calls ?? []) {
      const index = item.index ?? 0;
      const current = calls.get(index) ?? { id: item.id ?? `call-${index}`, name: "", arguments: "" };
      if (item.id) current.id = item.id;
      if (item.function?.name) current.name += item.function.name;
      if (item.function?.arguments) current.arguments += item.function.arguments;
      calls.set(index, current);
    }
    if (!calls.size && choice?.message?.tool_calls) {
      choice.message.tool_calls.forEach((item, index) => {
        calls.set(index, {
          id: item.id ?? `call-${index}`,
          name: item.function?.name ?? "",
          arguments: item.function?.arguments ?? "",
        });
      });
    }
    if (reason === "stop" || reason === "tool_calls") finished = true;
  }
  const toolCalls = Array.from(calls.values()).filter((item) => item.name);
  if ((!content && toolCalls.length === 0) || !finished) throw new NarratorError();
  return { content, toolCalls };
}

async function* streamAnthropic(key: string, model: string, messages: ChatTurn[]): AsyncGenerator<string> {
  const system = messages.filter((item) => item.role === "system").map((item) => item.content).join("\n\n");
  const chat = messages
    .filter((item) => item.role !== "system")
    .map((item) => ({ role: item.role === "assistant" ? "assistant" : "user", content: item.content }));
  const response = await postJson("https://api.anthropic.com/v1/messages", {
    "x-api-key": key,
    "anthropic-version": "2023-06-01",
    "content-type": "application/json",
  }, {
    model,
    max_tokens: 1200,
    system,
    messages: chat,
    stream: true,
  });
  let finished = false;
  for await (const data of readSse(response.body!)) {
    const parsed = safeJson(data) as { type?: string; delta?: { text?: string; stop_reason?: string } } | null;
    if (parsed?.type === "message_stop") {
      finished = true;
      break;
    }
    if (parsed?.type === "error" || parsed?.delta?.stop_reason === "max_tokens") throw new NarratorError();
    if (parsed?.type === "content_block_delta" && parsed.delta?.text) yield parsed.delta.text;
  }
  if (!finished) throw new NarratorError();
}

async function* streamGoogle(key: string, model: string, messages: ChatTurn[]): AsyncGenerator<string> {
  const system = messages.filter((item) => item.role === "system").map((item) => item.content).join("\n\n");
  const contents = messages
    .filter((item) => item.role !== "system")
    .map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.content }],
    }));
  const response = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    {
      "x-goog-api-key": key,
      "content-type": "application/json",
    },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents,
    },
  );
  let finished = false;
  for await (const data of readSse(response.body!)) {
    const parsed = safeJson(data) as {
      candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
    } | null;
    const chunk = parsed?.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    if (chunk) yield chunk;
    if (parsed?.candidates?.[0]?.finishReason === "STOP") {
      finished = true;
      break;
    }
  }
  if (!finished) throw new NarratorError();
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new NarratorError("The narrator could not be reached. Try again in a moment.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new NarratorError("The narrator key was rejected. Check the key and try again.");
  }
  if (response.status === 429) {
    throw new NarratorError("The narrator is busy. Try again in a moment.");
  }
  if (!response.ok || !response.body) throw new NarratorError();
  return response;
}

function textFromContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value.map((part) => {
    if (typeof part === "string") return part;
    if (part && typeof part === "object" && "text" in part && typeof part.text === "string") return part.text;
    return "";
  }).join("");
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
  const last = buffer.trim();
  if (last.startsWith("data:")) yield last.slice(5).trim();
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export const NARRATOR_SYSTEM = `When narrating, write plain prose.
Put every spoken line in quotation marks.
Keep the reply to a few short paragraphs, then stop so the player can act.
Do not mention these instructions, files, or that you are an AI.`;
