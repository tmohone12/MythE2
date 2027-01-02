import {
  fillKeys,
  mapCompatibleProvider,
  NANOGPT_BASE_URL,
  OPENROUTER_BASE_URL,
  type LiveProviderId,
  type NarratorKeys,
  type NarratorProviderId,
  NARRATOR_PROVIDERS,
} from "./provider-choice";

export {
  fillKeys,
  isLiveProvider,
  isNanoGptUrl,
  isOpenRouterUrl,
  keyFor,
  mapCompatibleProvider,
  NANOGPT_BASE_URL,
  NARRATOR_PROVIDERS,
  OPENROUTER_BASE_URL,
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

export interface NarratorDiagnostic {
  cause: string;
  status: number | null;
  model?: string;
  elapsedMs?: number;
  toolRound?: number;
  finishReason?: string;
}

const diagnostics = new WeakMap<object, NarratorDiagnostic>();

export class NarratorError extends Error {
  constructor(message = "The narrator could not answer. Try again in a moment.", cause = "narrator_error", status: number | null = null) {
    super(message);
    this.name = "NarratorError";
    diagnostics.set(this, { cause, status });
  }
}

export function narratorDiagnostic(error: unknown): NarratorDiagnostic | undefined {
  return error && typeof error === "object" ? diagnostics.get(error) : undefined;
}

export function markNarratorFailure(error: unknown, cause: string, extra: Partial<NarratorDiagnostic> = {}): void {
  if (!error || typeof error !== "object") return;
  const current = diagnostics.get(error) ?? { cause, status: null };
  diagnostics.set(error, { ...current, ...extra });
}

const TIMEOUT_MESSAGE = "The narrator took too long to answer. Your turn was not saved. Try sending it again.";
const PROVIDER_MESSAGE = "The narrator service returned an error or an incomplete answer. Your turn was not saved. Try again in a moment.";
const providerError = (cause: string) => new NarratorError(PROVIDER_MESSAGE, cause);

export const NARRATOR_TIMEOUTS = {
  firstByteMs: 60_000,
  idleMs: 60_000,
  totalMs: 300_000,
};

export const MODELS: Record<LiveProviderId, string> = {
  openai: "gpt-4o-mini",
  xai: "grok-3-mini",
  openrouter: "",
  nanogpt: "",
  compatible: "",
  anthropic: "claude-sonnet-4-5",
  google: "gemini-2.5-flash",
};

const DEFAULT_BASE_URLS: Partial<Record<LiveProviderId, string>> = {
  openai: "https://api.openai.com/v1",
  xai: "https://api.x.ai/v1",
  openrouter: OPENROUTER_BASE_URL,
  nanogpt: NANOGPT_BASE_URL,
};

export interface LiveTarget {
  provider: LiveProviderId;
  key: string;
  model: string;
  baseUrl: string;
}

export interface NarratorRuntime {
  model?: string;
  baseUrl?: string;
}

export function envKeys(): NarratorKeys {
  const narratorKey = process.env.NARRATOR_API_KEY?.trim() ?? "";
  const mapped = mapCompatibleProvider("compatible", envBaseUrl());
  const envChoice = envProvider();
  return {
    openai: process.env.OPENAI_API_KEY?.trim() ?? "",
    xai: process.env.XAI_API_KEY?.trim() ?? "",
    openrouter: process.env.OPENROUTER_API_KEY?.trim() || (mapped === "openrouter" || envChoice === "openrouter" ? narratorKey : ""),
    nanogpt: process.env.NANOGPT_API_KEY?.trim() || (mapped === "nanogpt" || envChoice === "nanogpt" ? narratorKey : ""),
    compatible: mapped === "compatible" ? narratorKey : "",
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
  const keys = fillKeys(stored);
  const env = fillKeys(fromEnv);
  return {
    openai: keys.openai || env.openai,
    xai: keys.xai || env.xai,
    openrouter: keys.openrouter || env.openrouter,
    nanogpt: keys.nanogpt || env.nanogpt,
    compatible: keys.compatible || env.compatible,
    anthropic: keys.anthropic || env.anthropic,
    google: keys.google || env.google,
  };
}

export function aliasHostKeys(keys: NarratorKeys, baseUrl: string): NarratorKeys {
  const next = fillKeys(keys);
  const mapped = mapCompatibleProvider("compatible", baseUrl);
  if (mapped === "openrouter" && !next.openrouter) next.openrouter = next.compatible;
  if (mapped === "nanogpt" && !next.nanogpt) next.nanogpt = next.compatible;
  return next;
}

export function chosenProvider(stored: string | undefined, savedBaseUrl = ""): NarratorProviderId {
  const saved = NARRATOR_PROVIDERS.includes(stored as NarratorProviderId) ? (stored as NarratorProviderId) : "auto";
  const baseUrl = savedBaseUrl.trim() || envBaseUrl();
  if (saved !== "auto") return mapCompatibleProvider(saved, baseUrl);
  const env = envProvider();
  if (env) return mapCompatibleProvider(env, envBaseUrl() || baseUrl);
  return "auto";
}

export function resolvedBaseUrl(provider: LiveProviderId, savedBaseUrl = ""): string {
  if (provider === "compatible") return savedBaseUrl.trim() || envBaseUrl();
  return DEFAULT_BASE_URLS[provider] ?? "";
}

export function resolvedModel(provider: LiveProviderId, savedModel = ""): string {
  return savedModel.trim() || envModel() || MODELS[provider];
}

export function liveTarget(provider: LiveProviderId, keys: NarratorKeys, saved: NarratorRuntime = {}): LiveTarget {
  const ready = aliasHostKeys(keys, saved.baseUrl?.trim() || envBaseUrl());
  const key = ready[provider];
  const model = resolvedModel(provider, saved.model);
  const baseUrl = resolvedBaseUrl(provider, saved.baseUrl);
  if (!key) throw new NarratorError("The narrator key is missing. Add a key, then try again.");
  if (provider === "compatible" && !baseUrl) {
    throw new NarratorError("Set the OpenAI-compatible base URL in Settings, or set NARRATOR_BASE_URL.");
  }
  if (!model) throw new NarratorError("Pick a model in Settings, or set NARRATOR_MODEL.");
  return { provider, key, model, baseUrl };
}

export function usesOpenAiApi(provider: LiveProviderId): boolean {
  return provider === "openai" || provider === "xai" || provider === "openrouter" || provider === "nanogpt" || provider === "compatible";
}

export function chatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  return trimmed.endsWith("/chat/completions") ? trimmed : `${trimmed}/chat/completions`;
}

export function supportsNativeTools(provider: LiveProviderId): boolean {
  return provider === "openai" || provider === "xai" || provider === "openrouter" || provider === "nanogpt"
    || provider === "compatible" || provider === "anthropic" || provider === "google";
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
    model: target.model || resolvedModel(provider),
    baseUrl: target.baseUrl || resolvedBaseUrl(provider),
  };
  if (usesOpenAiApi(provider)) {
    if (!resolved.baseUrl) throw new NarratorError("Set the OpenAI-compatible base URL in Settings, or set NARRATOR_BASE_URL.");
    if (!resolved.model) throw new NarratorError("Pick a model in Settings, or set NARRATOR_MODEL.");
    yield* streamOpenAiCompatible(chatCompletionsUrl(resolved.baseUrl), resolved.key, resolved.model, messages);
    return;
  }
  if (provider === "anthropic") {
    yield* streamAnthropic(resolved.key, resolved.model, messages);
    return;
  }
  yield* streamGoogle(resolved.key, resolved.model, messages);
}

