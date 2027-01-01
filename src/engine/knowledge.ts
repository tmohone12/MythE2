import type { EngineSnapshot, KnowledgeRecord } from "./types";

export function knowledgeFor(
  snapshot: EngineSnapshot,
  campaignId: string,
  holderId: string,
): KnowledgeRecord[] {
  return snapshot.knowledge.filter(
    (record) =>
      record.campaignId === campaignId &&
      (record.holderId === holderId || record.visibility === "public"),
  );
}

export function truthField(snapshot: EngineSnapshot, entityId: string, field: string): string | number | string[] | null {
  const entity = snapshot.entities.find((item) => item.id === entityId);
  if (!entity) return null;
  return entity.fields[field] ?? null;
}

export function holderBelieves(
  snapshot: EngineSnapshot,
  campaignId: string,
  holderId: string,
  statement: string,
): boolean | null {
  const record = snapshot.knowledge.find(
    (item) =>
      item.campaignId === campaignId &&
      item.holderId === holderId &&
      item.statement === statement,
  );
  return record ? record.believedTrue : null;
}
