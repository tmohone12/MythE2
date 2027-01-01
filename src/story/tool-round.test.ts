import { it, expect } from "vitest";
import { askGM } from "./tool-round";

it("never parses a tool mention inside prose as a command", async () => {
  const prose = 'She wrote {"tool":"update"} in the sand.';
  const reply = await askGM([], async () => prose, () => { throw Error("not a command"); });
  expect(reply).toEqual({ content: prose, calls: 1 });
});
it("rejects recursive tool chains", async () => {
  const request = '{"tool":"research","query":"harbor"}';
  await expect(askGM([], async () => request, () => [])).rejects.toThrow();
  const reply = await askGM([], async messages => messages.length ? "The harbor is quiet." : request,
    call => { expect(call).toEqual({ tool: "research", query: "harbor" }); return []; });
  expect(reply.calls).toBe(2);
});
it("resolves a name before reading a field, without adding a classifier call", async () => {
  const chat = [JSON.stringify({tool:"find",query:"Lysara"}), JSON.stringify({tool:"read",id:"char-lysara",fields:["bio"]}), "Lysara turns."];
  const reply = await askGM([], async () => chat.shift()!, () => []);
  expect(reply).toEqual({content:"Lysara turns.",calls:3});
});
it("streams prose as it arrives and holds tool JSON until the round finishes", async () => {
  const seen: string[] = [];
  const reply = await askGM([], async (_messages, onDelta) => {
    onDelta?.("The hall ");
    onDelta?.("is quiet.");
    return "The hall is quiet.";
  }, () => [], (chunk) => seen.push(chunk));
  expect(reply.content).toBe("The hall is quiet.");
  expect(seen.join("")).toBe("The hall is quiet.");

  const held: string[] = [];
  const rounds = ['{"tool":"find","query":"Lysara"}', "Lysara turns."];
  const tooled = await askGM([], async (_messages, onDelta) => {
    const next = rounds.shift()!;
    onDelta?.(next);
    return next;
  }, () => [], (chunk) => held.push(chunk));
  expect(tooled).toEqual({ content: "Lysara turns.", calls: 2 });
  expect(held.join("")).toBe("Lysara turns.");
});
