"use client";

import Link from "next/link";
import { useAppData } from "@/components/AppData";
import { filesOfType } from "@/world/lookup";

export default function TypesPage() {
  const { world } = useAppData();
  return (
    <main className="page wide">
      <p className="builder-banner">World builder</p>
      <h1>File types</h1>
      <p className="lede">
        A file type is the blueprint for one kind of file. Built-in types cover characters, races, bloodlines, cultures, gods, places, and items. Custom types can add their own fields, including links to other files.
      </p>
      <div className="actions">
        <Link className="button" href="/builder/types/new">
          New file type
        </Link>
      </div>
      {world.types.map((type) => (
        <Link key={type.id} className="row-link" href={`/builder/types/${type.slug}`}>
          <strong>
            {type.name}
            {type.builtIn ? "" : " · custom"}
          </strong>
          <span>{filesOfType(world, type.id).length} files</span>
        </Link>
      ))}
    </main>
  );
}
