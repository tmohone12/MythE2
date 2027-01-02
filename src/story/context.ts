import { matchPlaceRefs, parseGoToCommand } from "@/engine/travel";
import { characterPage, charactersIn } from "@/world/resolve";
import { explanationOf, getFile, textValue } from "@/world/lookup";
import { nearbyPlaceNames, placePathLabel, worldPlaceLookup } from "@/world/places";
import type { World, WorldFile } from "@/world/types";

export interface NarratorPerson {
  name: string;
  bio: string;
  appearance: string;
}

export interface NarratorDefinition {
  kind: string;
  name: string;
  explanation: string;
}

export interface NarratorPlace {
  name: string;
  explanation: string;
  path: string;
  nearby: string[];
}

export interface NarratorContext {
  worldName: string;
  worldSummary: string;
  character: NarratorPerson & { name: string };
  definitions: NarratorDefinition[];
  place: NarratorPlace | null;
  nearby: NarratorPerson[];
}

function homeId(file: WorldFile): string | null {
  const home = file.values.home;
  return typeof home === "string" && home ? home : null;
}

function placeOf(world: World, placeId: string | null): NarratorPlace | null {
  if (!placeId) return null;
  const place = getFile(world, placeId);
  if (!place) return null;
  return {
    name: place.name,
    explanation: explanationOf(place),
    path: placePathLabel(worldPlaceLookup(world), place.id) || place.name,
    nearby: nearbyPlaceNames(world, place.id),
  };
}

export function currentPlaceId(world: World, character: WorldFile, storedPlaceId?: string | null): string | null {
  if (storedPlaceId && getFile(world, storedPlaceId)) return storedPlaceId;
  return homeId(character);
}

export function buildNarratorContext(
  world: World,
  character: WorldFile,
  placeId?: string | null,
): NarratorContext {
  const page = characterPage(world, character);
  const resolvedPlaceId = currentPlaceId(world, character, placeId);
  const nearby = charactersIn(world)
    .filter((other) => other.id !== character.id && homeId(other) === resolvedPlaceId)
    .map((other) => ({
      name: other.name,
      bio: textValue(other, "bio"),
      appearance: textValue(other, "appearance"),
    }));

  const definitions: NarratorDefinition[] = [];
  for (const group of page.definitions) {
    for (const file of group.files) {
      definitions.push({
        kind: group.fieldLabel,
        name: file.name,
        explanation: file.explanation,
      });
    }
  }

  return {
    worldName: world.name,
    worldSummary: world.summary,
    character: {
      name: page.name,
      bio: page.bio,
      appearance: page.appearance,
    },
    definitions,
    place: placeOf(world, resolvedPlaceId),
    nearby,
  };
}

export function formatNarratorContext(context: NarratorContext): string {
  const lines = [
    `World: ${context.worldName}`,
    context.worldSummary,
    "",
    `Player character: ${context.character.name}`,
    `Bio: ${context.character.bio}`,
    `Appearance: ${context.character.appearance}`,
  ];
  for (const definition of context.definitions) {
    lines.push(`${definition.kind}: ${definition.name}`);
    if (definition.explanation) lines.push(definition.explanation);
  }
  if (context.place) {
    lines.push("", `Current place: ${context.place.path || context.place.name}`, context.place.explanation);
    if (context.place.nearby.length) lines.push(`Nearby places: ${context.place.nearby.join(", ")}`);
  }
  if (context.nearby.length > 0) {
    lines.push("", "Nearby characters:");
    for (const person of context.nearby) {
      lines.push(`- ${person.name}: ${person.bio}`);
      if (person.appearance) lines.push(`  Appearance: ${person.appearance}`);
    }
  } else {
    lines.push("", "Nearby characters: none listed at this place.");
  }
  return lines.join("\n");
}

export function resolveTravelDestination(world: World, text: string, scopeId?: string | null): WorldFile | null {
  const destination = parseGoToCommand(text);
  if (!destination) return null;
  const placeTypeIds = new Set(
    world.types.filter((type) => type.designation === "place").map((type) => type.id),
  );
  const places = world.files
    .filter((file) => placeTypeIds.has(file.typeId))
    .map((file) => ({
      id: file.id,
      name: file.name,
      slug: file.slug,
      parentId: typeof file.values.parent === "string" && file.values.parent ? file.values.parent : null,
    }));
  const matches = matchPlaceRefs(places, destination, scopeId);
  if (matches.length !== 1) return null;
  return world.files.find((file) => file.id === matches[0].id) ?? null;
}
