import { listFactions, parseFaction, upgradeFactionRuntime } from "@/world/factions";
import { projectWorld } from "./migrate";
import { recordRoll, type DiceRecord } from "./dice";
import { seedEventRumors, spreadRumors } from "./rumors";
import {
  buildShortlist,
  campaignMinutes,
  defaultTemplates,
  DAY_MINUTES,
  MAX_EVENTS_PER_TICK,
} from "./event-templates";
import {
  advanceOffscreenNpcs,
  advanceProjects,
  ensureFactionRuntime,
  playerReactionChanges,
} from "./living-world";
import type {
  CampaignState,
  DirectorDecision,
  DirectorProposal,
  EngineRecord,
  EventCandidate,
  EventTemplate,
  NewsItem,
  ProposedChange,
  SimTick,
  WorldEventRecord,
} from "./types";

export interface DayTickPlan {
  day: number;
  minutes: number;
  dice: DiceRecord[];
  pressureChanges: ProposedChange[];
  rumorChanges: ProposedChange[];
  worldChanges: ProposedChange[];
  candidates: EventCandidate[];
}

export interface ClockPlan {
  causeTurnId: string;
  fromDay: number;
  toDay: number;
  minutes: number;
  days: DayTickPlan[];
  shortlist: EventCandidate[];
  reactionChanges: ProposedChange[];
}

export interface ClockSpan {
  days?: number;
  minutes?: number;
}

function campaignOf(record: EngineRecord, campaignId: string): CampaignState {
  const campaign = record.snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) throw new Error("That campaign does not exist.");
  campaign.factions ??= {};
  campaign.worldEvents ??= [];
  campaign.simTicks ??= [];
  campaign.simSeed ||= campaign.id;
  campaign.newsQueue ??= [];
  campaign.eventCooldowns ??= {};
  campaign.offscreen ??= {};
  campaign.prices ??= {};
  campaign.eventTemplates ??= [];
  return campaign;
}

function spanOf(daysOrSpan: number | ClockSpan): { days: number; minutes: number } {
  if (typeof daysOrSpan === "number") {
    const days = Math.max(0, Math.trunc(daysOrSpan));
    return { days, minutes: days * DAY_MINUTES };
  }
  const minutes = Math.max(0, Math.trunc(daysOrSpan.minutes ?? ((daysOrSpan.days ?? 0) * DAY_MINUTES)));
  const days = Math.max(daysOrSpan.days ?? 0, Math.floor(minutes / DAY_MINUTES));
  return { days, minutes };
}

function templatesFor(campaign: CampaignState, factions: ReturnType<typeof listFactions>): EventTemplate[] {
  const authored = campaign.eventTemplates ?? [];
  const seen = new Set(authored.map((item) => item.id));
  return [...authored, ...defaultTemplates(factions).filter((item) => !seen.has(item.id))];
}

function factionChange(runtime: ReturnType<typeof upgradeFactionRuntime>): ProposedChange {
  return {
    kind: "set_faction_state",
    factionId: runtime.id,
    stock: runtime.stock,
    pressureLevel: runtime.pressureLevel,
    fired: runtime.fired,
    strength: runtime.strength,
    attitudeToPlayer: runtime.attitudeToPlayer,
    attitudes: runtime.attitudes,
    projects: runtime.projects,
  };
}

