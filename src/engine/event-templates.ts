import type { CampaignState, EventCandidate, EventTemplate, FactionRuntime } from "./types";
import type { FactionRecord } from "@/world/factions";

export const MAX_EVENTS_PER_TICK = 2;
export const MAX_SHORTLIST = 8;
export const DAY_MINUTES = 1440;

export function campaignMinutes(campaign: CampaignState): number {
  if (typeof campaign.simMinutes === "number" && Number.isFinite(campaign.simMinutes)) return campaign.simMinutes;
  return ((campaign.calendarDay - 1) * DAY_MINUTES) + (campaign.clockMinutes ?? 8 * 60);
}

export function cooldownReady(campaign: CampaignState, templateId: string, cooldownMinutes: number, now: number): boolean {
  const last = campaign.eventCooldowns?.[templateId];
  if (typeof last !== "number") return true;
  return now - last >= cooldownMinutes;
}

export function defaultTemplates(factions: FactionRecord[]): EventTemplate[] {
  const templates: EventTemplate[] = [];
  for (const faction of factions) {
    templates.push({
      id: `tmpl-pressure-${faction.id}`,
      kind: "pressure",
      summary: `${faction.name} can no longer contain its ${faction.pressure.kind.replace(/_/g, " ")}: ${faction.pressure.note || faction.goals}`,
      factionIds: [faction.id],
      placeId: faction.holdings[0] ?? null,
      cooldownMinutes: 3 * DAY_MINUTES,
      weight: 6,
      secret: faction.pressure.kind === "debt",
      conditions: { minPressure: faction.pressure.threshold, requiresPlace: true },
    });
    for (const project of faction.projects) {
      templates.push({
        id: `tmpl-project-complete-${project.id}`,
        kind: "project_complete",
        summary: `${faction.name} finishes ${project.title}.`,
        factionIds: [faction.id],
        placeId: project.placeId,
        cooldownMinutes: 2 * DAY_MINUTES,
        weight: 7,
        secret: !project.visible,
        conditions: { projectStatus: "complete" },
      });
      templates.push({
        id: `tmpl-project-fail-${project.id}`,
        kind: "project_fail",
        summary: `${faction.name} fails at ${project.title}.`,
        factionIds: [faction.id],
        placeId: project.placeId,
        cooldownMinutes: 2 * DAY_MINUTES,
        weight: 5,
        secret: !project.visible,
        conditions: { projectStatus: "failed" },
      });
    }
    templates.push({
      id: `tmpl-bounty-${faction.id}`,
      kind: "bounty",
      summary: `${faction.name} posts a bounty after turning against the player.`,
      factionIds: [faction.id],
      placeId: faction.holdings[0] ?? null,
      cooldownMinutes: 4 * DAY_MINUTES,
      weight: 8,
      secret: false,
      conditions: { attitudeBelow: -40 },
    });
    templates.push({
      id: `tmpl-envoy-${faction.id}`,
      kind: "envoy",
      summary: `An envoy from ${faction.name} arrives to take the player's measure.`,
      factionIds: [faction.id],
      placeId: faction.holdings[0] ?? null,
      cooldownMinutes: 3 * DAY_MINUTES,
      weight: 4,
      secret: false,
      conditions: { attitudeAbove: 20, attitudeBelow: 39 },
    });
    templates.push({
      id: `tmpl-ally-${faction.id}`,
      kind: "ally_help",
      summary: `${faction.name} offers help to the player.`,
      factionIds: [faction.id],
      placeId: faction.holdings[0] ?? null,
      cooldownMinutes: 4 * DAY_MINUTES,
      weight: 7,
      secret: false,
      conditions: { attitudeAbove: 40 },
    });
  }
  for (const left of factions) {
    for (const rightId of left.rivals) {
      if (left.id >= rightId) continue;
      const right = factions.find((item) => item.id === rightId);
      if (!right) continue;
      templates.push({
        id: `tmpl-collision-${left.id}-${right.id}`,
        kind: "collision",
        summary: `${left.name} and ${right.name} collide over unpaid dues and empty stores.`,
        factionIds: [left.id, right.id].sort(),
        placeId: left.holdings.find((id) => right.holdings.includes(id)) ?? left.holdings[0] ?? right.holdings[0] ?? null,
        cooldownMinutes: 4 * DAY_MINUTES,
        weight: 10,
        secret: false,
        conditions: { minPressure: Math.min(left.pressure.threshold, right.pressure.threshold), requiresPlace: true },
      });
    }
  }
  return templates;
}

