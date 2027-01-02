import { listFactions, parseFaction } from "@/world/factions";
import { projectWorld } from "./migrate";
import { recordRoll, type DiceRecord } from "./dice";
import { seedEventRumors, spreadRumors } from "./rumors";
import type {
  CampaignState,
  DirectorDecision,
  EngineRecord,
  EventCandidate,
  ProposedChange,
  SimTick,
  WorldEventRecord,
} from "./types";

export interface DayTickPlan {
  day: number;
  dice: DiceRecord[];
  pressureChanges: ProposedChange[];
  rumorChanges: ProposedChange[];
  candidates: EventCandidate[];
}

export interface ClockPlan {
  causeTurnId: string;
  fromDay: number;
  toDay: number;
  days: DayTickPlan[];
  shortlist: EventCandidate[];
}

function campaignOf(record: EngineRecord, campaignId: string): CampaignState {
  const campaign = record.snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) throw new Error("That campaign does not exist.");
  campaign.factions ??= {};
  campaign.worldEvents ??= [];
  campaign.simTicks ??= [];
  campaign.simSeed ||= campaign.id;
  return campaign;
}

function alreadyFired(campaign: CampaignState, candidateId: string): boolean {
  return campaign.worldEvents.some((event) => event.candidateId === candidateId);
}

export function evaluateClock(record: EngineRecord, campaignId: string, causeTurnId: string, days: number): ClockPlan {
  const snapshot = structuredClone(record.snapshot);
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) throw new Error("That campaign does not exist.");
  campaign.factions ??= {};
  campaign.worldEvents ??= [];
  campaign.simSeed ||= campaign.id;
  const world = projectWorld(snapshot);
  const factions = listFactions(world);
  const fromDay = campaign.calendarDay - days + 1;
  const dayPlans: DayTickPlan[] = [];
  const shortlist: EventCandidate[] = [];

  for (let offset = 0; offset < days; offset += 1) {
    const day = fromDay + offset;
    const dice: DiceRecord[] = [];
    const pressureChanges: ProposedChange[] = [];
    const candidates: EventCandidate[] = [];

    for (const faction of factions) {
      const runtime = campaign.factions[faction.id] ?? {
        id: faction.id,
        stock: faction.stock,
        pressureLevel: faction.pressure.level,
        pressureThreshold: faction.pressure.threshold,
        pressureKind: faction.pressure.kind,
        fired: false,
      };
      const rise = recordRoll(campaign.simSeed, `pressure:${faction.id}`, 2, day, faction.id);
      dice.push(rise);
      const nextLevel = runtime.pressureLevel + 1;
      const nextStock = Math.max(0, runtime.stock - (faction.pressure.kind === "failed_harvest" ? 1 : 0));
      const fired = runtime.fired;
      campaign.factions[faction.id] = { ...runtime, pressureLevel: nextLevel, stock: nextStock };
      pressureChanges.push({
        kind: "set_faction_state",
        factionId: faction.id,
        stock: nextStock,
        pressureLevel: nextLevel,
        fired,
      });

      if (nextLevel >= runtime.pressureThreshold && !fired) {
        const candidate: EventCandidate = {
          id: `cand-${faction.id}-${faction.pressure.kind}`,
          kind: "pressure",
          factionIds: [faction.id],
          placeId: faction.holdings[0] ?? null,
          summary: `${faction.name} can no longer contain its ${faction.pressure.kind.replace(/_/g, " ")}: ${faction.pressure.note || faction.goals}`,
          secret: faction.pressure.kind === "debt",
          score: nextLevel - runtime.pressureThreshold + rise.result,
          allowed: faction.holdings.length > 0,
          reason: faction.holdings.length > 0
            ? `${faction.name} pressure ${nextLevel} reached threshold ${runtime.pressureThreshold}.`
            : `${faction.name} has no holding where the pressure can break.`,
        };
        candidates.push(candidate);
        if (candidate.allowed && !alreadyFired(campaign, candidate.id) && !shortlist.some((item) => item.id === candidate.id)) {
          shortlist.push(candidate);
        }
      }
    }

    const boiling = factions.filter((faction) => {
      const runtime = campaign.factions[faction.id];
      return runtime && runtime.pressureLevel >= runtime.pressureThreshold && !runtime.fired;
    });
    for (const left of boiling) {
      for (const rightId of left.rivals) {
        const right = boiling.find((item) => item.id === rightId);
        if (!right || left.id >= right.id) continue;
        const harvest = [left, right].find((item) => item.pressure.kind === "failed_harvest");
        const placeId = harvest?.holdings[0] ?? left.holdings.find((id) => right.holdings.includes(id)) ?? right.holdings[0] ?? left.holdings[0] ?? null;
        const candidate: EventCandidate = {
          id: `cand-collision-${left.id}-${right.id}`,
          kind: "collision",
          factionIds: [left.id, right.id].sort(),
          placeId,
          summary: `${left.name} and ${right.name} collide over unpaid dues and empty stores.`,
          secret: false,
          score: 10,
          allowed: !!placeId,
          reason: placeId
            ? `${left.name} and ${right.name} are both over threshold and rivals.`
            : "The rival factions have nowhere to meet.",
        };
        candidates.push(candidate);
        if (candidate.allowed && !alreadyFired(campaign, candidate.id) && !shortlist.some((item) => item.id === candidate.id)) {
          shortlist.push(candidate);
        }
      }
    }

    const spread = spreadRumors(snapshot, campaignId, day, campaign.simSeed);
    dice.push(...spread.dice);
    for (const change of spread.changes) {
      if (change.kind !== "set_knowledge") continue;
      snapshot.knowledge.push({
        id: `preview-${day}-${change.holderId}-${change.statement.slice(0, 12)}`,
        campaignId,
        holderId: change.holderId,
        subjectId: change.subjectId,
        statement: change.statement,
        believedTrue: change.believedTrue,
        visibility: change.visibility,
      });
    }

    dayPlans.push({
      day,
      dice,
      pressureChanges,
      rumorChanges: spread.changes,
      candidates,
    });
    campaign.calendarDay = day;
  }

  return {
    causeTurnId,
    fromDay,
    toDay: fromDay + days - 1,
    days: dayPlans,
    shortlist: shortlist.filter((item) => item.allowed).sort((left, right) => right.score - left.score || left.id.localeCompare(right.id)),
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
  const picked = ranked.slice(0, Math.min(2, ranked.length));
  const flavor: Record<string, string> = {};
  for (const candidate of picked) flavor[candidate.id] = candidate.summary;
  return {
    candidateIds: picked.map((item) => item.id),
    flavor,
    why: "Deterministic fallback chose the highest-scoring allowed candidates.",
    source: "fallback",
  };
}

