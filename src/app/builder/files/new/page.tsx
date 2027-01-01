import Link from "next/link";
import { FileForm } from "@/components/FileForm";
import { createFileAction } from "@/server/actions";
import { optionsByType } from "@/server/options";
import { loadWorld } from "@/server/store";
import { getType } from "@/world/lookup";

export default async function NewFilePage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const { type: typeId } = await searchParams;
  const world = await loadWorld();
  const selected = typeId ? getType(world, typeId) : world.types[0];

  return (
    <main className="page">
      <p className="builder-banner">World builder</p>
      <h1>New file</h1>
      <p className="note">Choose the kind of file, then fill its fields. Links point at shared files instead of copying their text.</p>
      <div className="actions" style={{ margin: "18px 0 24px" }}>
        {world.types.map((type) => (
          <Link
            key={type.id}
            className="button"
            href={`/builder/files/new?type=${type.id}`}
          >
            {type.name}
          </Link>
        ))}
      </div>
      {selected ? (
        <FileForm
          key={selected.id}
          type={selected}
          optionsByType={optionsByType(world)}
          action={createFileAction}
          submitLabel="Create file"
        />
      ) : (
        <p className="error">Create a file type first.</p>
      )}
    </main>
  );
}
