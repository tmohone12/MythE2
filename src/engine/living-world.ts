import { recordRoll, type DiceRecord } from "./dice";
import { DAY_MINUTES } from "./event-templates";
import { promiseIsOverdue } from "./story-changes";
import type {
  CampaignState,
  EngineSnapshot,
  FactionProjectRuntime,
  FactionRuntime,
  LedgerEvent,
  NewsItem,
  OffscreenNpcRuntime,
  ProposedChange,
} from "./types";
import { listFactions, upgradeFactionRuntime, type FactionRecord } from "@/world/factions";
import { projectWorld } from "./migrate";

export const NOTICEABLE_ATTITUDE = 15;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

export function factionOfCharacter(factions: FactionRecord[], characterId: string): FactionRecord | undefined {
  return factions.find((faction) => faction.members.includes(characterId));
}

export function ensureFactionRuntime(campaign: CampaignState, faction: FactionRecord): FactionRuntime {
  const current = campaign.factions[faction.id];
  const upgraded = upgradeFactionRuntime(current ?? {
    id: faction.id,
    stock: faction.stock,
    pressureLevel: faction.pressure.level,
    pressureThreshold: faction.pressure.threshold,
    pressureKind: faction.pressure.kind,
    fired: false,
  }, faction);
  campaign.factions[faction.id] = upgraded;
  return upgraded;
}

export function advanceProjects(
  runtime: FactionRuntime,
  faction: FactionRecord,
  minutes: number,
  seed: string,
  tickKey: string,
  dice: DiceRecord[],
): FactionProjectRuntime[] {
  const fraction = minutes / DAY_MINUTES;
  const projects = (runtime.projects ?? []).map((project) => ({ ...project }));
  for (const project of projects) {
    if (project.status !== "active") continue;
    const pace = Math.max(1, Math.round(((runtime.strength ?? faction.strength) / 8) * fraction * 10));
    const roll = recordRoll(seed, `project:${project.id}`, 4, tickKey, project.id);
    dice.push(roll);
    const gain = Math.max(0, pace + (roll.result - 2));
    project.progress = clamp(project.progress + gain, 0, 100);
    if (project.progress >= 100) {
      project.status = "complete";
      continue;
    }
    if ((runtime.stock <= 0 || runtime.pressureLevel >= runtime.pressureThreshold + 2) && roll.result === 1) {
      project.status = "failed";
    }
  }
  return projects;
}

