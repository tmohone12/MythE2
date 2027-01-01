export const ENGINE_MIGRATION_NAME = "001_engine.sql";

export const ENGINE_SCHEMA_SQL = `
create table if not exists engine_state (
  id text primary key,
  document jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists engine_turns (
  id text primary key,
  campaign_id text not null,
  idempotency_key text not null unique,
  status text not null,
  event_ids jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists engine_events (
  id text primary key,
  turn_id text not null,
  campaign_id text not null,
  idempotency_key text not null,
  kind text not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists engine_events_campaign_created
  on engine_events (campaign_id, created_at);

create table if not exists engine_checkpoints (
  id text primary key,
  campaign_id text not null,
  after_event_id text,
  snapshot jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists engine_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);
`;
