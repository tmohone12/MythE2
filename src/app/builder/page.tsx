import Link from "next/link";
import { restoreSampleAction } from "@/server/actions";
import { loadWorld } from "@/server/store";
import { filesOfType } from "@/world/lookup";

export default async function BuilderHomePage() {
  const world = await loadWorld();

  return (
    <main className="page wide">
      <p className="builder-banner">World builder</p>
      <h1>Files</h1>
      <p className="lede">
        This is the workshop. Players never see these tools. Edit a shared culture here and every character who belongs to it will show the new wording.
      </p>
      <div className="actions">
        <Link className="button" href="/builder/files/new">
          New file
        </Link>
        <Link className="button" href="/builder/types/new">
          New file type
        </Link>
        <Link className="button" href="/builder/narrator">
          Narrator
        </Link>
        <form action={restoreSampleAction}>
          <button className="button" type="submit">
            Restore sample world
          </button>
        </form>
      </div>

      {world.types.map((type) => {
        const files = filesOfType(world, type.id);
        return (
          <section key={type.id}>
            <h2 className="group-title">
              {type.name}
              {type.builtIn ? "" : " · custom"}
            </h2>
            {files.length === 0 ? <p className="note">No files yet.</p> : null}
            {files.map((file) => (
              <Link key={file.id} className="row-link" href={`/builder/files/${file.slug}`}>
                <strong>{file.name}</strong>
                <span>Edit</span>
              </Link>
            ))}
          </section>
        );
      })}
    </main>
  );
}