export function playerReactionChanges(
  snapshot: EngineSnapshot,
  campaign: CampaignState,
  events: LedgerEvent[],
): { changes: ProposedChange[]; notices: NewsItem[] } {
  const factions = listFactions(projectWorld(snapshot));
  const playerId = campaign.playerCharacterId ?? "";
  const changes: ProposedChange[] = [];
  const notices: NewsItem[] = [];
  const deltas = new Map<string, number>();

  const bump = (factionId: string, delta: number) => {
    deltas.set(factionId, (deltas.get(factionId) ?? 0) + delta);
  };

  for (const event of events) {
    const payload = event.payload;
    if (event.kind === "set_relationship") {
      const fromId = String(payload.fromId ?? "");
      const toId = String(payload.toId ?? "");
      const type = String(payload.type ?? "");
      const other = fromId === playerId ? toId : toId === playerId ? fromId : "";
      const faction = other ? factionOfCharacter(factions, other) : undefined;
      if (!faction) continue;
      if (type === "ally" || type === "friend" || type === "patron") bump(faction.id, 12);
      if (type === "enemy" || type === "rival") bump(faction.id, -16);
    }
    if (event.kind === "resolve_promise") {
      const promise = campaign.promises?.find((item) => item.id === payload.promiseId);
      if (!promise) continue;
      const other = promise.fromId === playerId ? promise.toId : promise.toId === playerId ? promise.fromId : "";
      const faction = other ? factionOfCharacter(factions, other) : undefined;
      if (!faction) continue;
      if (payload.status === "kept") bump(faction.id, 14);
      if (payload.status === "broken") {
        bump(faction.id, -22);
        notices.push({
          id: `news-broken-${promise.id}`,
          day: campaign.calendarDay,
          text: `${faction.name} treats the broken promise as a debt: ${promise.what}`,
          factionId: faction.id,
          placeId: faction.holdings[0] ?? null,
          secret: false,
          eventId: null,
        });
      }
    }
    if (event.kind === "resolve_thread") {
      for (const faction of factions) {
        if (faction.members.includes(playerId) || faction.holdings.includes(snapshot.scenes[0]?.locationId ?? "")) {
          bump(faction.id, 6);
        }
      }
    }
    if (event.kind === "gain_item" || event.kind === "lose_item") {
      const faction = factions.find((item) => item.holdings.includes(campaign.locations[playerId] ?? ""));
      if (faction) bump(faction.id, event.kind === "gain_item" ? 3 : -3);
    }
    if (event.kind === "record_check") {
      const check = payload.check as { tier?: string } | undefined;
      const faction = factions.find((item) => item.holdings.includes(campaign.locations[playerId] ?? ""));
      if (faction && (check?.tier === "failure" || check?.tier === "critical_failure")) bump(faction.id, -4);
      if (faction && (check?.tier === "success" || check?.tier === "critical")) bump(faction.id, 4);
    }
    if (event.kind === "move" && payload.entityId === playerId) {
      const faction = factions.find((item) => item.holdings.includes(String(payload.locationId ?? "")));
      if (faction) bump(faction.id, 2);
    }
  }

  for (const promise of campaign.promises ?? []) {
    if (!promiseIsOverdue(promise, campaign.calendarDay)) continue;
    const other = promise.fromId === playerId ? promise.toId : promise.toId === playerId ? promise.fromId : "";
    const faction = other ? factionOfCharacter(factions, other) : undefined;
    if (!faction) continue;
    bump(faction.id, -8);
    notices.push({
      id: `news-overdue-${promise.id}`,
      day: campaign.calendarDay,
      text: `${faction.name} notes that a promise is overdue: ${promise.what}`,
      factionId: faction.id,
      placeId: faction.holdings[0] ?? null,
      secret: false,
      eventId: null,
    });
  }

  for (const faction of factions) {
    const delta = deltas.get(faction.id) ?? 0;
    if (!delta) continue;
    const runtime = ensureFactionRuntime(campaign, faction);
    const next = clamp((runtime.attitudeToPlayer ?? 0) + delta, -100, 100);
    changes.push({
      kind: "set_faction_state",
      factionId: faction.id,
      stock: runtime.stock,
      pressureLevel: runtime.pressureLevel,
      fired: runtime.fired,
      strength: runtime.strength,
      attitudeToPlayer: next,
      attitudes: runtime.attitudes,
      projects: runtime.projects,
    });
    runtime.attitudeToPlayer = next;
    if (Math.abs(delta) >= NOTICEABLE_ATTITUDE) {
      notices.push({
        id: `news-attitude-${faction.id}-${campaign.calendarDay}`,
        day: campaign.calendarDay,
        text: `${faction.name} is now ${next >= 20 ? "warmer" : next <= -20 ? "colder" : "more guarded"} toward you.`,
        factionId: faction.id,
        placeId: faction.holdings[0] ?? null,
        secret: false,
        eventId: null,
      });
    }
  }

  for (const item of notices) {
    changes.push({ kind: "queue_news", item });
  }
  return { changes, notices };
}

export function offscreenGoalOf(snapshot: EngineSnapshot, characterId: string, factions: FactionRecord[]): OffscreenNpcRuntime {
  const entity = snapshot.entities.find((item) => item.id === characterId);
  const authored = typeof entity?.fields.offscreenGoal === "string" ? entity.fields.offscreenGoal.trim() : "";
  const faction = factionOfCharacter(factions, characterId);
  const project = faction?.projects[0];
  if (authored.startsWith("move:")) {
    return {
      characterId,
      goal: authored,
      targetPlaceId: authored.slice(5).trim() || null,
      projectId: null,
      progress: 0,
      done: false,
    };
  }
  if (authored.startsWith("work:")) {
    return {
      characterId,
      goal: authored,
      targetPlaceId: project?.placeId ?? faction?.holdings[0] ?? null,
      projectId: authored.slice(5).trim() || project?.id || null,
      progress: 0,
      done: false,
    };
  }
  return {
    characterId,
    goal: authored || (project ? `work:${project.id}` : "wait"),
    targetPlaceId: project?.placeId ?? faction?.holdings[0] ?? null,
    projectId: project?.id ?? null,
    progress: 0,
    done: false,
  };
}

