import { expect, it } from "vitest";
import { createSampleWorld } from "@/world/seed";
import { runScene } from "./run";

const input = {
  world: createSampleWorld(), characterId: "char-aurion", characterSlug: "aurion",
  placeId: "place-emberhold", history: [], kind: "turn", mode: "do", playerText: "pay 2 marks to Lysara Vael",
  provider: "standin", storyId: "sample-run", replyId: "answer1", journal: [],
} as const;
const turn = { ...input, history: [], journal: [] };
it("anchors the chapter to the replacement reply without changing the move event", async () => {
  const move = await runScene({ ...turn, playerText: "go to The Glass Harbor" });
  const retry = await runScene({ ...turn, replyId: "new-reply", kind: "retry", journal: [move.entry] });
  expect(retry.entry.events).toEqual(move.entry.events);
  const history = ["Old hall", "New dock"].map((content, i) => ({
    id: i ? "new-reply" : "first", role: "narrator" as const, content, action_mode: null,
  }));
  await runScene({ ...turn, kind: "continue", replyId: "next", journal: [retry.entry], history }, async chat => {
    const dialogue = chat[0].content.split("## Recent dialogue")[1] ?? "";
    expect(dialogue).toContain("New dock");
    return "The boat drifts in.";
  });
});
it("sends the resulting scene to the narrator and reuses its events on retry", async () => {
  const first = await runScene(turn);
  expect(first.entry.receipt?.marks).toBe(8);
  expect(first.content).toMatch(/8 marks/);
  const retry = await runScene({ ...turn, kind: "retry", replyId: "answer2", journal: [first.entry],
    history: [{ id: "player1", role: "player", action_mode: "do", content: "You pay 2 marks to Lysara Vael." }] });
  expect(retry.entry.events).toEqual(first.entry.events);
  expect(retry.entry.receipt?.marks).toBe(8);
  const travel = await runScene({ ...turn, replyId: "answer3", journal: [retry.entry], playerText: "go to The Glass Harbor" });
  expect(travel.locationId).toBe("place-harbor");
  const hall = await runScene({ ...turn, replyId: "answer-hall", journal: [travel.entry], playerText: "go to The High Hall", placeId: travel.locationId });
  expect(hall.locationId).toBe("place-emberhold-hall");
  const back = await runScene({ ...turn, replyId: "answer-hold", journal: [travel.entry, hall.entry], playerText: "go to Emberhold", placeId: hall.locationId });
  expect(back.locationId).toBe("place-emberhold");
  expect(travel.content).toContain("Maera");
  expect(travel.content).not.toContain("Harbor Compact");
  expect(travel.entry.receipt?.marks).toBe(8);
});
it("assembles a single GM request with scoped evidence, bounded history and no stale tool results", async () => {
  const history = Array.from({length: 60}, (_, index) => ({
    id: `dialogue-${index}`, role: "narrator" as const, action_mode: null,
    content: `Chapter ${index}. The harbor bell rang. `.repeat(20),
  }));
  const chats: import("./providers").ChatTurn[][] = [];
  const answer = await runScene({ ...turn, history, playerText: "Ask Lysara about the harbor bell" }, async chat => {
    chats.push(chat);
    return "Lysara glances toward the harbor.";
  });
  expect(chats).toHaveLength(1);
  const system = chats[0][0].content;
  expect(system).toContain("Game Master");
  expect(system).toContain("## Story so far");
  expect(system).toContain("## Recent dialogue");
  expect(system).toContain("## This turn");
  expect(system.split("## Player beliefs")[1] ?? "").not.toContain("promised to the Harbor Compact");
  expect(system).toContain("She promised the Emberglass blade to the Harbor Compact");
  expect(system).not.toContain("The tide pays.");
  expect(chats[0].at(-1)?.content).toContain("harbor bell");
  expect(answer.entry.receipt?.historyIds.length).toBeLessThan(history.length);
  expect(answer.entry.events).toEqual([]);
});