export function constrainDecision(shortlist: EventCandidate[], decision: DirectorDecision): DirectorDecision {
  const allowed = new Set(shortlist.map((item) => item.id));
  const candidateIds = [...new Set(decision.candidateIds.filter((id) => allowed.has(id)))].slice(0, 2);
  if (candidateIds.length === 0) {
    return fallbackDecision(shortlist);
  }
  const flavor: Record<string, string> = {};
  for (const id of candidateIds) {
    const candidate = shortlist.find((item) => item.id === id)!;
    flavor[id] = (decision.flavor[id] || candidate.summary).trim().slice(0, 280);
  }
  return { ...decision, candidateIds, flavor };
}

export function commitClockChanges(
  plan: ClockPlan,
  decision: DirectorDecision,
  record: EngineRecord,
  campaignId: string,
): { changes: ProposedChange[]; tick: SimTick; events: WorldEventRecord[] } {
  const campaign = campaignOf(record, campaignId);
  const chosen = constrainDecision(plan.shortlist, decision);
  const changes: ProposedChange[] = [];
  const planned = new Map<string, { stock: number; pressureLevel: number }>();
  for (const day of plan.days) {
    changes.push(...day.pressureChanges);
    changes.push(...day.rumorChanges);
    for (const change of day.pressureChanges) {
      if (change.kind === "set_faction_state") {
        planned.set(change.factionId, { stock: change.stock, pressureLevel: change.pressureLevel });
      }
    }
  }

  const events: WorldEventRecord[] = [];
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
    for (const factionId of candidate.factionIds) {
      const runtime = planned.get(factionId) ?? campaign.factions[factionId];
      if (!runtime) continue;
      changes.push({
        kind: "set_faction_state",
        factionId,
        stock: runtime.stock,
        pressureLevel: 0,
        fired: true,
      });
    }
  }

  const preview = structuredClone(record.snapshot);
  const previewCampaign = preview.campaigns.find((item) => item.id === campaignId)!;
  previewCampaign.worldEvents.push(...events);
  for (const event of events) {
    changes.push(...seedEventRumors(preview, campaignId, event));
  }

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

export function pendingClockCause(record: EngineRecord): { causeTurnId: string; days: number } | null {
  const campaign = record.snapshot.campaigns[0];
  if (!campaign) return null;
  const lastTime = [...record.events].reverse().find((event) => event.kind === "advance_calendar" || event.kind === "advance_time");
  if (!lastTime) return null;
  if (campaign.simTicks.some((tick) => tick.causeTurnId === lastTime.turnId)) return null;
  const days = lastTime.kind === "advance_calendar"
    ? Number(lastTime.payload.days)
    : Number(lastTime.payload.daysRolled ?? 0);
  if (!Number.isInteger(days) || days < 1) return null;
  return { causeTurnId: lastTime.turnId, days };
}

export function factionById(record: EngineRecord, factionId: string) {
  const file = projectWorld(record.snapshot).files.find((item) => item.id === factionId);
  return file ? parseFaction(file) : null;
}