export function evaluateClock(
  record: EngineRecord,
  campaignId: string,
  causeTurnId: string,
  daysOrSpan: number | ClockSpan,
): ClockPlan {
  const snapshot = structuredClone(record.snapshot);
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) throw new Error("That campaign does not exist.");
  campaign.factions ??= {};
  campaign.worldEvents ??= [];
  campaign.simSeed ||= campaign.id;
  campaign.newsQueue ??= [];
  campaign.eventCooldowns ??= {};
  campaign.offscreen ??= {};
  const world = projectWorld(snapshot);
  const factions = listFactions(world);
  const span = spanOf(daysOrSpan);
  const fromDay = span.days > 0 ? campaign.calendarDay - span.days + 1 : campaign.calendarDay;
  const dayPlans: DayTickPlan[] = [];
  const causeEvents = record.events.filter((event) => event.turnId === causeTurnId);
  const reactions = playerReactionChanges(snapshot, campaign, causeEvents);

  const slices: { day: number; minutes: number; dayTick: boolean }[] = [];
  if (span.days > 0) {
    for (let offset = 0; offset < span.days; offset += 1) {
      slices.push({ day: fromDay + offset, minutes: DAY_MINUTES, dayTick: true });
    }
    const leftover = span.minutes - span.days * DAY_MINUTES;
    if (leftover > 0) slices.push({ day: fromDay + span.days, minutes: leftover, dayTick: false });
  } else if (span.minutes > 0) {
    slices.push({ day: fromDay, minutes: span.minutes, dayTick: false });
  } else {
    slices.push({ day: fromDay, minutes: 0, dayTick: false });
  }

  for (const slice of slices) {
    const dice: DiceRecord[] = [];
    const pressureChanges: ProposedChange[] = [];
    const worldChanges: ProposedChange[] = [];
    const tickKey = `${causeTurnId}:${slice.day}:${slice.minutes}`;

    for (const faction of factions) {
      const runtime = ensureFactionRuntime(campaign, faction);
      if (slice.dayTick) {
        const rise = recordRoll(campaign.simSeed, `pressure:${faction.id}`, 2, slice.day, faction.id);
        dice.push(rise);
        runtime.pressureLevel += 1;
        runtime.stock = Math.max(0, runtime.stock - (faction.pressure.kind === "failed_harvest" ? 1 : 0));
      }
      runtime.projects = advanceProjects(runtime, faction, slice.minutes, campaign.simSeed, tickKey, dice);
      campaign.factions[faction.id] = runtime;
      pressureChanges.push(factionChange(runtime));
    }

    if (slice.minutes > 0) {
      const npc = advanceOffscreenNpcs(snapshot, campaign, slice.minutes, campaign.simSeed, tickKey);
      dice.push(...npc.dice);
      worldChanges.push(...npc.changes);
    }

    const spread = slice.dayTick
      ? spreadRumors(snapshot, campaignId, slice.day, campaign.simSeed)
      : { changes: [] as ProposedChange[], dice: [] as DiceRecord[] };
    dice.push(...spread.dice);
    for (const change of spread.changes) {
      if (change.kind !== "set_knowledge") continue;
      snapshot.knowledge.push({
        id: `preview-${slice.day}-${change.holderId}-${change.statement.slice(0, 12)}`,
        campaignId,
        holderId: change.holderId,
        subjectId: change.subjectId,
        statement: change.statement,
        believedTrue: change.believedTrue,
        visibility: change.visibility,
      });
    }

    const now = campaignMinutes(campaign) + slice.minutes;
    const candidates = buildShortlist(templatesFor(campaign, factions), campaign, factions, now);
    dayPlans.push({
      day: slice.day,
      minutes: slice.minutes,
      dice,
      pressureChanges,
      rumorChanges: spread.changes,
      worldChanges,
      candidates,
    });
    if (slice.dayTick) campaign.calendarDay = slice.day;
    campaign.simMinutes = now;
  }

  const shortlist = (dayPlans.at(-1)?.candidates ?? [])
    .filter((item) => item.allowed)
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));

  return {
    causeTurnId,
    fromDay,
    toDay: campaign.calendarDay,
    minutes: span.minutes,
    days: dayPlans,
    shortlist,
    reactionChanges: reactions.changes,
  };
}

export function fallbackDecision(shortlist: EventCandidate[], arcText = ""): DirectorDecision {
  if (shortlist.length === 0) {
    return { candidateIds: [], flavor: {}, why: "No candidate was allowed by the world state.", source: "none" };
  }
  const ranked = [...shortlist].sort((left, right) => {
    const leftArc = arcText && left.summary.toLowerCase().split(/\W+/).some((word) => word.length > 3 && arcText.toLowerCase().includes(word)) ? 1 : 0;
    const rightArc = arcText && right.summary.toLowerCase().split(/\W+/).some((word) => word.length > 3 && arcText.toLowerCase().includes(word)) ? 1 : 0;
    return rightArc - leftArc || right.score - left.score || left.id.localeCompare(right.id);
  });
  const picked = ranked.slice(0, Math.min(MAX_EVENTS_PER_TICK, ranked.length));
  const flavor: Record<string, string> = {};
  for (const candidate of picked) flavor[candidate.id] = candidate.summary;
  return {
    candidateIds: picked.map((item) => item.id),
    flavor,
    why: "Deterministic fallback chose the highest-scoring allowed candidates.",
    source: "fallback",
  };
}

