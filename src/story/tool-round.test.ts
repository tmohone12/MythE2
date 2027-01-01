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
