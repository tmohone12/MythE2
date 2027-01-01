import type { FileType } from "@/world/types";

export type Layer = "world" | "campaign" | "scene";

export type FieldValue = string | number | string[] | null;

export interface Entity {
  id: string;
  typeId: string;
  layer: Layer;
  campaignId: string | null;
  sceneId: string | null;
  slug: string;
  name: string;
  fields: Record<string, FieldValue>;
  lore: string;
}

export interface KnowledgeRecord {
  id: string;
  campaignId: string;
  holderId: string;
  subjectId: string | null;
  statement: string;
  /** What the holder believes. This may disagree with canonical truth. */
  believedTrue: boolean;
  visibility: "holder" | "public";
}

export interface CampaignState {
  id: string;
  worldId: string;
  name: string;
  calendarDay: number;
  /** Resource counts keyed by entity id, then resource name. */
  resources: Record<string, Record<string, number>>;
  /** Current location for a character in this campaign. */
  locations: Record<string, string>;
  inventory: Record<string, string[]>;
  relationships: Record<string, Record<string, string | string[]>>;
}

export interface SceneState {
  id: string;
  campaignId: string;
  locationId: string;
  participantIds: string[];
  timeLabel: string;
}

export interface EngineSnapshot {
  worldId: string;
  worldName: string;
  worldSummary: string;
  types: FileType[];
  entities: Entity[];
  knowledge: KnowledgeRecord[];
  campaigns: CampaignState[];
  scenes: SceneState[];
}

export type ProposedChange =
  | { kind: "transfer"; fromId: string; toId: string; resource: string; amount: number }
  | { kind: "advance_calendar"; days: number }
  | { kind: "move"; entityId: string; locationId: string }
  | {
      kind: "update_entity";
      entityId: string;
      name?: string;
      fields?: Record<string, FieldValue>;
      lore?: string;
    }
  | {
      kind: "set_knowledge";
      holderId: string;
      subjectId: string | null;
      statement: string;
      believedTrue: boolean;
      visibility: "holder" | "public";
    };

export interface LedgerEvent {
  id: string;
  turnId: string;
  campaignId: string;
  idempotencyKey: string;
  kind: ProposedChange["kind"] | "seed" | "world_saved";
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface TurnRecord {
  id: string;
  campaignId: string;
  idempotencyKey: string;
  status: "committed";
  eventIds: string[];
  createdAt: string;
}

export interface Checkpoint {
  id: string;
  campaignId: string;
  afterEventId: string | null;
  snapshot: EngineSnapshot;
  createdAt: string;
}

export interface EngineRecord {
  snapshot: EngineSnapshot;
  events: LedgerEvent[];
  turns: TurnRecord[];
  checkpoints: Checkpoint[];
}

export interface TurnProposal {
  turnId: string;
  idempotencyKey: string;
  campaignId: string;
  changes: ProposedChange[];
}

export interface TurnResult {
  turn: TurnRecord;
  snapshot: EngineSnapshot;
  replayed: boolean;
}

export class EngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineError";
  }
}