function projectStatus(runtime: FactionRuntime | undefined, status: string): boolean {
  return Boolean(runtime?.projects?.some((project) => project.status === status));
}

export function templateAllowed(
  template: EventTemplate,
  campaign: CampaignState,
  factions: FactionRecord[],
  now: number,
): { allowed: boolean; reason: string; score: number } {
  if (!cooldownReady(campaign, template.id, template.cooldownMinutes, now)) {
    return { allowed: false, reason: "Cooldown has not elapsed.", score: 0 };
  }
  const primary = template.factionIds[0] ? campaign.factions[template.factionIds[0]] : undefined;
  const record = factions.find((item) => item.id === template.factionIds[0]);
  if (template.conditions.requiresPlace && !template.placeId) {
    return { allowed: false, reason: "The event has nowhere to happen.", score: 0 };
  }
  if (typeof template.conditions.minPressure === "number") {
    if (template.kind === "collision") {
      const boiling = template.factionIds.every((id) => {
        const runtime = campaign.factions[id];
        return runtime && runtime.pressureLevel >= runtime.pressureThreshold;
      });
      if (!boiling) return { allowed: false, reason: "Rival pressure is not boiling.", score: 0 };
    } else if (!primary || primary.pressureLevel < (primary.pressureThreshold || template.conditions.minPressure)) {
      return { allowed: false, reason: "Pressure is still below the threshold.", score: 0 };
    }
  }
  if (typeof template.conditions.attitudeBelow === "number" && (primary?.attitudeToPlayer ?? 0) > template.conditions.attitudeBelow) {
    return { allowed: false, reason: "Attitude is not low enough.", score: 0 };
  }
  if (typeof template.conditions.attitudeAbove === "number" && (primary?.attitudeToPlayer ?? 0) < template.conditions.attitudeAbove) {
    return { allowed: false, reason: "Attitude is not high enough.", score: 0 };
  }
  if (template.conditions.projectStatus && !projectStatus(primary, template.conditions.projectStatus)) {
    return { allowed: false, reason: "The project has not reached that outcome.", score: 0 };
  }
  const pressureScore = primary ? Math.max(0, primary.pressureLevel - primary.pressureThreshold + 1) : 0;
  const attitudeScore = Math.abs(primary?.attitudeToPlayer ?? 0) / 20;
  return {
    allowed: true,
    reason: `${record?.name ?? template.factionIds[0] ?? "The world"} meets ${template.kind} conditions.`,
    score: template.weight + pressureScore + attitudeScore,
  };
}

export function buildShortlist(
  templates: EventTemplate[],
  campaign: CampaignState,
  factions: FactionRecord[],
  now: number,
): EventCandidate[] {
  const candidates: EventCandidate[] = [];
  for (const template of templates) {
    const check = templateAllowed(template, campaign, factions, now);
    candidates.push({
      id: `cand-${template.id}`,
      kind: template.kind,
      factionIds: [...template.factionIds],
      placeId: template.placeId,
      summary: template.summary,
      secret: template.secret,
      score: check.score,
      allowed: check.allowed,
      reason: check.reason,
      templateId: template.id,
    });
  }
  return candidates
    .filter((item) => item.allowed)
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
    .slice(0, MAX_SHORTLIST);
}

export function validateAuthoredTemplates(raw: unknown, factionIds: Set<string>, placeIds: Set<string>): EventTemplate[] {
  if (!Array.isArray(raw)) return [];
  const templates: EventTemplate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id.trim() || typeof row.summary !== "string" || !row.summary.trim()) continue;
    const factionList = Array.isArray(row.factionIds) ? row.factionIds.filter((id): id is string => typeof id === "string" && factionIds.has(id)) : [];
    const placeId = typeof row.placeId === "string" && placeIds.has(row.placeId) ? row.placeId : null;
    templates.push({
      id: row.id.trim(),
      kind: typeof row.kind === "string" && row.kind.trim() ? row.kind.trim() : "other",
      summary: row.summary.trim().slice(0, 280),
      factionIds: factionList,
      placeId,
      cooldownMinutes: typeof row.cooldownMinutes === "number" && row.cooldownMinutes >= 0 ? Math.trunc(row.cooldownMinutes) : DAY_MINUTES,
      weight: typeof row.weight === "number" && Number.isFinite(row.weight) ? row.weight : 5,
      secret: row.secret === true,
      conditions: row.conditions && typeof row.conditions === "object" && !Array.isArray(row.conditions)
        ? row.conditions as EventTemplate["conditions"]
        : {},
    });
  }
  return templates.slice(0, 40);
}