export function validateProposal(proposal: DirectorProposal | null | undefined, record: EngineRecord): DirectorProposal | null {
  if (!proposal || !proposal.summary.trim()) return null;
  const snapshot = record.snapshot;
  const factionIds = proposal.factionIds.filter((id) => snapshot.entities.some((entity) => entity.id === id && entity.typeId === "type-faction")).slice(0, 3);
  const placeId = proposal.placeId && snapshot.entities.some((entity) => entity.id === proposal.placeId && snapshot.types.find((type) => type.id === entity.typeId)?.designation === "place")
    ? proposal.placeId
    : null;
  const effects = (proposal.effects ?? []).filter((effect) => {
    if (effect.kind === "rumor") return Boolean(effect.statement?.trim() && effect.holderId && snapshot.entities.some((entity) => entity.id === effect.holderId));
    if (effect.kind === "price") return Boolean(effect.key && typeof effect.amount === "number" && effect.amount >= 0);
    if (effect.kind === "move") return Boolean(effect.characterId && effect.placeId && snapshot.entities.some((entity) => entity.id === effect.characterId) && snapshot.entities.some((entity) => entity.id === effect.placeId));
    if (effect.kind === "attitude") return Boolean(effect.factionId && typeof effect.delta === "number" && snapshot.entities.some((entity) => entity.id === effect.factionId));
    if (effect.kind === "thread") return Boolean(effect.title?.trim() && effect.summary?.trim());
    return false;
  }).slice(0, 4);
  return {
    summary: proposal.summary.trim().slice(0, 280),
    factionIds,
    placeId,
    secret: Boolean(proposal.secret),
    effects,
  };
}

export function constrainDecision(shortlist: EventCandidate[], decision: DirectorDecision, record?: EngineRecord): DirectorDecision {
  const allowed = new Set(shortlist.map((item) => item.id));
  const candidateIds = [...new Set(decision.candidateIds.filter((id) => allowed.has(id)))].slice(0, MAX_EVENTS_PER_TICK);
  const proposal = record ? validateProposal(decision.proposal, record) : null;
  if (candidateIds.length === 0 && !proposal) {
    return fallbackDecision(shortlist);
  }
  const flavor: Record<string, string> = {};
  for (const id of candidateIds) {
    const candidate = shortlist.find((item) => item.id === id)!;
    flavor[id] = (decision.flavor[id] || candidate.summary).trim().slice(0, 280);
  }
  return { ...decision, candidateIds, flavor, proposal };
}

function newsFromEvent(event: WorldEventRecord): NewsItem {
  return {
    id: `news-${event.id}`,
    day: event.day,
    text: event.flavor || event.summary,
    factionId: event.factionIds[0] ?? null,
    placeId: event.placeId,
    secret: event.secret,
    eventId: event.id,
  };
}

