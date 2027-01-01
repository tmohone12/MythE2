import Link from "next/link";
import { notFound } from "next/navigation";
import { FileForm } from "@/components/FileForm";
import { deleteFileAction, updateFileAction } from "@/server/actions";
import { optionsByType } from "@/server/options";
import { loadWorld } from "@/server/store";
import { getFileBySlug, getType, playerHref } from "@/world/lookup";

export default async function EditFilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const world = await loadWorld();
  const file = getFileBySlug(world, slug);
  if (!file) notFound();
  const type = getType(world, file.typeId);
  if (!type) notFound();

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
        action={updateFileAction}
        submitLabel="Save changes"
      />
      <form action={deleteFileAction} className="actions" style={{ marginTop: 28 }}>
        <input type="hidden" name="fileId" value={file.id} />
        <button className="button danger" type="submit">
          Delete file
        </button>
      </form>
    </main>
  );
}
