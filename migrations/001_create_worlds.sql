create table if not exists worlds (
  id text primary key,
  document jsonb not null,
  updated_at timestamptz not null default now()
);