export function commitClockChanges(
  plan: ClockPlan,
  decision: DirectorDecision,
  record: EngineRecord,
  campaignId: string,
): { changes: ProposedChange[]; tick: SimTick; events: WorldEventRecord[] } {
  const campaign = campaignOf(record, campaignId);
  const chosen = constrainDecision(plan.shortlist, decision, record);
  const changes: ProposedChange[] = [...plan.reactionChanges];
  const planned = new Map<string, { stock: number; pressureLevel: number; runtime: ReturnType<typeof upgradeFactionRuntime> }>();
  for (const day of plan.days) {
    changes.push(...day.pressureChanges);
    changes.push(...day.rumorChanges);
    changes.push(...day.worldChanges);
    for (const change of day.pressureChanges) {
      if (change.kind === "set_faction_state") {
        planned.set(change.factionId, {
          stock: change.stock,
          pressureLevel: change.pressureLevel,
          runtime: upgradeFactionRuntime({
            id: change.factionId,
            stock: change.stock,
            pressureLevel: change.pressureLevel,
            pressureThreshold: campaign.factions[change.factionId]?.pressureThreshold ?? 1,
            pressureKind: campaign.factions[change.factionId]?.pressureKind ?? "pressure",
            fired: change.fired,
            strength: change.strength,
            attitudeToPlayer: change.attitudeToPlayer,
            attitudes: change.attitudes,
            projects: change.projects,
          }),
        });
      }
    }
  }

  const events: WorldEventRecord[] = [];
  const now = campaignMinutes(campaign) + plan.minutes;
  for (const candidateId of chosen.candidateIds) {
    const candidate = plan.shortlist.find((item) => item.id === candidateId);
    if (!candidate) continue;
    const event: WorldEventRecord = {
      id: `wevt-${plan.causeTurnId}-${candidate.id}`,
      causeTurnId: plan.causeTurnId,
      candidateId: candidate.id,
      day: plan.toDay,
      factionIds: candidate.factionIds,
      placeId: candidate.placeId,
      summary: candidate.summary,
      flavor: chosen.flavor[candidate.id] || candidate.summary,
      secret: candidate.secret,
      templateId: candidate.templateId,
      kind: candidate.kind,
    };
    events.push(event);
    changes.push({
      kind: "world_event",
      eventId: event.id,
      causeTurnId: event.causeTurnId,
      candidateId: event.candidateId,
      day: event.day,
      factionIds: event.factionIds,
      placeId: event.placeId,
      summary: event.summary,
      flavor: event.flavor,
      secret: event.secret,
    });
    changes.push({ kind: "queue_news", item: newsFromEvent(event) });
    if (candidate.templateId) {
      changes.push({ kind: "set_event_cooldown", templateId: candidate.templateId, atMinutes: now });
    }
    for (const factionId of candidate.factionIds) {
      const plannedRuntime = planned.get(factionId)?.runtime ?? campaign.factions[factionId];
      if (!plannedRuntime) continue;
      const projects = (plannedRuntime.projects ?? []).map((project) =>
        project.status === "complete" || project.status === "failed"
          ? { ...project, status: "active" as const, progress: 0 }
          : project,
      );
      changes.push({
        kind: "set_faction_state",
        factionId,
        stock: plannedRuntime.stock,
        pressureLevel: candidate.kind === "pressure" || candidate.kind === "collision" ? 0 : plannedRuntime.pressureLevel,
        fired: true,
        strength: plannedRuntime.strength,
        attitudeToPlayer: plannedRuntime.attitudeToPlayer,
        attitudes: plannedRuntime.attitudes,
        projects,
      });
    }
  }

  if (chosen.proposal) {
    const proposal = chosen.proposal;
    const event: WorldEventRecord = {
      id: `wevt-${plan.causeTurnId}-proposal`,
      causeTurnId: plan.causeTurnId,
      candidateId: "cand-proposal",
      day: plan.toDay,
      factionIds: proposal.factionIds,
      placeId: proposal.placeId,
      summary: proposal.summary,
      flavor: proposal.summary,
      secret: proposal.secret,
      kind: "proposal",
    };
    events.push(event);
    changes.push({
      kind: "world_event",
      eventId: event.id,
      causeTurnId: event.causeTurnId,
      candidateId: event.candidateId,
      day: event.day,
      factionIds: event.factionIds,
      placeId: event.placeId,
      summary: event.summary,
      flavor: event.flavor,
      secret: event.secret,
    });
    changes.push({ kind: "queue_news", item: newsFromEvent(event) });
    for (const effect of proposal.effects) {
      if (effect.kind === "rumor" && effect.holderId && effect.statement) {
        changes.push({
          kind: "set_knowledge",
          holderId: effect.holderId,
          subjectId: proposal.placeId,
          statement: effect.statement.trim().slice(0, 280),
          believedTrue: true,
          visibility: "holder",
        });
      }
      if (effect.kind === "price" && effect.key && typeof effect.amount === "number") {
        changes.push({ kind: "set_price", key: effect.key, amount: Math.max(0, Math.trunc(effect.amount)) });
      }
      if (effect.kind === "move" && effect.characterId && effect.placeId) {
        changes.push({ kind: "move", entityId: effect.characterId, locationId: effect.placeId });
      }
      if (effect.kind === "attitude" && effect.factionId && typeof effect.delta === "number") {
        const runtime = campaign.factions[effect.factionId];
        if (runtime) {
          changes.push({
            kind: "set_faction_state",
            factionId: effect.factionId,
            stock: runtime.stock,
            pressureLevel: runtime.pressureLevel,
            fired: runtime.fired,
            strength: runtime.strength,
            attitudeToPlayer: Math.max(-100, Math.min(100, (runtime.attitudeToPlayer ?? 0) + Math.trunc(effect.delta))),
            attitudes: runtime.attitudes,
            projects: runtime.projects,
          });
        }
      }
      if (effect.kind === "thread" && effect.title && effect.summary) {
        changes.push({
          kind: "open_thread",
          id: `thread-${plan.causeTurnId}-proposal`,
          title: effect.title.trim().slice(0, 80),
          threadKind: "other",
          summary: effect.summary.trim().slice(0, 280),
          characterIds: [],
          placeId: proposal.placeId,
        });
      }
    }
  }

  const preview = structuredClone(record.snapshot);
  const previewCampaign = preview.campaigns.find((item) => item.id === campaignId)!;
  previewCampaign.worldEvents.push(...events);
  for (const event of events) {
    changes.push(...seedEventRumors(preview, campaignId, event));
  }

  changes.push({ kind: "set_sim_minutes", minutes: now });

  const tick: SimTick = {
    id: `tick-${plan.causeTurnId}`,
    causeTurnId: plan.causeTurnId,
    day: plan.toDay,
    dice: plan.days.flatMap((day) => day.dice),
    candidates: plan.days.flatMap((day) => day.candidates),
    director: chosen,
    committedEventIds: events.map((event) => event.id),
  };
  changes.push({ kind: "record_sim_tick", tick });
  return { changes, tick, events };
}