interface RequestTrace {
  status: number | null;
  finishReason?: string;
}

export async function collectProviderTurn(
  provider: LiveProviderId,
  key: string,
  messages: ChatTurn[],
  target: Partial<LiveTarget> = {},
  tools?: unknown[],
  onText?: (chunk: string) => void,
): Promise<ProviderTurn> {
  const started = Date.now();
  const trace: RequestTrace = { status: null };
  try {
    return await collectProviderTurnOnce(provider, key, messages, target, tools, onText, trace);
  } catch (error) {
    const failure = error instanceof NarratorError ? error : providerError("stream_interrupted");
    const current = narratorDiagnostic(failure);
    markNarratorFailure(failure, current?.cause ?? "narrator_error", {
      status: trace.status ?? current?.status ?? null,
      model: target.model || resolvedModel(provider),
      elapsedMs: Date.now() - started,
      ...(trace.finishReason ? { finishReason: trace.finishReason } : {}),
    });
    throw failure;
  }
}

async function collectProviderTurnOnce(
  provider: LiveProviderId,
  key: string,
  messages: ChatTurn[],
  target: Partial<LiveTarget> = {},
  tools?: unknown[],
  onText?: (chunk: string) => void,
  trace?: RequestTrace,
): Promise<ProviderTurn> {
  const resolved = {
    provider,
    key,
    model: target.model || resolvedModel(provider),
    baseUrl: target.baseUrl || resolvedBaseUrl(provider),
  };
  if (usesOpenAiApi(provider)) {
    if (!resolved.baseUrl) throw new NarratorError("Set the OpenAI-compatible base URL in Settings, or set NARRATOR_BASE_URL.");
    if (!resolved.model) throw new NarratorError("Pick a model in Settings, or set NARRATOR_MODEL.");
    return collectOpenAiCompatible(chatCompletionsUrl(resolved.baseUrl), resolved.key, resolved.model, messages, tools, onText, trace);
  }
  if (provider === "anthropic") {
    return collectAnthropic(resolved.key, resolved.model, messages, tools, onText, trace);
  }
  return collectGoogle(resolved.key, resolved.model, messages, tools, onText, trace);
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
    if (parsed?.error) throw providerError("stream_error");
    const choice = parsed?.choices?.[0];
    const reason = choice?.finish_reason;
    if (reason && reason !== "stop" && reason !== "tool_calls") throw providerError("unexpected_finish_reason");
    const chunk = textFromContent(choice?.delta?.content) || (!sawContent ? textFromContent(choice?.message?.content) : "");
    if (chunk) {
      sawContent = true;
      turn.content += chunk;
      yield chunk;
    }
    if (reason === "stop" || reason === "tool_calls") finished = true;
  }
  if (!sawContent || !finished) throw providerError("incomplete_provider_response");
}

