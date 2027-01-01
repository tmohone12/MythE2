import { TypeForm } from "@/components/TypeForm";
import { createTypeAction } from "@/server/actions";
import { loadWorld } from "@/server/store";

export default async function NewTypePage() {
  const world = await loadWorld();
  return (
    <main className="page">
      <p className="builder-banner">World builder</p>
      <h1>New file type</h1>
      <TypeForm
        types={world.types.map((type) => ({ id: type.id, name: type.name }))}
        action={createTypeAction}
        submitLabel="Create type"
      />
    </main>
  );
}
