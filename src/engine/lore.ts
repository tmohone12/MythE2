import type { EngineSnapshot, Entity } from "./types";

export function loreSections(snapshot: EngineSnapshot, entity: Entity): Record<string, string> {
  const fields = snapshot.types.find(type => type.id === entity.typeId)?.fields ?? [];
  return Object.fromEntries(fields.flatMap(({ kind, key }) => {
    const text = entity.fields[key];
    if (key === "secrets") return [];
    return (kind === "text" || kind === "longtext") && typeof text === "string" ? [[key, text]] : [];
  }));
}