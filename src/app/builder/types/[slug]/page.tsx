"use client";

import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { MissingWorld } from "@/components/MissingWorld";
import { TypeForm } from "@/components/TypeForm";
import { useAppData } from "@/components/AppData";
import { typeDraftFromForm } from "@/world/forms";
import { getTypeBySlug } from "@/world/lookup";
import { deleteType, updateType } from "@/world/ops";
import { WorldError } from "@/world/validate";

export default function EditTypePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();
  const { world, saveWorld } = useAppData();
  const [deleteError, setDeleteError] = useState("");
  const type = getTypeBySlug(world, slug);
  if (!type) return <MissingWorld builder />;

  return (
    <main className="page">
      <p className="builder-banner">World builder</p>
      <h1>{type.name}</h1>
      {type.builtIn ? (
        <>
          <p className="lede">This is a built-in type. Its fields stay fixed so character pages keep working.</p>
          <ul className="list">
            {type.fields.map((field) => (
              <li key={field.key}>
                <strong>{field.label}</strong>
                <span>
                  {field.kind}
                  {field.targetTypeId
                    ? ` → ${world.types.find((item) => item.id === field.targetTypeId)?.name ?? "file"}`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <TypeForm
            type={type}
            types={world.types.map((item) => ({ id: item.id, name: item.name }))}
            submitLabel="Save type"
            onSave={async (formData) => {
              try {
                const result = updateType(world, type.id, typeDraftFromForm(formData));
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
                    await saveWorld(deleteType(world, type.id));
                    router.push("/builder/types");
                  } catch (error) {
                    setDeleteError(error instanceof Error ? error.message : "That type could not be deleted.");
                  }
                })();
              }}
            >
              Delete type
            </button>
          </div>
          {deleteError ? <p className="error">{deleteError}</p> : null}
        </>
      )}
    </main>
  );
}
