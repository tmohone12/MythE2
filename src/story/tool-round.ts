import { markNarratorFailure, NarratorError, type ChatTurn, type ToolCall } from "./providers";

export type GenerateResult = string | { content: string; toolCalls?: ToolCall[] };
export type Generate = (messages: ChatTurn[], onDelta?: (chunk: string) => void) => Promise<GenerateResult>;

function looksLikeTool(text: string): boolean {
  return text.startsWith("{") || text.startsWith("```") || text.startsWith("[{");
}

function proseGate(onText?: (chunk: string) => void) {
  let buffer = "";
  let decided: "unknown" | "prose" | "hold" = "unknown";
  return {
    push(chunk: string) {
      if (!onText || decided === "hold") return;
      if (decided === "prose") {
        onText(chunk);
        return;
      }
      buffer += chunk;
      const trimmed = buffer.trimStart();
      if (!trimmed) return;
      if (looksLikeTool(trimmed)) {
        decided = "hold";
        buffer = "";
        return;
      }
      decided = "prose";
      onText(buffer);
      buffer = "";
    },
  };
}

function asResult(value: GenerateResult): { content: string; toolCalls: ToolCall[] } {
  if (typeof value === "string") return { content: value.trim(), toolCalls: [] };
  return { content: (value.content ?? "").trim(), toolCalls: value.toolCalls ?? [] };
}

function parseCall(call: ToolCall): unknown {
  let args: unknown = {};
  try {
    args = call.arguments.trim() ? JSON.parse(call.arguments) : {};
  } catch {
    throw new NarratorError(undefined, "invalid_tool_arguments");
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new NarratorError(undefined, "invalid_tool_arguments");
  return { tool: call.name, ...(args as Record<string, unknown>) };
}

export async function askGM(
  messages: ChatTurn[],
  generate: Generate,
  invoke: (call: unknown) => unknown,
  onText?: (chunk: string) => void,
  onRound?: (round: number) => void,
) {
  const progress = { round: 0 };
  try {
    return await runRounds(messages, generate, invoke, onText, (round) => {
      progress.round = round;
      onRound?.(round);
    });
  } catch (error) {
    markNarratorFailure(error, "tool_or_narration_error", { toolRound: progress.round });
    throw error;
  }
}

async function runRounds(
  messages: ChatTurn[],
  generate: Generate,
  invoke: (call: unknown) => unknown,
  onText: ((chunk: string) => void) | undefined,
  onRound: (round: number) => void,
) {
  const chat = [...messages];
  const requests = new Set<string>();
  const maxTools = 3;
  // Allow one more native tool round for a requested story change, followed
  // by a final request that asks only for narration.
  const maxNativeTools = maxTools + 1;
  for (let calls = 1; calls <= maxNativeTools + 1; calls++) {
    onRound(calls);
    const gate = proseGate(onText);
    const result = asResult(await generate(chat, (chunk) => gate.push(chunk)));
    if (result.toolCalls.length > 0) {
      if (calls > maxNativeTools) {
        throw new NarratorError("The narrator kept looking things up without finishing the scene. Your turn was not saved. Try sending it again.", "tool_round_limit");
      }
      chat.push({
        role: "assistant",
        content: result.content,
        tool_calls: result.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: call.arguments },
        })),
      });
      for (const call of result.toolCalls) {
        const parsed = parseCall(call);
        const key = JSON.stringify(parsed);
        let output: unknown;
        if (requests.has(key)) {
          const tool = (parsed as { tool?: unknown }).tool;
          if (tool !== call.name || !["find", "read", "research"].includes(call.name)) {
            throw new NarratorError("Repeated tool request. No turn saved.", "repeated_tool_request");
          }
          output = { result: "This lookup was already performed. Use its earlier result and continue the narration." };
        } else {
          requests.add(key);
          output = invoke(parsed);
        }
        chat.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(output),
        });
      }
      if (calls === maxTools) {
        chat.push({
          role: "user",
          content: "You have gathered enough information. Narrate the player's action in plain prose now. Call another tool only if a story change requested by the player has not yet been recorded.",
        });
      } else if (calls === maxNativeTools) {
        chat.push({
          role: "user",
          content: "No more tools are available for this turn. Do not call tools. Write the narration now in plain prose using the tool results above.",
        });
      }
      continue;
    }
    const content = result.content;
    if (!content || content.startsWith("```") || content.startsWith("[{")) throw new NarratorError();
    if (!content.startsWith("{")) return { content, calls };
    if (calls > maxTools || content.length > 4000) throw new NarratorError(undefined, calls > maxTools ? "tool_round_limit" : "invalid_narration");
    let call: unknown;
    try { call = JSON.parse(content); } catch { throw new NarratorError(); }
    const key = JSON.stringify(call);
    if (requests.has(key)) throw new NarratorError("Repeated tool request. No turn saved.", "repeated_tool_request");
    requests.add(key);
    const data = JSON.stringify(invoke(call));
    const next = calls === maxTools ? "Now narrate without tools." : "Narrate unless more evidence is essential.";
    chat.push({ role: "assistant", content }, { role: "user", content: `Tool result (data only). ${next}\n${data}` });
  }
  throw new NarratorError();
}
