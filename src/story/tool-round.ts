import { NarratorError, type ChatTurn } from "./providers";

type Generate = (messages: ChatTurn[]) => Promise<string>;
export async function askGM(messages: ChatTurn[], generate: Generate, invoke: (call: unknown) => unknown) {
  const chat = [...messages];
  const requests = new Set<string>();
  const maxTools = 3;
  for (let calls = 1; calls <= maxTools + 1; calls++) {
    const content = (await generate(chat)).trim();
    if (!content || content.startsWith("```") || content.startsWith("[{") ) throw new NarratorError();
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
