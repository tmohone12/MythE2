import pg from "pg";
import { checkpointRecord, commitRecord, emptyRecord, replayRecord } from "./record";
import type { EngineRepository } from "./repository";
import { ENGINE_MIGRATION_NAME, ENGINE_SCHEMA_SQL } from "./schema";
import type { Checkpoint, EngineRecord, TurnProposal, TurnResult } from "./types";
import { EngineError } from "./types";
import { validateSnapshot } from "./validate";
import { recordFromUnknown } from "./world-sync";

const STATE_ID = "sample";

export async function applyEngineMigrations(client: pg.Pool | pg.PoolClient): Promise<void> {
  await client.query(ENGINE_SCHEMA_SQL);
  await client.query("insert into engine_migrations (name) values ($1) on conflict (name) do nothing", [
    ENGINE_MIGRATION_NAME,
  ]);
}

function parseRecord(document: unknown): EngineRecord {
  const parsed = typeof document === "string" ? JSON.parse(document) : document;
  const record = recordFromUnknown(parsed);
  if (!record) throw new EngineError("The saved engine state could not be read.");
  validateSnapshot(record.snapshot);
  return record;
}

async function loadLocked(client: pg.PoolClient): Promise<EngineRecord> {
  const rows = await client.query<{ document: unknown }>("select document from engine_state where id = $1 for update", [
    STATE_ID,
  ]);
  if (rows.rows[0]) return parseRecord(rows.rows[0].document);
  const record = emptyRecord();
  await client.query("insert into engine_state (id, document) values ($1, $2::jsonb)", [
    STATE_ID,
    JSON.stringify(record),
  ]);
  await persistLedger(client, record);
  return record;
}

async function persistLedger(client: pg.PoolClient, record: EngineRecord): Promise<void> {
  for (const turn of record.turns) {
    await client.query(
      `insert into engine_turns (id, campaign_id, idempotency_key, status, event_ids, created_at)
       values ($1, $2, $3, $4, $5::jsonb, $6)
       on conflict (idempotency_key) do nothing`,
      [turn.id, turn.campaignId, turn.idempotencyKey, turn.status, JSON.stringify(turn.eventIds), turn.createdAt],
    );
  }
  for (const event of record.events) {
    await client.query(
      `insert into engine_events (id, turn_id, campaign_id, idempotency_key, kind, payload, created_at)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7)
       on conflict (id) do nothing`,
      [
        event.id,
        event.turnId,
        event.campaignId,
        event.idempotencyKey,
        event.kind,
        JSON.stringify(event.payload),
        event.createdAt,
      ],
    );
  }
  for (const checkpoint of record.checkpoints) {
    await client.query(
      `insert into engine_checkpoints (id, campaign_id, after_event_id, snapshot, created_at)
       values ($1, $2, $3, $4::jsonb, $5)
       on conflict (id) do nothing`,
      [
        checkpoint.id,
        checkpoint.campaignId,
        checkpoint.afterEventId,
        JSON.stringify(checkpoint.snapshot),
        checkpoint.createdAt,
      ],
    );
  }
}

async function saveRecord(client: pg.PoolClient, record: EngineRecord): Promise<void> {
  validateSnapshot(record.snapshot);
  await client.query(
    `insert into engine_state (id, document, updated_at)
     values ($1, $2::jsonb, now())
     on conflict (id) do update set document = excluded.document, updated_at = now()`,
    [STATE_ID, JSON.stringify(record)],
  );
  await persistLedger(client, record);
}

export function createPostgresEngineRepository(pool: pg.Pool): EngineRepository {
  let ready: Promise<void> | null = null;

  async function ensure(): Promise<void> {
    ready ??= applyEngineMigrations(pool).catch((error: unknown) => {
      ready = null;
      throw error;
    });
    await ready;
  }

  async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    await ensure();
    const client = await pool.connect();
    try {
      await client.query("begin");
      const result = await fn(client);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    async load() {
      return withTransaction((client) => loadLocked(client));
    },
    async save(record) {
      await withTransaction((client) => saveRecord(client, record));
    },
    async commitTurn(proposal: TurnProposal): Promise<TurnResult> {
      return withTransaction(async (client) => {
        const record = await loadLocked(client);
        const existing = record.turns.find(
          (turn) => turn.idempotencyKey === proposal.idempotencyKey && turn.status === "committed",
        );
        if (existing) {
          return {
            replayed: true,
            snapshot: structuredClone(record.snapshot),
            turn: structuredClone(existing),
          };
        }
        const committed = commitRecord(record, proposal);
        if (!committed.result.replayed) await saveRecord(client, committed.record);
        return committed.result;
      });
    },
    async checkpoint(campaignId: string): Promise<Checkpoint> {
      return withTransaction(async (client) => {
        const record = await loadLocked(client);
        const created = checkpointRecord(record, campaignId);
        await saveRecord(client, created.record);
        return created.checkpoint;
      });
    },
    async replay(campaignId: string) {
      return withTransaction(async (client) => replayRecord(await loadLocked(client), campaignId));
    },
  };
}
