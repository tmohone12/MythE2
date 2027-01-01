import type { VaultTx } from "@/storage/transaction";
import type { ComposedPrompt } from "./prompt";

export type ImageKind = "portrait" | "scene";

export interface StoredImage {
  entityId: string;
  kind: ImageKind;
  mime: string;
  bytesBase64: string;
  prompt: string;
  negative: string;
  layers: ComposedPrompt["layers"];
  provider: string;
  model: string;
  createdAt: string;
}

const SAFE = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

export function imagePath(entityId: string, kind: ImageKind): string {
  if (!SAFE.test(entityId) || entityId.length > 128) throw new Error("That image id is not safe.");
  return `media/${entityId}/${kind}.json`;
}

export async function readStoredImage(tx: VaultTx, entityId: string, kind: ImageKind): Promise<StoredImage | null> {
  const raw = await tx.read(imagePath(entityId, kind));
  if (raw === null) return null;
  const parsed = JSON.parse(raw) as StoredImage;
  if (!parsed?.bytesBase64 || !parsed.mime) return null;
  return parsed;
}

export function writeStoredImage(tx: VaultTx, image: StoredImage): void {
  tx.write(imagePath(image.entityId, image.kind), `${JSON.stringify(image, null, 2)}\n`);
}

export function publicImage(image: StoredImage) {
  return {
    entityId: image.entityId,
    kind: image.kind,
    mime: image.mime,
    prompt: image.prompt,
    negative: image.negative,
    layers: image.layers,
    provider: image.provider,
    model: image.model,
    createdAt: image.createdAt,
    href: `/api/media?id=${encodeURIComponent(image.entityId)}&kind=${image.kind}&v=${encodeURIComponent(image.createdAt)}`,
  };
}
