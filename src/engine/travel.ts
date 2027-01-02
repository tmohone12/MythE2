import { normalizeName } from "./story-changes";
import type { EngineSnapshot, Entity } from "./types";

export interface NamedPlace {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
}

export interface TravelCost {
  minutes: number;
  days: number;
  tier: "local" | "city" | "journey";
  label: string;
}

function placeOf(snapshot: EngineSnapshot, id: string): Entity | undefined {
  const entity = snapshot.entities.find((item) => item.id === id);
  const type = entity ? snapshot.types.find((item) => item.id === entity.typeId) : undefined;
  return type?.designation === "place" ? entity : undefined;
}

function parentId(place: Entity | undefined): string | null {
  const parent = place?.fields.parent;
  return typeof parent === "string" && parent ? parent : null;
}

function kindOf(place: Entity | undefined): string {
  return typeof place?.fields.kind === "string" ? place.fields.kind.trim().toLowerCase() : "";
}

function travelDaysOf(place: Entity | undefined): number | null {
  const value = place?.fields.travelDays;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function chain(snapshot: EngineSnapshot, placeId: string): Entity[] {
  const list: Entity[] = [];
  const seen = new Set<string>();
  let current = placeOf(snapshot, placeId);
  while (current && !seen.has(current.id) && list.length < 12) {
    seen.add(current.id);
    list.push(current);
    const parent = parentId(current);
    current = parent ? placeOf(snapshot, parent) : undefined;
  }
  return list;
}

function nearestKind(nodes: Entity[], kinds: string[]): Entity | undefined {
  return nodes.find((node) => kinds.includes(kindOf(node)));
}

function isLocalKind(kind: string): boolean {
  return kind === "room" || kind === "building" || kind === "";
}

export function travelCost(snapshot: EngineSnapshot, fromId: string, toId: string): TravelCost {
  if (!fromId || !toId || fromId === toId) {
    return { minutes: 0, days: 0, tier: "local", label: "already there" };
  }
  const from = placeOf(snapshot, fromId);
  const to = placeOf(snapshot, toId);
  const authored = travelDaysOf(to) ?? travelDaysOf(from);
  const fromChain = chain(snapshot, fromId);
  const toChain = chain(snapshot, toId);
  const fromIds = new Set(fromChain.map((item) => item.id));
  const shared = toChain.find((item) => fromIds.has(item.id));
  const fromBuilding = nearestKind(fromChain, ["building", "room"]);
  const toBuilding = nearestKind(toChain, ["building", "room"]);
  const fromCity = nearestKind(fromChain, ["city", "district"]);
  const toCity = nearestKind(toChain, ["city", "district"]);

  if (fromBuilding && toBuilding && fromBuilding.id === toBuilding.id) {
    return { minutes: 10, days: 0, tier: "local", label: "a few minutes" };
  }
  if (shared && (isLocalKind(kindOf(shared)) || kindOf(shared) === "building" || kindOf(shared) === "room")) {
    return { minutes: 15, days: 0, tier: "local", label: "a few minutes" };
  }
  if (fromChain.some((item) => item.id === toId) || toChain.some((item) => item.id === fromId)) {
    const deeper = fromChain.some((item) => item.id === toId) ? from : to;
    if (isLocalKind(kindOf(deeper)) || kindOf(from) === "city" || kindOf(to) === "city") {
      if (kindOf(deeper) === "room" || kindOf(deeper) === "building" || kindOf(from) === "building" || kindOf(to) === "building") {
        return { minutes: 10, days: 0, tier: "local", label: "a few minutes" };
      }
    }
  }
  if (fromCity && toCity && fromCity.id === toCity.id) {
    return { minutes: 90, days: 0, tier: "city", label: "about an hour" };
  }
  if (shared && (kindOf(shared) === "city" || kindOf(shared) === "district")) {
    return { minutes: 90, days: 0, tier: "city", label: "about an hour" };
  }
  const days = authored ?? (shared && (kindOf(shared) === "region" || kindOf(shared) === "realm") ? 1 : 2);
  return { minutes: 0, days, tier: "journey", label: days === 1 ? "1 day" : `${days} days` };
}

function articleless(value: string): string {
  return normalizeName(value).replace(/^(?:the|a|an)\s+/, "");
}

function namedPlaces(snapshot: EngineSnapshot): NamedPlace[] {
  return snapshot.entities
    .filter((entity) => snapshot.types.find((type) => type.id === entity.typeId)?.designation === "place")
    .map((entity) => ({
      id: entity.id,
      name: entity.name,
      slug: entity.slug,
      parentId: typeof entity.fields.parent === "string" && entity.fields.parent ? entity.fields.parent : null,
    }));
}

function chainIds(places: NamedPlace[], placeId: string): string[] {
  const byId = new Map(places.map((place) => [place.id, place]));
  const ids: string[] = [];
  const seen = new Set<string>();
  let current = byId.get(placeId);
  while (current && !seen.has(current.id) && ids.length < 12) {
    seen.add(current.id);
    ids.push(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return ids;
}

function inPlaceTree(places: NamedPlace[], placeId: string, scopeId: string): boolean {
  if (placeId === scopeId) return true;
  const scopeChain = chainIds(places, scopeId);
  const placeChain = chainIds(places, placeId);
  if (placeChain.includes(scopeId) || scopeChain.includes(placeId)) return true;
  const shared = placeChain.find((id) => scopeChain.includes(id));
  if (!shared) return false;
  const scopeRoot = scopeChain.at(-1);
  const placeRoot = placeChain.at(-1);
  if (shared === scopeRoot && shared === placeRoot && scopeChain.length > 1 && placeChain.length > 1) {
    return scopeChain.at(-2) === placeChain.at(-2);
  }
  return true;
}

function queryHits(place: NamedPlace, query: string): boolean {
  const raw = query.trim();
  if (!raw) return false;
  if (place.id === raw || place.slug === raw) return true;
  const needle = articleless(raw);
  const name = articleless(place.name);
  if (!needle || !name) return false;
  if (name === needle) return true;
  if (needle.length < 4) return false;
  return name.endsWith(` ${needle}`) || name.startsWith(`${needle} `) || name.includes(` ${needle} `);
}

function scopedMatches(places: NamedPlace[], matches: NamedPlace[], scopeId?: string | null): NamedPlace[] {
  if (!scopeId || matches.length <= 1) return matches;
  const nearby = matches.filter((place) => inPlaceTree(places, place.id, scopeId));
  return nearby.length ? nearby : matches;
}

/** Places whose names match a query. Current place tree is preferred when the name is otherwise shared. */
export function matchPlaceRefs(places: NamedPlace[], query: string, scopeId?: string | null): NamedPlace[] {
  const exact = places.filter((place) => place.id === query.trim() || place.slug === query.trim() || articleless(place.name) === articleless(query));
  const hits = exact.length ? exact : places.filter((place) => queryHits(place, query));
  return scopedMatches(places, hits, scopeId);
}

export function resolvePlaceMatches(
  snapshot: EngineSnapshot,
  query: string,
  scopeId?: string | null,
): Entity[] {
  const places = namedPlaces(snapshot);
  const hits = matchPlaceRefs(places, query, scopeId);
  return hits
    .map((hit) => snapshot.entities.find((entity) => entity.id === hit.id))
    .filter((entity): entity is Entity => !!entity);
}

export function resolvePlaceName(
  snapshot: EngineSnapshot,
  query: string,
  scopeId?: string | null,
): Entity | null {
  const hits = resolvePlaceMatches(snapshot, query, scopeId);
  return hits.length === 1 ? hits[0] : null;
}

/** Explicit engine shortcut: start of input, optional "I", present tense, no extra clause required to match. */
export function parseGoToCommand(text: string): string | null {
  const trimmed = text.trim();
  // A question is not a travel order. "go to the terrace?" must stay with the narrator.
  if (trimmed.endsWith("?")) return null;
  const raw = trimmed.replace(/[.!]+$/g, "").trim();
  const match = raw.match(/^(?:i\s+)?(?:go|travel)\s+to\s+(.+)$/i);
  const destination = match?.[1]?.trim() ?? "";
  return destination || null;
}

function placesMentioned(places: NamedPlace[], text: string, scopeId?: string | null): NamedPlace[] {
  const hay = ` ${normalizeName(text)} `;
  const full = places.filter((place) => {
    const name = articleless(place.name);
    return name.length >= 4 && hay.includes(` ${name} `);
  });
  const longest = full.filter((place) => !full.some((other) => other.id !== place.id && articleless(other.name).includes(articleless(place.name)) && articleless(other.name) !== articleless(place.name)));
  if (longest.length) return scopedMatches(places, longest, scopeId);
  const partial = places.filter((place) => {
    const words = articleless(place.name).split(" ").filter(Boolean);
    const last = words.at(-1) ?? "";
    return last.length >= 4 && hay.includes(` ${last} `);
  });
  return scopedMatches(places, partial, scopeId);
}

export function candidateTravelPlaces(
  snapshot: EngineSnapshot,
  fromId: string | null | undefined,
  text: string,
): Entity[] {
  const places = namedPlaces(snapshot);
  const command = parseGoToCommand(text);
  const hits = command ? matchPlaceRefs(places, command, fromId) : placesMentioned(places, text, fromId);
  return hits
    .filter((hit) => hit.id !== fromId)
    .map((hit) => snapshot.entities.find((entity) => entity.id === hit.id))
    .filter((entity): entity is Entity => !!entity);
}

export function candidateTravelDestination(
  snapshot: EngineSnapshot,
  fromId: string | null | undefined,
  text: string,
): Entity | null {
  const hits = candidateTravelPlaces(snapshot, fromId, text);
  return hits.length === 1 ? hits[0] : null;
}

export function travelHint(
  snapshot: EngineSnapshot,
  fromId: string | null | undefined,
  text: string,
): string {
  const hits = candidateTravelPlaces(snapshot, fromId, text);
  if (hits.length === 1) {
    return `If the player is traveling now, the destination is probably ${hits[0].name}; call move_character.`;
  }
  if (hits.length > 1) {
    return `If the player is traveling now, the destination is ambiguous: ${hits.map((hit) => hit.name).join(", ")}. Ask or pick one, then call move_character.`;
  }
  return "";
}

export function formatClock(day: number, minutes: number): string {
  const hour = Math.floor(((minutes % 1440) + 1440) % 1440 / 60);
  const part = hour < 5 ? "night" : hour < 11 ? "morning" : hour < 14 ? "midday" : hour < 18 ? "afternoon" : hour < 21 ? "evening" : "night";
  return `Day ${day}, ${part}`;
}

export function parseTimeLabel(label: string): number {
  const text = label.toLowerCase();
  if (/\bmidnight\b/.test(text)) return 0;
  if (/\bdawn\b|\bmorning\b/.test(text)) return 8 * 60;
  if (/\bnoon\b|\bmidday\b/.test(text)) return 12 * 60;
  if (/\bafternoon\b/.test(text)) return 15 * 60;
  if (/\bevening\b|\bdusk\b/.test(text)) return 18 * 60;
  if (/\bnight\b/.test(text)) return 21 * 60;
  return 8 * 60;
}
