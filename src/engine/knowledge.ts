import type { EngineSnapshot, KnowledgeRecord } from "./types";

export function knowledgeFor(snapshot: EngineSnapshot, holderId: string): KnowledgeRecord[] {
  return snapshot.knowledge.filter(
    (record) => record.holderId === holderId || record.visibility === "public",
  );
}

export function truthField(snapshot: EngineSnapshot, entityId: string, field: string): string | number | string[] | null {
  const entity = snapshot.entities.find((item) => item.id === entityId);
  if (!entity) return null;
  return entity.fields[field] ?? null;
}

export function holderBelieves(snapshot: EngineSnapshot, holderId: string, statement: string): boolean | null {
  const record = snapshot.knowledge.find((item) => item.holderId === holderId && item.statement === statement);
  return record ? record.believedTrue : null;
}
