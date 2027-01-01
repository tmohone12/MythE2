import Link from "next/link";
import type { InlineDefinition, LinkedFiles } from "@/world/types";

export function DefinitionBlocks({ groups }: { groups: InlineDefinition[] }) {
  return (
    <>
      {groups.map((group) => (
        <section key={group.fieldKey} className="definition">
          <div className="label">{group.fieldLabel}</div>
          {group.files.map((file) => (
            <div key={file.id}>
              <h3>
                <Link href={file.href}>{file.name}</Link>
              </h3>
              {file.explanation ? <p className="narration">{file.explanation}</p> : null}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

export function LinkedBlocks({ groups }: { groups: LinkedFiles[] }) {
  if (groups.length === 0) return null;
  return (
    <>
      {groups.map((group) => (
        <section key={group.fieldKey} className="definition">
          <div className="label">{group.fieldLabel}</div>
          {group.files.map((file) => (
            <p key={file.id}>
              <Link href={file.href} className="story">
                {file.name}
              </Link>
            </p>
          ))}
        </section>
      ))}
    </>
  );
}
