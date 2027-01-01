import type { Checkpoint, EngineRecord, TurnProposal, TurnResult } from "./types";

export interface EngineRepository {
  load(): Promise<EngineRecord>;
  save(record: EngineRecord): Promise<void>;
  commitTurn(proposal: TurnProposal): Promise<TurnResult>;
  checkpoint(campaignId: string): Promise<Checkpoint>;
  replay(campaignId: string): Promise<EngineRecord["snapshot"]>;
}
