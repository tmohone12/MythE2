import { namesAreClose, normalizeName } from "./story-changes";
import type { EngineSnapshot, Entity } from "./types";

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

export function resolvePlaceName(
  snapshot: EngineSnapshot,
  query: string,
  scopeId?: string | null,
): Entity | null {
  const needle = normalizeName(query);
  if (!needle) return null;
  const places = snapshot.entities.filter((entity) => snapshot.types.find((type) => type.id === entity.typeId)?.designation === "place");
  const exact = places.filter((place) => place.id === query.trim() || normalizeName(place.name) === needle || place.slug === query.trim());
  if (exact.length === 1) return exact[0];
  const close = places.filter((place) => namesAreClose(place.name, query) || normalizeName(place.name).includes(needle) || needle.includes(normalizeName(place.name)));
  if (close.length === 1) return close[0];
  if (!scopeId || close.length === 0) return close.length === 1 ? close[0] : null;
  const scope = new Set(chain(snapshot, scopeId).map((item) => item.id));
  for (const place of places) {
    if (parentId(place) === scopeId || place.id === scopeId) scope.add(place.id);
  }
  const nearby = close.filter((place) => scope.has(place.id) || chain(snapshot, place.id).some((item) => scope.has(item.id)));
  return nearby.length === 1 ? nearby[0] : null;
}

export function parseTravelCommand(text: string): string | null {
  const match = text.trim().match(/\b(?:i\s+)?(?:walk|head|go|travel|move|run|ride)\s+(?:over\s+)?(?:to|into|toward|towards)\s+(.+?)(?:[.!?]|$)/i);
  const destination = match?.[1]?.trim().replace(/^(?:the|a|an)\s+/i, (article) => article) ?? "";
  return destination || null;
}

/** Resolve a clear travel phrase in the player's input. Ambiguous or unknown names stay unresolved. */
export function expectedTravelDestination(
  snapshot: EngineSnapshot,
  fromId: string | null | undefined,
  text: string,
): Entity | null {
  const phrase = parseTravelCommand(text);
  if (!phrase) return null;
  const destination = resolvePlaceName(snapshot, phrase, fromId);
  if (!destination || destination.id === fromId) return null;
  return destination;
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
