import type { CampaignState, EngineSnapshot } from "@/engine/types";
import { promiseIsOverdue } from "@/engine/story-changes";
import { completeSentences } from "./text";

export function relevantThreads(campaign: CampaignState, presentIds: readonly string[], placeId: string) {
  return (campaign.threads ?? []).filter((thread) => {
    if (thread.status !== "open") return false;
    if (!thread.characterIds.length && !thread.placeId) return true;
    if (thread.placeId && thread.placeId === placeId) return true;
    return thread.characterIds.some((id) => presentIds.includes(id));
  }).slice(0, 6);
}

export function relevantPromises(campaign: CampaignState, presentIds: readonly string[]) {
  return (campaign.promises ?? []).filter((promise) => {
    if (promise.status !== "open") return false;
    return presentIds.includes(promise.fromId) || presentIds.includes(promise.toId);
  }).slice(0, 6);
}

export function formatThreadsAndPromises(
  snapshot: EngineSnapshot,
  presentIds: readonly string[],
  placeId: string,
): string {
  const campaign = snapshot.campaigns[0];
  if (!campaign) return "";
  const nameOf = (id: string) => snapshot.entities.find((item) => item.id === id)?.name ?? "someone";
  const lines: string[] = [];
  for (const thread of relevantThreads(campaign, presentIds, placeId)) {
    lines.push(`- Thread (${thread.kind}): ${thread.title}. ${completeSentences(thread.summary, 140)}`);
  }
  for (const promise of relevantPromises(campaign, presentIds)) {
    const overdue = promiseIsOverdue(promise, campaign.calendarDay) ? " OVERDUE." : "";
    const due = promise.dueLabel || (promise.dueDay ? `Day ${promise.dueDay}` : "no set day");
    lines.push(`- Promise: ${nameOf(promise.fromId)} promised ${nameOf(promise.toId)} ${completeSentences(promise.what, 120)} Due: ${due}.${overdue}`);
  }
  return lines.join("\n");
}
