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

export interface FactionRuntime {
  id: string;
  stock: number;
  pressureLevel: number;
  pressureThreshold: number;
  pressureKind: string;
  fired: boolean;
}

export interface WorldEventRecord {
  id: string;
  causeTurnId: string;
  candidateId: string;
  day: number;
  factionIds: string[];
  placeId: string | null;
  summary: string;
  flavor: string;
  secret: boolean;
}

export interface DiceRecord {
  label: string;
  sides: number;
  result: number;
  parts: Array<string | number>;
}

export interface EventCandidate {
  id: string;
  kind: "pressure" | "collision";
  factionIds: string[];
  placeId: string | null;
  summary: string;
  secret: boolean;
  score: number;
  allowed: boolean;
  reason: string;
}

export interface DirectorDecision {
  candidateIds: string[];
  flavor: Record<string, string>;
  why: string;
  source: "model" | "standin" | "fallback" | "none";
}

export interface SimTick {
  id: string;
  causeTurnId: string;
  day: number;
  dice: DiceRecord[];
  candidates: EventCandidate[];
  director: DirectorDecision;
  committedEventIds: string[];
}

export type CharacterStatus = "alive" | "injured" | "dead" | "missing" | "imprisoned";

export type RelationshipType =
  | "ally"
  | "friend"
  | "kin"
  | "rival"
  | "enemy"
  | "lover"
  | "servant"
  | "patron"
  | "acquaintance"
  | "other";

export interface CharacterBond {
  fromId: string;
  toId: string;
  type: RelationshipType;
  disposition: string;
}

export interface HeldItem {
  itemId: string;
  name: string;
  description?: string;
  quantity?: number;
  equipped?: boolean;
  properties?: string;
}

export type HealthState = "healthy" | "hurt" | "badly_hurt" | "incapacitated" | "dead";

export interface CheckRecord {
  skill: string;
  difficulty: string;
  target: number;
  stakes: string;
  roll: number;
  modifier: number;
  total: number;
  tier: "critical_failure" | "failure" | "mixed" | "success" | "critical";
  label: string;
  seed: string;
}

export type ThreadKind = "quest" | "mystery" | "goal" | "other";
export type ThreadStatus = "open" | "resolved";
export type PromiseStatus = "open" | "kept" | "broken" | "released";

export interface StoryThread {
  id: string;
  title: string;
  kind: ThreadKind;
  status: ThreadStatus;
  summary: string;
  characterIds: string[];
  placeId: string | null;
  openedTurnId: string;
  updatedTurnId: string;
}

export interface StoryPromise {
  id: string;
  fromId: string;
  toId: string;
  what: string;
  dueLabel: string;
  dueDay: number | null;
  status: PromiseStatus;
  recordedTurnId: string;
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
  /** Seed for reproducible world-clock dice. */
  simSeed: string;
  factions: Record<string, FactionRuntime>;
  worldEvents: WorldEventRecord[];
  simTicks: SimTick[];
  /** Play status for a character. Missing keys mean alive. */
  statuses?: Record<string, CharacterStatus>;
  /** Lasting character-to-character bonds recorded during play. */
  bonds?: CharacterBond[];
  /** Campaign records the narrator created during this playthrough. */
  createdIds?: string[];
  /** Simple held-item list until full inventory exists. */
  heldItems?: Record<string, HeldItem[]>;
  /** The player character for this playthrough. Scene location follows this character only. */
  playerCharacterId?: string;
  /** Quests, mysteries, and goals tracked during this playthrough. */
  threads?: StoryThread[];
  /** Promises and agreements tracked during this playthrough. */
  promises?: StoryPromise[];
  /** Minutes into the current campaign day. Missing means morning. */
  clockMinutes?: number;
  /** Fine-grained health. Missing keys follow status. */
  health?: Record<string, HealthState>;
  injuries?: Record<string, string[]>;
  effects?: Record<string, string[]>;
  skillCatalog?: string[];
  checksEnabled?: boolean;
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
  | { kind: "advance_time"; minutes: number; daysRolled?: number }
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
    }
  | {
      kind: "set_faction_state";
      factionId: string;
      stock: number;
      pressureLevel: number;
      fired: boolean;
    }
  | {
      kind: "world_event";
      eventId: string;
      causeTurnId: string;
      candidateId: string;
      day: number;
      factionIds: string[];
      placeId: string | null;
      summary: string;
      flavor: string;
      secret: boolean;
    }
  | {
      kind: "record_sim_tick";
      tick: SimTick;
    }
  | {
      kind: "create_character";
      id: string;
      slug: string;
      name: string;
      description: string;
      appearance: string;
      role: string;
      placeId: string;
      persona: string;
      voice: string;
      motives: string;
      raceId: string;
      cultureId: string;
      bloodlineIds: string[];
    }
  | {
      kind: "create_place";
      id: string;
      slug: string;
      name: string;
      parentId: string;
      description: string;
      placeKind: string;
    }
  | {
      kind: "set_status";
      entityId: string;
      status: CharacterStatus;
    }
  | {
      kind: "set_relationship";
      fromId: string;
      toId: string;
      type: RelationshipType;
      disposition: string;
    }
  | {
      kind: "gain_item";
      characterId: string;
      itemId: string;
      slug: string;
      name: string;
      description: string;
      quantity?: number;
      equipped?: boolean;
      properties?: string;
    }
  | {
      kind: "lose_item";
      characterId: string;
      itemId: string;
      name: string;
      quantity?: number;
    }
  | {
      kind: "equip_item";
      characterId: string;
      itemId: string;
      name: string;
      equipped: boolean;
    }
  | {
      kind: "set_condition";
      entityId: string;
      health: HealthState;
      injuries?: string[];
      effects?: string[];
    }
  | {
      kind: "record_check";
      check: CheckRecord;
    }
  | {
      kind: "open_thread";
      id: string;
      title: string;
      threadKind: ThreadKind;
      summary: string;
      characterIds: string[];
      placeId: string | null;
    }
  | {
      kind: "update_thread";
      threadId: string;
      summary?: string;
      characterIds?: string[];
      placeId?: string | null;
    }
  | {
      kind: "resolve_thread";
      threadId: string;
      outcome: string;
    }
  | {
      kind: "record_promise";
      id: string;
      fromId: string;
      toId: string;
      what: string;
      dueLabel: string;
      dueDay: number | null;
      dueInDays?: number | null;
    }
  | {
      kind: "resolve_promise";
      promiseId: string;
      status: Exclude<PromiseStatus, "open">;
    };

export const CLOCK_CHANGE_KINDS = ["set_faction_state", "world_event", "record_sim_tick", "set_knowledge"] as const;

export function isClockChange(change: ProposedChange): boolean {
  return (CLOCK_CHANGE_KINDS as readonly string[]).includes(change.kind);
}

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