import { parseFaction } from "@/world/factions";
import { projectWorld } from "./migrate";
import type { EngineSnapshot, ProposedChange, WorldEventRecord } from "./types";
import { recordRoll, type DiceRecord } from "./dice";

export interface RumorSeed {
  holderId: string;
  statement: string;
  believedTrue: boolean;
  subjectId: string | null;
}

function characters(snapshot: EngineSnapshot) {
  return snapshot.entities.filter((entity) => snapshot.types.find((type) => type.id === entity.typeId)?.designation === "character");
}

function factionMembers(snapshot: EngineSnapshot, factionIds: string[]): Set<string> {
  const world = projectWorld(snapshot);
  const members = new Set<string>();
  for (const factionId of factionIds) {
    const file = world.files.find((item) => item.id === factionId);
    if (!file) continue;
    for (const memberId of parseFaction(file).members) members.add(memberId);
  }
  return members;
}

function related(campaign: EngineSnapshot["campaigns"][number], left: string, right: string): boolean {
  const links = campaign.relationships[left] ?? {};
  return Object.values(links).some((value) => (Array.isArray(value) ? value.includes(right) : value === right));
}

export function witnessesFor(snapshot: EngineSnapshot, campaignId: string, event: WorldEventRecord): string[] {
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return [];
  const members = factionMembers(snapshot, event.factionIds);
  const holders = new Set<string>();
  for (const character of characters(snapshot)) {
    const location = campaign.locations[character.id];
    if (event.secret) {
      if (members.has(character.id)) holders.add(character.id);
      continue;
    }
    if (members.has(character.id) || (event.placeId && location === event.placeId)) {
      holders.add(character.id);
    }
  }
  return [...holders].sort();
}

export function rumorStatement(event: WorldEventRecord, distorted: boolean): string {
  if (!distorted) return event.flavor.trim() || event.summary.trim();
  return `Rumor: ${event.summary.trim()} The details are already changing in the telling.`;
}

export function seedEventRumors(
  snapshot: EngineSnapshot,
  campaignId: string,
  event: WorldEventRecord,
): ProposedChange[] {
  return witnessesFor(snapshot, campaignId, event).map((holderId) => ({
    kind: "set_knowledge" as const,
    holderId,
    subjectId: event.placeId,
    statement: rumorStatement(event, false),
    believedTrue: true,
    visibility: "holder" as const,
  }));
}

function knowsEvent(snapshot: EngineSnapshot, campaignId: string, holderId: string, event: WorldEventRecord): boolean {
  const truth = rumorStatement(event, false);
  return snapshot.knowledge.some(
    (record) =>
      record.campaignId === campaignId &&
      record.holderId === holderId &&
      (record.statement === truth || record.statement === event.summary || record.statement.includes(event.summary)),
  );
}

export function spreadRumors(
  snapshot: EngineSnapshot,
  campaignId: string,
  day: number,
  seed: string,
): { changes: ProposedChange[]; dice: DiceRecord[] } {
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return { changes: [], dice: [] };
  const changes: ProposedChange[] = [];
  const dice: DiceRecord[] = [];
  const people = characters(snapshot);

  for (const event of campaign.worldEvents) {
    const truth = rumorStatement(event, false);
    const knowers = people.filter((person) => knowsEvent(snapshot, campaignId, person.id, event)).map((person) => person.id);
    if (knowers.length === 0) continue;
    const members = factionMembers(snapshot, event.factionIds);

    for (const person of people) {
      if (knowers.includes(person.id)) continue;
      if (changes.some((change) => change.kind === "set_knowledge" && change.holderId === person.id && change.statement.includes(event.summary))) {
        continue;
      }
      const location = campaign.locations[person.id];
      const sharesPlace = knowers.some((holderId) => campaign.locations[holderId] && campaign.locations[holderId] === location);
      const sharesFaction = [...members].some((memberId) => memberId === person.id || related(campaign, person.id, memberId) || knowers.includes(memberId) && members.has(person.id));
      const sharesBond = knowers.some((holderId) => related(campaign, person.id, holderId) || related(campaign, holderId, person.id));
      if (event.secret && !members.has(person.id)) continue;
      if (!sharesPlace && !sharesFaction && !sharesBond) continue;

      const hear = recordRoll(seed, `hear:${event.id}:${person.id}`, 6, day, event.id, person.id);
      dice.push(hear);
      if (hear.result <= 2) continue;
      const distort = recordRoll(seed, `distort:${event.id}:${person.id}`, 4, day, event.id, person.id);
      dice.push(distort);
      const distorted = distort.result === 1;
      changes.push({
        kind: "set_knowledge",
        holderId: person.id,
        subjectId: event.placeId,
        statement: distorted ? rumorStatement(event, true) : truth,
        believedTrue: !distorted,
        visibility: "holder",
      });
    }
  }
  return { changes, dice };
}

export function knownDevelopments(
  snapshot: EngineSnapshot,
  campaignId: string,
  viewpointIds: string[],
): WorldEventRecord[] {
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return [];
  return campaign.worldEvents.filter((event) =>
    viewpointIds.some((holderId) => knowsEvent(snapshot, campaignId, holderId, event)),
  );
}