export function pendingClockCause(record: EngineRecord): { causeTurnId: string; days: number; minutes: number } | null {
  const campaign = record.snapshot.campaigns[0];
  if (!campaign) return null;
  const lastTurnId = record.turns.at(-1)?.id;
  if (!lastTurnId) return null;
  if (campaign.simTicks.some((tick) => tick.causeTurnId === lastTurnId)) return null;
  const turnEvents = record.events.filter((event) => event.turnId === lastTurnId);
  const lastTime = [...turnEvents].reverse().find((event) => event.kind === "advance_calendar" || event.kind === "advance_time");
  const days = lastTime?.kind === "advance_calendar"
    ? Number(lastTime.payload.days)
    : lastTime?.kind === "advance_time"
      ? Number(lastTime.payload.daysRolled ?? 0)
      : 0;
  const minutes = lastTime?.kind === "advance_calendar"
    ? days * DAY_MINUTES
    : lastTime?.kind === "advance_time"
      ? Number(lastTime.payload.minutes ?? 0)
      : 0;
  const reacted = turnEvents.some((event) =>
    ["set_relationship", "resolve_promise", "resolve_thread", "gain_item", "lose_item", "record_check", "move"].includes(event.kind),
  );
  if ((!Number.isFinite(minutes) || minutes < 1) && !reacted) return null;
  return {
    causeTurnId: lastTurnId,
    days: Number.isInteger(days) && days > 0 ? days : 0,
    minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : 0,
  };
}

export function factionById(record: EngineRecord, factionId: string) {
  const file = projectWorld(record.snapshot).files.find((item) => item.id === factionId);
  return file ? parseFaction(file) : null;
}

export function directorEnabled(): boolean {
  return process.env.MYTHE2_DIRECTOR === "1";
}