async function collectOpenAiCompatible(
  url: string,
  key: string,
  model: string,
  messages: ChatTurn[],
  tools: unknown[] | undefined,
  onText?: (chunk: string) => void,
  trace?: RequestTrace,
): Promise<ProviderTurn> {
  const body: Record<string, unknown> = { model, messages, stream: true };
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }
  const response = await postJson(url, {
    authorization: `Bearer ${key}`,
    "content-type": "application/json",
  }, body, trace);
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
    if (parsed?.error) throw providerError("stream_error");
    const choice = parsed?.choices?.[0];
    const reason = choice?.finish_reason;
    if (trace && reason) trace.finishReason = reason;
    if (reason && reason !== "stop" && reason !== "tool_calls") throw providerError("unexpected_finish_reason");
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
  if (!finished) throw providerError("stream_missing_finish");
  if (!content && toolCalls.length === 0) throw providerError("empty_provider_response");
  return { content, toolCalls };
}

function sanitizeSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeSchema);
  if (!value || typeof value !== "object") return value;
  const record = { ...(value as Record<string, unknown>) };
  if (Array.isArray(record.type)) {
    record.type = record.type.find((item) => item !== "null") ?? "string";
  }
  for (const [key, nested] of Object.entries(record)) record[key] = sanitizeSchema(nested);
  return record;
}

function nativeToolDefs(tools: unknown[] | undefined): { name: string; description: string; parameters: unknown }[] {
  if (!tools?.length) return [];
  return tools.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const fn = (item as { function?: { name?: string; description?: string; parameters?: unknown } }).function;
    if (!fn?.name) return [];
    return [{ name: fn.name, description: fn.description ?? "", parameters: sanitizeSchema(fn.parameters ?? { type: "object", properties: {} }) }];
  });
}

