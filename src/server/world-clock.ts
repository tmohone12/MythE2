import { pendingClockCause, evaluateClock, commitClockChanges } from "@/engine/world-clock";
import { clockAlreadyCommitted, restoreScene, stageClock } from "@/story/journal";
import { directPlot } from "@/story/plot-director";
import { buildArchive } from "@/story/archive";
import { loadCampaign, saveWorldClock } from "@/storage/story-files";
import { loadWorld, settings, vault, view } from "./vault";
import { fileId } from "@/storage/story-files";
import type { ChatTurn } from "@/story/providers";

export async function inspectWorldClock(storyId: string) {
  return vault(async (tx) => {
    const current = await loadCampaign(tx, fileId(storyId));
    if (!current) throw new Error("Unknown story.");
    const world = await loadWorld(tx);
    const journal = current.scene.story.journal ?? [];
    const record = restoreScene(world, storyId, current.scene.story.character_id, current.scene.story.place_id, journal, current.initial, current.overlay);
    const campaign = record.snapshot.campaigns[0];
    return {
      storyId,
      day: campaign.calendarDay,
      pending: pendingClockCause(record),
      factions: campaign.factions,
      events: campaign.worldEvents,
      ticks: campaign.simTicks,
    };
  });
}

export async function advanceWorldClock(
  storyId: string,
  generate?: (chat: ChatTurn[]) => Promise<string>,
) {
  const read = await vault(async (tx) => {
    const current = await loadCampaign(tx, fileId(storyId));
    if (!current) throw new Error("Unknown story.");
    const world = await loadWorld(tx);
    const journal = current.scene.story.journal ?? [];
    const record = restoreScene(world, storyId, current.scene.story.character_id, current.scene.story.place_id, journal, current.initial, current.overlay);
    return { current, world, journal, record, narrator: await settings(tx) };
  });
  const last = read.journal.at(-1);
  if (!last || clockAlreadyCommitted(last)) {
    return read.current ? view(read.current, read.world) : null;
  }
  const pending = pendingClockCause(read.record);
  if (!pending || pending.causeTurnId !== last.turn.id) {
    return view(read.current, read.world);
  }

  const campaignId = read.record.snapshot.campaigns[0].id;
  const plan = evaluateClock(read.record, campaignId, pending.causeTurnId, { days: pending.days, minutes: pending.minutes });
  const archive = buildArchive(storyId, read.current.scene.story.character_id, read.journal, read.current.scene.messages);
  const arcText = archive.arcs.slice(-2).map((arc) => JSON.stringify(arc)).join("\n");
  const { directorEnabled, fallbackDecision } = await import("@/engine/world-clock");
  const decision = directorEnabled() || generate
    ? await directPlot({
      shortlist: plan.shortlist,
      arcText,
      provider: read.narrator.provider,
      keys: read.narrator.keys,
      model: read.narrator.model,
      baseUrl: read.narrator.baseUrl,
      generate,
    })
    : fallbackDecision(plan.shortlist, arcText);
  const committed = commitClockChanges(plan, decision, read.record, campaignId);
  const staged = stageClock(read.record, last, committed.changes);
  if (staged.replayed) return view(read.current, read.world);

  return vault(async (tx) => {
    const latest = await loadCampaign(tx, fileId(storyId));
    if (!latest) throw new Error("Unknown story.");
    const saved = await saveWorldClock(tx, read.world, {
      ...latest.scene.story,
      updated_at: new Date().toISOString(),
      journal: latest.scene.story.journal,
    }, latest.scene.messages, staged.entry);
    return view(saved, read.world);
  });
}
