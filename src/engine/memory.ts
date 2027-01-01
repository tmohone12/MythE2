import { checkpointRecord, commitRecord, emptyRecord, replayRecord } from "./record";
import type { EngineRepository } from "./repository";
import type { EngineRecord } from "./types";
import { validateSnapshot } from "./validate";

export function createMemoryEngineRepository(initial: EngineRecord = emptyRecord()): EngineRepository {
  let record = structuredClone(initial);
  validateSnapshot(record.snapshot);

  return {
    async load() {
      return structuredClone(record);
    },
    async save(next) {
      validateSnapshot(next.snapshot);
      record = structuredClone(next);
    },
    async commitTurn(proposal) {
      const committed = commitRecord(record, proposal);
      record = committed.record;
      return structuredClone(committed.result);
    },
    async checkpoint(campaignId) {
      const created = checkpointRecord(record, campaignId);
      record = created.record;
      return structuredClone(created.checkpoint);
    },
    async replay(campaignId) {
      return replayRecord(record, campaignId);
    },
  };
}
