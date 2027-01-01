import { NarratorError, type ChatTurn } from "./providers";

export type Generate = (messages: ChatTurn[], onDelta?: (chunk: string) => void) => Promise<string>;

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
    const content = (await generate(chat, (chunk) => gate.push(chunk))).trim();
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