export function advanceOffscreenNpcs(
  snapshot: EngineSnapshot,
  campaign: CampaignState,
  minutes: number,
  seed: string,
  tickKey: string,
): { changes: ProposedChange[]; dice: DiceRecord[]; news: NewsItem[] } {
  const factions = listFactions(projectWorld(snapshot));
  const scene = snapshot.scenes.find((item) => item.campaignId === campaign.id);
  const present = new Set(scene?.participantIds ?? []);
  const playerId = campaign.playerCharacterId ?? "";
  const changes: ProposedChange[] = [];
  const dice: DiceRecord[] = [];
  const news: NewsItem[] = [];
  const important = new Set(factions.flatMap((faction) => faction.members));
  const fraction = minutes / DAY_MINUTES;

  for (const characterId of [...important].sort()) {
    if (characterId === playerId || present.has(characterId)) continue;
    const status = campaign.statuses?.[characterId];
    if (status === "dead" || status === "missing" || status === "imprisoned") continue;
    const current = campaign.offscreen?.[characterId] ?? offscreenGoalOf(snapshot, characterId, factions);
    if (current.done) continue;
    const roll = recordRoll(seed, `npc:${characterId}`, 4, tickKey, characterId);
    dice.push(roll);
    const next: OffscreenNpcRuntime = {
      ...current,
      progress: clamp(current.progress + Math.max(1, Math.round(20 * fraction)) + roll.result, 0, 100),
    };
    if (next.progress >= 100) {
      next.done = true;
      if (next.targetPlaceId && campaign.locations[characterId] !== next.targetPlaceId) {
        changes.push({ kind: "move", entityId: characterId, locationId: next.targetPlaceId });
      }
      const name = snapshot.entities.find((item) => item.id === characterId)?.name ?? "Someone";
      const place = next.targetPlaceId ? snapshot.entities.find((item) => item.id === next.targetPlaceId)?.name : "";
      news.push({
        id: `news-npc-${characterId}-${tickKey}`,
        day: campaign.calendarDay,
        text: place ? `${name} was seen at ${place}.` : `${name} finished quiet work off-screen.`,
        factionId: factionOfCharacter(factions, characterId)?.id ?? null,
        placeId: next.targetPlaceId,
        secret: false,
        eventId: null,
      });
    }
    changes.push({ kind: "set_offscreen_npc", npc: next });
    campaign.offscreen ??= {};
    campaign.offscreen[characterId] = next;
  }
  for (const item of news) changes.push({ kind: "queue_news", item });
  return { changes, dice, news };
}

export function worldPulse(
  snapshot: EngineSnapshot,
  campaignId: string,
  viewpointIds: string[],
  holdForDialogue: boolean,
): NewsItem[] {
  if (holdForDialogue) return [];
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return [];
  const knows = (item: NewsItem) => viewpointIds.some((holderId) => snapshot.knowledge.some((record) =>
    record.campaignId === campaignId &&
    record.holderId === holderId &&
    (record.statement.includes(item.text) || record.statement.includes(item.text.slice(0, 28)) || Boolean(item.eventId && record.statement.includes(item.text.slice(0, 20)))),
  ));
  const known = (campaign.newsQueue ?? []).filter((item) => knows(item));
  const placeId = snapshot.scenes.find((item) => item.campaignId === campaignId)?.locationId;
  return known
    .slice()
    .sort((left, right) => {
      const leftHere = left.placeId && left.placeId === placeId ? 1 : 0;
      const rightHere = right.placeId && right.placeId === placeId ? 1 : 0;
      return rightHere - leftHere || right.day - left.day || left.id.localeCompare(right.id);
    })
    .slice(0, 3);
}