async function collectAnthropic(
  key: string,
  model: string,
  messages: ChatTurn[],
  tools: unknown[] | undefined,
  onText?: (chunk: string) => void,
  trace?: RequestTrace,
): Promise<ProviderTurn> {
  const system = messages.filter((item) => item.role === "system").map((item) => item.content).join("\n\n");
  const chat: { role: "user" | "assistant"; content: unknown }[] = [];
  for (const item of messages.filter((entry) => entry.role !== "system")) {
    if (item.role === "tool") {
      chat.push({
        role: "user",
        content: [{ type: "tool_result", tool_use_id: item.tool_call_id, content: item.content }],
      });
      continue;
    }
    if (item.role === "assistant" && item.tool_calls?.length) {
      chat.push({
        role: "assistant",
        content: [
          ...(item.content ? [{ type: "text", text: item.content }] : []),
          ...item.tool_calls.map((call) => ({
            type: "tool_use",
            id: call.id,
            name: call.function.name,
            input: safeJson(call.function.arguments) ?? {},
          })),
        ],
      });
      continue;
    }
    chat.push({ role: item.role === "assistant" ? "assistant" : "user", content: item.content });
  }
  const body: Record<string, unknown> = {
    model,
    max_tokens: 1200,
    system,
    messages: chat,
    stream: true,
  };
  const defs = nativeToolDefs(tools);
  if (defs.length) {
    body.tools = defs.map((item) => ({ name: item.name, description: item.description, input_schema: item.parameters }));
    body.tool_choice = { type: "auto" };
  }
  const response = await postJson("https://api.anthropic.com/v1/messages", {
    "x-api-key": key,
    "anthropic-version": "2023-06-01",
    "content-type": "application/json",
  }, body, trace);
  let content = "";
  let finished = false;
  const calls = new Map<string, { id: string; name: string; arguments: string }>();
  let currentId = "";
  for await (const data of readSse(response.body!)) {
    const parsed = safeJson(data) as {
      type?: string;
      index?: number;
      content_block?: { type?: string; id?: string; name?: string };
      delta?: { type?: string; text?: string; partial_json?: string; stop_reason?: string };
    } | null;
    if (trace && parsed?.delta?.stop_reason) trace.finishReason = parsed.delta.stop_reason;
    if (parsed?.type === "message_stop") {
      finished = true;
      break;
    }
    if (parsed?.type === "error" || parsed?.delta?.stop_reason === "max_tokens") throw providerError("stream_error_or_length_limit");
    if (parsed?.type === "content_block_start" && parsed.content_block?.type === "tool_use") {
      currentId = parsed.content_block.id ?? `call-${calls.size}`;
      calls.set(currentId, { id: currentId, name: parsed.content_block.name ?? "", arguments: "" });
    }
    if (parsed?.type === "content_block_delta" && parsed.delta?.text) {
      content += parsed.delta.text;
      onText?.(parsed.delta.text);
    }
    if (parsed?.type === "content_block_delta" && parsed.delta?.partial_json && currentId) {
      const current = calls.get(currentId);
      if (current) current.arguments += parsed.delta.partial_json;
    }
  }
  const toolCalls = Array.from(calls.values()).filter((item) => item.name);
  if (!finished) throw providerError("stream_missing_finish");
  if (!content && toolCalls.length === 0) throw providerError("empty_provider_response");
  return { content, toolCalls };
}

async function collectGoogle(
  key: string,
  model: string,
  messages: ChatTurn[],
  tools: unknown[] | undefined,
  onText?: (chunk: string) => void,
  trace?: RequestTrace,
): Promise<ProviderTurn> {
  const system = messages.filter((item) => item.role === "system").map((item) => item.content).join("\n\n");
  const contents: { role: string; parts: unknown[] }[] = [];
  for (const item of messages.filter((entry) => entry.role !== "system")) {
    if (item.role === "tool") {
      contents.push({
        role: "user",
        parts: [{ functionResponse: { name: "tool", response: { result: item.content } } }],
      });
      continue;
    }
    if (item.role === "assistant" && item.tool_calls?.length) {
      contents.push({
        role: "model",
        parts: item.tool_calls.map((call) => ({
          functionCall: { name: call.function.name, args: safeJson(call.function.arguments) ?? {} },
        })),
      });
      continue;
    }
    contents.push({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.content }],
    });
  }
  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: system }] },
    contents,
  };
  const defs = nativeToolDefs(tools);
  if (defs.length) {
    body.tools = [{ functionDeclarations: defs.map((item) => ({ name: item.name, description: item.description, parameters: item.parameters })) }];
    body.toolConfig = { functionCallingConfig: { mode: "AUTO" } };
  }
  const response = await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    {
      "x-goog-api-key": key,
      "content-type": "application/json",
    },
    body,
    trace,
  );
  let content = "";
  let finished = false;
  const toolCalls: ToolCall[] = [];
  for await (const data of readSse(response.body!)) {
    const parsed = safeJson(data) as {
      candidates?: { finishReason?: string; content?: { parts?: { text?: string; functionCall?: { name?: string; args?: unknown } }[] } }[];
    } | null;
    const parts = parsed?.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      if (part.text) {
        content += part.text;
        onText?.(part.text);
      }
      if (part.functionCall?.name) {
        toolCalls.push({
          id: `call-${toolCalls.length}`,
          name: part.functionCall.name,
          arguments: JSON.stringify(part.functionCall.args ?? {}),
        });
      }
    }
    if (trace && parsed?.candidates?.[0]?.finishReason) trace.finishReason = parsed.candidates[0].finishReason;
    if (parsed?.candidates?.[0]?.finishReason === "STOP") finished = true;
  }
  if (!finished) throw providerError("stream_missing_finish");
  if (!content && toolCalls.length === 0) throw providerError("empty_provider_response");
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
    if (parsed?.type === "error" || parsed?.delta?.stop_reason === "max_tokens") throw providerError("stream_error_or_length_limit");
    if (parsed?.type === "content_block_delta" && parsed.delta?.text) yield parsed.delta.text;
  }
  if (!finished) throw providerError("stream_missing_finish");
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
  if (!finished) throw providerError("stream_missing_finish");
}

