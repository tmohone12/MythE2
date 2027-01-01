"use client";

import Link from "next/link";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { FileForm } from "@/components/FileForm";
import { MissingWorld } from "@/components/MissingWorld";
import { useAppData } from "@/components/AppData";
import { deleteFile, updateFile } from "@/world/ops";
import { getFile, getFileBySlug, getType, playerHref } from "@/world/lookup";
import { optionsByType } from "@/world/options";
import { valuesFromForm } from "@/world/forms";
import { WorldError } from "@/world/validate";

export default function EditFilePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();
  const { world, saveWorld } = useAppData();
  const [deleteError, setDeleteError] = useState("");
  const file = getFileBySlug(world, slug);
  const type = file ? getType(world, file.typeId) : undefined;
  if (!file || !type) return <MissingWorld builder />;

  return (
    <main className="page">
      <p className="builder-banner">World builder</p>
      <h1>{file.name}</h1>
      <p className="meta">
        {type.name} · <Link href={playerHref(world, file)}>View as a player</Link>
      </p>
      <FileForm
        type={type}
        file={file}
        optionsByType={optionsByType(world, file.id)}
        world={world}
        submitLabel="Save changes"
        onSave={async (formData) => {
          try {
            const fileId = String(formData.get("fileId") ?? "");
            const current = getFile(world, fileId);
            if (!current) return { error: "That file does not exist." };
            const currentType = getType(world, current.typeId);
            if (!currentType) return { error: "That file type does not exist." };
            const result = updateFile(world, fileId, {
              name: String(formData.get("name") ?? ""),
              values: valuesFromForm(currentType, formData),
            });
            await saveWorld(result.world);
            return { saved: true };
          } catch (error) {
            return { error: error instanceof WorldError || error instanceof Error ? error.message : "Something went wrong." };
          }
        }}
      />
      <div className="actions" style={{ marginTop: 28 }}>
        <button
          className="button danger"
          type="button"
          onClick={() => {
            void (async () => {
              try {
                await saveWorld(deleteFile(world, file.id));
                router.push("/builder");
              } catch (error) {
                setDeleteError(error instanceof Error ? error.message : "That file could not be deleted.");
              }
            })();
          }}
        >
          Delete file
        </button>
      </div>
      {deleteError ? <p className="error">{deleteError}</p> : null}
    </main>
  );
}
