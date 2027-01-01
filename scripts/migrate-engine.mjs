import { readFile } from "node:fs/promises";
import pg from "pg";

const url = process.env.DATABASE_URL?.trim() || process.env.MYTHENGINE_TEST_DATABASE_URL?.trim() || "";
if (!url) {
  console.log("migrate-engine: nothing to do");
  process.exit(0);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const sql = await readFile(new URL("../db/migrations/001_engine.sql", import.meta.url), "utf8");
  await client.query("begin");
  await client.query(sql);
  await client.query(
    "create table if not exists engine_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  await client.query("insert into engine_migrations (name) values ($1) on conflict (name) do nothing", [
    "001_engine.sql",
  ]);
  await client.query("commit");
  console.log("migrate-engine: applied 001_engine.sql");
} catch (error) {
  await client.query("rollback");
  throw error;
} finally {
  await client.end();
}
