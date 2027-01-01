import { defaultManifest, readManifest } from "@/authoring/manifest";
import { normalizeArtDirection, type ArtDirection } from "@/image/art-direction";
import { composePortraitPrompt, composeScenePrompt, type SceneHint } from "@/image/prompt";
import { generateImage, ImageError, imageStatus } from "@/image/providers";
import { publicImage, readStoredImage, writeStoredImage, type ImageKind } from "@/image/store";
import { getFile, getType } from "@/world/lookup";
import { loadWorld, vault } from "./vault";
import { loadCampaign, fileId } from "@/storage/story-files";
import { restoreScene } from "@/story/journal";

export interface ImageRequest {
  kind: ImageKind;
  entityId: string;
  storyId?: string;
  framing?: string;
  pose?: string;
  setting?: string;
}

function hintOf(input: ImageRequest): SceneHint {
  return {
    framing: input.framing?.trim() || undefined,
    pose: input.pose?.trim() || undefined,
    setting: input.setting?.trim() || undefined,
  };
}

async function artForVault(): Promise<ArtDirection> {
  return vault(async (tx) => {
    const world = await loadWorld(tx);
    const manifest = (await readManifest(tx)) ?? defaultManifest(world);
    return normalizeArtDirection(manifest.artDirection);
  });
}

export async function previewImage(input: ImageRequest) {
  const art = await artForVault();
  return vault(async (tx) => {
    const world = await loadWorld(tx);
    if (input.kind === "portrait") {
      const character = getFile(world, input.entityId);
      if (!character || getType(world, character.typeId)?.designation !== "character") {
        throw new Error("Choose a character from this world.");
      }
      const composed = composePortraitPrompt(world, character, art, hintOf(input));
      const existing = await readStoredImage(tx, character.id, "portrait");
      return { composed, image: existing ? publicImage(existing) : null, status: imageStatus() };
    }
    const storyId = input.storyId || input.entityId;
    const campaign = await loadCampaign(tx, fileId(storyId));
    if (!campaign) throw new Error("That story is gone.");
    const restored = restoreScene(world, storyId, campaign.scene.story.character_id, campaign.scene.story.place_id, campaign.scene.story.journal ?? [], campaign.initial, campaign.overlay);
    const placeId = restored.snapshot.scenes[0]?.locationId ?? campaign.scene.story.place_id;
    const placeEntity = placeId ? restored.snapshot.entities.find((item) => item.id === placeId) : undefined;
    const place = placeId ? getFile(world, placeId) : undefined;
    const present = new Set(restored.snapshot.scenes[0]?.participantIds ?? []);
    const people = restored.snapshot.entities
      .filter((entity) => present.has(entity.id))
      .map((entity) => getFile(world, entity.id) ?? {
        id: entity.id,
        slug: entity.slug,
        typeId: entity.typeId,
        name: entity.name,
        values: entity.fields,
      });
    const composed = composeScenePrompt(world, art, {
      title: place?.name || placeEntity?.name || world.name,
      setting: typeof place?.values.explanation === "string"
        ? place.values.explanation
        : typeof placeEntity?.fields.explanation === "string"
          ? placeEntity.fields.explanation
          : world.summary,
      people,
      hint: hintOf(input),
    });
    const existing = await readStoredImage(tx, storyId, "scene");
    return { composed, image: existing ? publicImage(existing) : null, status: imageStatus() };
  });
}

export async function generateAndStore(input: ImageRequest) {
  const preview = await previewImage(input);
  const title =
    input.kind === "portrait"
      ? preview.composed.layers.find((layer) => layer.id === "bio")?.text.split(".")[0] || "Portrait"
      : preview.composed.layers.find((layer) => layer.id === "bio")?.text.split(".")[0] || "Scene";
  let painted;
  try {
    painted = await generateImage(preview.composed.prompt, { kind: input.kind, title });
  } catch (error) {
    const message = error instanceof ImageError ? error.message : "The image could not be painted. Try again in a moment.";
    throw new ImageError(message);
  }
  const entityId = input.kind === "scene" ? input.storyId || input.entityId : input.entityId;
  const stored = {
    entityId,
    kind: input.kind,
    mime: painted.mime,
    bytesBase64: painted.bytes.toString("base64"),
    prompt: preview.composed.prompt,
    negative: preview.composed.negative,
    layers: preview.composed.layers,
    provider: painted.provider,
    model: painted.model,
    createdAt: new Date().toISOString(),
  };
  await vault(async (tx) => {
    writeStoredImage(tx, stored);
  });
  return { composed: preview.composed, image: publicImage(stored), status: imageStatus() };
}

export async function readImageBytes(entityId: string, kind: ImageKind) {
  return vault(async (tx) => {
    const stored = await readStoredImage(tx, entityId, kind);
    if (!stored) return null;
    return { mime: stored.mime, bytes: Buffer.from(stored.bytesBase64, "base64") };
  });
}

export async function saveArtDirection(next: ArtDirection) {
  const art = normalizeArtDirection(next);
  return vault(async (tx) => {
    const world = await loadWorld(tx);
    const manifest = (await readManifest(tx)) ?? defaultManifest(world);
    const { writeManifest } = await import("@/authoring/manifest");
    writeManifest(tx, { ...manifest, artDirection: art });
    return art;
  });
}

export async function loadArtDirection() {
  return artForVault();
}
