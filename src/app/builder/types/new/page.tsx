"use client";

import { useRouter } from "next/navigation";
import { TypeForm } from "@/components/TypeForm";
import { useAppData } from "@/components/AppData";
import { typeDraftFromForm } from "@/world/forms";
import { createType } from "@/world/ops";
import { WorldError } from "@/world/validate";

export default function NewTypePage() {
  const router = useRouter();
  const { world, saveWorld } = useAppData();
  return (
    <main className="page">
      <p className="builder-banner">World builder</p>
      <h1>New file type</h1>
      <TypeForm
        types={world.types.map((type) => ({ id: type.id, name: type.name }))}
        submitLabel="Create type"
        onSave={async (formData) => {
          try {
            const result = createType(world, typeDraftFromForm(formData));
            await saveWorld(result.world);
            router.push(`/builder/types/${result.type.slug}`);
            return {};
          } catch (error) {
            return { error: error instanceof WorldError || error instanceof Error ? error.message : "Something went wrong." };
          }
        }}
      />
    </main>
  );
}
