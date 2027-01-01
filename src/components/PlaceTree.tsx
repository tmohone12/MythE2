import Link from "next/link";
import { flattenPlaceTree, placeKindOf, placeTree } from "@/world/places";
import { textValue } from "@/world/lookup";
import type { World } from "@/world/types";

export function PlaceTree({
  world,
  hrefFor,
  showSummary = false,
}: {
  world: World;
  hrefFor: (slug: string) => string;
  showSummary?: boolean;
}) {
  const nodes = flattenPlaceTree(placeTree(world));
  if (nodes.length === 0) return <p className="empty-state">No places yet.</p>;
  return (
    <div className="place-tree">
      {nodes.map((node) => {
        const kind = placeKindOf(node.file);
        const summary = textValue(node.file, "summary") || textValue(node.file, "explanation");
        return (
          <Link
            key={node.file.id}
            className="place-tree-row"
            href={hrefFor(node.file.slug)}
            style={{ paddingLeft: 12 + node.depth * 16 }}
          >
            <strong>{node.file.name}</strong>
            <span>
              {kind ? `${kind}` : "place"}
              {showSummary && summary ? ` · ${summary}` : ""}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
