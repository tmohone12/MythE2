import { applyEngineMigrations } from "@/engine/postgres";
import { POSTGRES_SCHEMA } from "@/storage/schema";
import { databaseConfigured, getPool, sql } from "./db";

let ready: Promise<void> | null = null;

export async function migrateDatabase(): Promise<void> {
  if (!databaseConfigured()) return;
  ready ??= (async () => {
    await sql(`create table if not exists schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )`);
    for (const statement of POSTGRES_SCHEMA) await sql(statement);
    await sql("insert into schema_migrations (name) values ($1) on conflict (name) do nothing", [
      "001_app_store.sql",
    ]);
    await applyEngineMigrations(getPool());
  })().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  await ready;
}