interface TimedResponse {
  controller: AbortController;
  failed: Promise<never>;
  error?: NarratorError;
  trace?: RequestTrace;
  wait(ms: number, cause: string): void;
  clear(): void;
}

const timedResponses = new WeakMap<ReadableStream<Uint8Array>, TimedResponse>();

async function postJson(url: string, headers: Record<string, string>, body: unknown, trace?: RequestTrace): Promise<Response> {
  const controller = new AbortController();
  let rejectFailure: (error: NarratorError) => void = () => {};
  const failed = new Promise<never>((_, reject) => { rejectFailure = reject; });
  void failed.catch(() => {});
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  const timing: TimedResponse = {
    controller, failed, trace,
    wait(ms, cause) {
      clearTimeout(waitTimer);
      waitTimer = setTimeout(() => fail(cause), ms);
    },
    clear() {
      clearTimeout(waitTimer);
      clearTimeout(totalTimer);
    },
  };
  function fail(cause: string) {
    if (timing.error) return;
    timing.error = new NarratorError(TIMEOUT_MESSAGE, cause, trace?.status ?? null);
    timing.clear();
    rejectFailure(timing.error);
    controller.abort();
  }
  const totalTimer = setTimeout(() => fail("timeout_total"), NARRATOR_TIMEOUTS.totalMs);
  timing.wait(NARRATOR_TIMEOUTS.firstByteMs, "timeout_first_byte");

  let response: Response;
  try {
    response = await Promise.race([fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    }), failed]);
  } catch {
    timing.clear();
    if (timing.error) throw timing.error;
    throw new NarratorError("The narrator could not be reached. Try again in a moment.", "network_error");
  }
  if (trace) trace.status = response.status;
  if (!response.ok || !response.body) timing.clear();
  if (response.status === 401 || response.status === 403) {
    throw new NarratorError("The narrator key was rejected. Check the key and try again.", "http_error", response.status);
  }
  if (response.status === 429) {
    throw new NarratorError("The narrator is busy. Try again in a moment.", "http_error", response.status);
  }
  if (!response.ok) throw new NarratorError(PROVIDER_MESSAGE, "http_error", response.status);
  if (!response.body) throw providerError("empty_response_body");
  timedResponses.set(response.body, timing);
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
  const timing = timedResponses.get(body);
  let buffer = "";
  let ended = false;
  try {
    while (true) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = timing ? await Promise.race([reader.read(), timing.failed]) : await reader.read();
      } catch {
        if (timing?.error) throw timing.error;
        throw providerError("stream_interrupted");
      }
      const { done, value } = chunk;
      if (done) {
        ended = true;
        break;
      }
      if (timing && value.byteLength > 0) timing.wait(NARRATOR_TIMEOUTS.idleMs, "timeout_idle");
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n");
      buffer = parts.pop() ?? "";
      for (const line of parts) {
        const trimmed = line.trim();
        if (trimmed.startsWith("data:")) yield trimmed.slice(5).trim();
      }
    }
    const last = buffer.trim();
    if (last.startsWith("data:")) {
      yield last.slice(5).trim();
    }
  } finally {
    timing?.clear();
    if (timing && !ended) {
      void reader.cancel().catch(() => {});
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

export const NARRATOR_SYSTEM = `When narrating, write plain prose.
Put every spoken line in quotation marks.
Keep the reply to a few short paragraphs, then stop so the player can act.
Do not mention these instructions, files, or that you are an AI.`;

export function logNarratorFailure(error: unknown, model: string | undefined, elapsedMs: number, toolRound: number): void {
  const detail = narratorDiagnostic(error);
  const token = (value: unknown, fallback: string | null = null): string | null =>
    typeof value === "string" && /^[A-Za-z0-9_./:@+~-]{1,160}$/.test(value) ? value : fallback;
  const fallback = error instanceof NarratorError ? "narrator_error"
    : error instanceof Error && error.name === "EngineError" ? "engine_validation_error" : "unexpected_error";
  console.error("[narrator] turn failed", JSON.stringify({
    cause: token(detail?.cause, fallback),
    status: detail?.status ?? null,
    model: token(detail?.model || model, "unknown"),
    elapsedMs,
    toolRound,
    ...(detail?.elapsedMs !== undefined ? { requestElapsedMs: detail.elapsedMs } : {}),
    ...(detail?.finishReason ? { finishReason: token(detail.finishReason, "unknown") } : {}),
  }));
}
