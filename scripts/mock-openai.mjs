import { createServer } from "node:http";

const port = Number(process.env.MOCK_OPENAI_PORT || 4010);
const delayMs = Number(process.env.MOCK_OPENAI_DELAY_MS || 45);

function proseFor(messages) {
  const lastUser = [...messages].reverse().find((item) => item.role === "user")?.content ?? "";
  if (lastUser.includes("Tool result")) {
    return [
      "Lysara glances toward the high windows. ",
      "The hall keeps its old heat. ",
      "\"I heard you,\" she says. ",
      "\"Ask plainly, and Emberhold will answer.\"",
    ];
  }
  if (/open in the current scene/i.test(lastUser)) {
    return [
      "Emberhold holds the last of the day. ",
      "Aurion stands in the hall. ",
      "\"You came down from the high halls,\" Lysara says. ",
      "\"Say what you came to do.\"",
    ];
  }
  return [
    "The moment settles over Emberhold. ",
    "\"I heard you,\" Lysara says. ",
    "\"The hall will remember what you choose.\"",
  ];
}

const server = createServer(async (req, res) => {
  if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
    res.writeHead(404).end();
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const lastUser = [...messages].reverse().find((item) => item.role === "user")?.content ?? "";
  const wantsTool = !lastUser.includes("Tool result") && /who is here|look around|Lysara/i.test(lastUser);
  const parts = wantsTool ? ['{"tool":"find","query":"Lysara"}'] : proseFor(messages);

  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
  });
  if (!body.stream) {
    res.end(JSON.stringify({ choices: [{ message: { content: parts.join("") } }] }));
    return;
  }
  for (const part of parts) {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  res.write('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n');
  res.write("data: [DONE]\n\n");
  res.end();
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Mock OpenAI-compatible narrator on http://127.0.0.1:${port}/v1`);
});
