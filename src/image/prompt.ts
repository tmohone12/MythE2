import { getFile, getType, textValue } from "@/world/lookup";
import { appearanceLines, appearanceOf } from "@/world/appearance";
import { visualBloodlineMarkers } from "@/world/bloodline";
import type { World, WorldFile } from "@/world/types";
import { artDirectionText, type ArtDirection } from "./art-direction";

export type PromptLayerId = "art" | "bio" | "race" | "bloodline" | "appearance" | "scene" | "avoid";

export interface PromptLayer {
  id: PromptLayerId;
  label: string;
  text: string;
}

export interface SceneHint {
  framing?: string;
  pose?: string;
  setting?: string;
}

export interface ComposedPrompt {
  layers: PromptLayer[];
  prompt: string;
  negative: string;
}

const BIO_LIMIT = 420;
const RACE_LIMIT = 360;

function clip(text: string, limit: number): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (trimmed.length <= limit) return trimmed;
  return `${trimmed.slice(0, limit - 1).trim()}…`;
}

function raceRecord(world: World, character: WorldFile): WorldFile | null {
  const raceId = character.values.race;
  if (typeof raceId !== "string" || !raceId) return null;
  const race = getFile(world, raceId);
  if (!race) return null;
  const type = getType(world, race.typeId);
  if (type?.id !== "type-race" && type?.designation !== "definition") return race;
  return race;
}

function bioLayer(character: WorldFile): string {
  const bio = clip(textValue(character, "bio"), BIO_LIMIT);
  return bio ? `${character.name}. ${bio}` : character.name;
}

function raceLayer(world: World, character: WorldFile): string {
  const race = raceRecord(world, character);
  if (!race) return "";
  const explanation = clip(textValue(race, "explanation"), RACE_LIMIT);
  return explanation ? `${race.name}. ${explanation}` : race.name;
}

function bloodlineLayer(world: World, character: WorldFile): string {
  return visualBloodlineMarkers(world, character);
}

function appearanceLayer(character: WorldFile): string {
  return appearanceLines(appearanceOf(character)).join(" ");
}

function sceneLayer(hint?: SceneHint): string {
  if (!hint) return "";
  const parts = [hint.framing, hint.pose, hint.setting].map((item) => item?.trim() ?? "").filter(Boolean);
  return parts.join(". ");
}

export function composePortraitPrompt(
  world: World,
  character: WorldFile,
  art: ArtDirection,
  hint?: SceneHint,
): ComposedPrompt {
  const layers: PromptLayer[] = ([
    { id: "art", label: "Art direction", text: artDirectionText(art) },
    { id: "bio", label: "Character", text: bioLayer(character) },
    { id: "race", label: "Ancestry", text: raceLayer(world, character) },
    { id: "bloodline", label: "Physical markers", text: bloodlineLayer(world, character) },
    { id: "appearance", label: "Appearance", text: appearanceLayer(character) },
    { id: "scene", label: "Scene", text: sceneLayer(hint) || "Portrait, shoulders and face, looking slightly aside." },
    { id: "avoid", label: "Avoid", text: art.avoid },
  ] satisfies PromptLayer[]).filter((layer) => layer.text.trim());

  const positive = layers.filter((layer) => layer.id !== "avoid").map((layer) => `${layer.label}: ${layer.text}`);
  const negative = layers.find((layer) => layer.id === "avoid")?.text ?? art.avoid;
  return {
    layers,
    prompt: `${positive.join("\n")}\nAvoid: ${negative}`,
    negative,
  };
}

export function composeScenePrompt(
  world: World,
  art: ArtDirection,
  input: { title: string; setting: string; people: WorldFile[]; hint?: SceneHint },
): ComposedPrompt {
  const people = input.people
    .map((person) => {
      const race = raceLayer(world, person);
      const markers = bloodlineLayer(world, person);
      const look = appearanceLayer(person);
      return [person.name, race, markers, look].filter(Boolean).join(" — ");
    })
    .join("\n");
  const layers: PromptLayer[] = ([
    { id: "art", label: "Art direction", text: artDirectionText(art) },
    { id: "bio", label: "Scene", text: clip(`${input.title}. ${input.setting}`, 500) },
    { id: "race", label: "People", text: people },
    { id: "appearance", label: "Framing", text: sceneLayer(input.hint) || "Wide story illustration of the current place." },
    { id: "avoid", label: "Avoid", text: art.avoid },
  ] satisfies PromptLayer[]).filter((layer) => layer.text.trim());
  const positive = layers.filter((layer) => layer.id !== "avoid").map((layer) => `${layer.label}: ${layer.text}`);
  const negative = layers.find((layer) => layer.id === "avoid")?.text ?? art.avoid;
  return {
    layers,
    prompt: `${positive.join("\n")}\nAvoid: ${negative}`,
    negative,
  };
}
