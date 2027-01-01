"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { FileForm } from "@/components/FileForm";
import { useAppData } from "@/components/AppData";
import { createFile } from "@/world/ops";
import { getType } from "@/world/lookup";
import { optionsByType } from "@/world/options";
import { valuesFromForm } from "@/world/forms";
import { WorldError } from "@/world/validate";

function NewFileForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { world, saveWorld } = useAppData();
  const typeId = searchParams.get("type");
  const selected = typeId ? getType(world, typeId) : world.types[0];

  return (
    <main className="page">
      <p className="builder-banner">World builder</p>
      <h1>New file</h1>
      <p className="note">Choose the kind of file, then fill its fields. Links point at shared files instead of copying their text.</p>
      <div className="actions" style={{ margin: "18px 0 24px" }}>
        {world.types.map((type) => (
          <Link key={type.id} className="button" href={`/builder/files/new?type=${type.id}`}>
            {type.name}
          </Link>
        ))}
      </div>
      {selected ? (
        <FileForm
          key={selected.id}
          type={selected}
          optionsByType={optionsByType(world)}
          world={world}
          submitLabel="Create file"
          onSave={async (formData) => {
            try {
              const type = getType(world, String(formData.get("typeId") ?? ""));
              if (!type) return { error: "Choose a file type." };
              const result = createFile(world, {
                typeId: type.id,
                name: String(formData.get("name") ?? ""),
                values: valuesFromForm(type, formData),
              });
              await saveWorld(result.world);
              router.push(`/builder/files/${result.file.slug}`);
              return {};
            } catch (error) {
              return { error: error instanceof WorldError || error instanceof Error ? error.message : "Something went wrong." };
            }
          }}
        />
      ) : (
        <p className="error">Create a file type first.</p>
      )}
    </main>
  );
}

export default function NewFilePage() {
  return (
    <Suspense fallback={<main className="page"><p className="note">Opening the builder…</p></main>}>
      <NewFileForm />
    </Suspense>
  );
}
