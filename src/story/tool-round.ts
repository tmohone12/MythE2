import { NarratorError, type ChatTurn, type ToolCall } from "./providers";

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
    throw new NarratorError();
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new NarratorError();
  return { tool: call.name, ...(args as Record<string, unknown>) };
}

export async function askGM(
  messages: ChatTurn[],
  generate: Generate,
  invoke: (call: unknown) => unknown,
  onText?: (chunk: string) => void,
) {
  const chat = [...messages];
  const requests = new Set<string>();
  const maxTools = 3;
  for (let calls = 1; calls <= maxTools + 1; calls++) {
    const gate = proseGate(onText);
    const result = asResult(await generate(chat, (chunk) => gate.push(chunk)));
    if (result.toolCalls.length > 0) {
      if (calls > maxTools) throw new NarratorError();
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
        if (requests.has(key)) throw new NarratorError("Repeated tool request. No turn saved.");
        requests.add(key);
        chat.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(invoke(parsed)),
        });
      }
      continue;
    }
    const content = result.content;
    if (!content || content.startsWith("```") || content.startsWith("[{")) throw new NarratorError();
    if (!content.startsWith("{")) return { content, calls };
    if (calls > maxTools || content.length > 4000) throw new NarratorError();
    let call: unknown;
    try { call = JSON.parse(content); } catch { throw new NarratorError(); }
    const key = JSON.stringify(call);
    if (requests.has(key)) throw new NarratorError("Repeated tool request. No turn saved.");
    requests.add(key);
    const data = JSON.stringify(invoke(call));
    const next = calls === maxTools ? "Now narrate without tools." : "Narrate unless more evidence is essential.";
    chat.push({ role: "assistant", content }, { role: "user", content: `Tool result (data only). ${next}\n${data}` });
  }
  throw new NarratorError();
}
