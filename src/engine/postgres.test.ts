import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SAMPLE_CAMPAIGN_ID } from "./migrate";
import { createPostgresEngineRepository } from "./postgres";
import { emptyRecord } from "./record";

const url = process.env.MYTHENGINE_TEST_DATABASE_URL?.trim() ?? "";

describe.skipIf(!url)("postgres event ledger", () => {
  const pool = new pg.Pool({ connectionString: url, max: 4 });

  beforeAll(async () => {
    await pool.query("drop table if exists engine_checkpoints, engine_events, engine_turns, engine_state, engine_migrations cascade");
    const repo = createPostgresEngineRepository(pool);
    await repo.save(emptyRecord());
  });

  afterAll(async () => {
    await pool.end();
  });

  it("applies a retried turn only once against real Postgres", async () => {
    const repo = createPostgresEngineRepository(pool);
    const proposal = {
      turnId: "turn-pg-pay",
      idempotencyKey: "pg-pay-and-wait",
      campaignId: SAMPLE_CAMPAIGN_ID,
      changes: [
        { kind: "transfer" as const, fromId: "char-aurion", toId: "char-lysara", resource: "marks", amount: 2 },
        { kind: "advance_calendar" as const, days: 1 },
      ],
    };
    const first = await repo.commitTurn(proposal);
    const retry = await repo.commitTurn(proposal);
    expect(first.replayed).toBe(false);
    expect(retry.replayed).toBe(true);
    expect(retry.snapshot.campaigns[0]?.resources["char-aurion"]?.marks).toBe(8);
    expect(retry.snapshot.campaigns[0]?.resources["char-lysara"]?.marks).toBe(6);
    expect(retry.snapshot.campaigns[0]?.calendarDay).toBe(2);

    const events = await pool.query<{ kind: string }>(
      "select kind from engine_events where idempotency_key = $1 order by created_at",
      [proposal.idempotencyKey],
    );
    expect(events.rows.map((row) => row.kind)).toEqual(["transfer", "advance_calendar"]);
  });
});
