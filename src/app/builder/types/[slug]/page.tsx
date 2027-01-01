import { notFound } from "next/navigation";
import { TypeForm } from "@/components/TypeForm";
import { deleteTypeAction, updateTypeAction } from "@/server/actions";
import { loadWorld } from "@/server/store";
import { getTypeBySlug } from "@/world/lookup";

export default async function EditTypePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const world = await loadWorld();
  const type = getTypeBySlug(world, slug);
  if (!type) notFound();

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
            action={updateTypeAction}
            submitLabel="Save type"
          />
          <form action={deleteTypeAction} className="actions" style={{ marginTop: 28 }}>
            <input type="hidden" name="typeId" value={type.id} />
            <button className="button danger" type="submit">
              Delete type
            </button>
          </form>
        </>
      )}
    </main>
  );
}
