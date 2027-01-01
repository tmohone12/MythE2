"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createFile, createType, deleteFile, deleteType, updateFile, updateType } from "@/world/ops";
import { getFile, getType } from "@/world/lookup";
import { WorldError } from "@/world/validate";
import { typeDraftFromForm, valuesFromForm } from "./forms";
import { saveNarratorSettings } from "./narrator-settings";
import { loadWorld, mutateWorld, restoreSampleWorld } from "./store";

export interface ActionState {
  error?: string;
  saved?: boolean;
}

function fail(error: unknown): ActionState {
  if (error instanceof WorldError) return { error: error.message };
  if (error instanceof Error) return { error: error.message };
  return { error: "Something went wrong." };
}

function refreshWorld() {
  revalidatePath("/", "layout");
}

export async function createFileAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const typeId = String(formData.get("typeId") ?? "");
    const name = String(formData.get("name") ?? "");
    const world = await loadWorld();
    const type = getType(world, typeId);
    if (!type) return { error: "Choose a file type." };
    let createdSlug = "";
    await mutateWorld((current) => {
      const result = createFile(current, {
        typeId,
        name,
        values: valuesFromForm(type, formData),
      });
      createdSlug = result.file.slug;
      return result.world;
    });
    refreshWorld();
    redirect(`/builder/files/${createdSlug}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    return fail(error);
  }
}

export async function updateFileAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const fileId = String(formData.get("fileId") ?? "");
    const name = String(formData.get("name") ?? "");
    const world = await loadWorld();
    const file = getFile(world, fileId);
    if (!file) return { error: "That file does not exist." };
    const type = getType(world, file.typeId);
    if (!type) return { error: "That file type does not exist." };
    await mutateWorld((current) => {
      return updateFile(current, fileId, {
        name,
        values: valuesFromForm(type, formData),
      }).world;
    });
    refreshWorld();
    return { saved: true };
  } catch (error) {
    return fail(error);
  }
}

export async function deleteFileAction(formData: FormData): Promise<void> {
  const fileId = String(formData.get("fileId") ?? "");
  await mutateWorld((world) => deleteFile(world, fileId));
  refreshWorld();
  redirect("/builder");
}

export async function createTypeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const draft = typeDraftFromForm(formData);
    let slug = "";
    await mutateWorld((world) => {
      const result = createType(world, draft);
      slug = result.type.slug;
      return result.world;
    });
    refreshWorld();
    redirect(`/builder/types/${slug}`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    return fail(error);
  }
}

export async function updateTypeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const typeId = String(formData.get("typeId") ?? "");
    const draft = typeDraftFromForm(formData);
    await mutateWorld((world) => updateType(world, typeId, draft).world);
    refreshWorld();
    return {};
  } catch (error) {
    return fail(error);
  }
}

export async function deleteTypeAction(formData: FormData): Promise<void> {
  const typeId = String(formData.get("typeId") ?? "");
  await mutateWorld((world) => deleteType(world, typeId));
  refreshWorld();
  redirect("/builder/types");
}

export async function restoreSampleAction(): Promise<void> {
  await restoreSampleWorld();
  refreshWorld();
  redirect("/builder");
}

export async function saveNarratorAction(formData: FormData): Promise<void> {
  await saveNarratorSettings({
    provider: String(formData.get("provider") ?? "auto"),
    openaiKey: String(formData.get("openaiKey") ?? ""),
    xaiKey: String(formData.get("xaiKey") ?? ""),
    anthropicKey: String(formData.get("anthropicKey") ?? ""),
    googleKey: String(formData.get("googleKey") ?? ""),
    clearOpenai: formData.get("clearOpenai") === "on",
    clearXai: formData.get("clearXai") === "on",
    clearAnthropic: formData.get("clearAnthropic") === "on",
    clearGoogle: formData.get("clearGoogle") === "on",
  });
  refreshWorld();
  redirect("/builder/narrator");
}

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string" &&
    String((error as { digest: string }).digest).startsWith("NEXT_REDIRECT")
  );
}
