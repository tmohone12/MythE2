export const POSTGRES_SCHEMA = [
  `create table if not exists worlds (
    id text primary key,
    document jsonb not null,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists stories (
    id text primary key,
    character_id text not null,
    character_slug text not null,
    character_name text not null,
    place_id text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists story_messages (
    id text primary key,
    story_id text not null references stories(id),
    role text not null,
    content text not null,
    action_mode text,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists story_messages_story_id_created_at
    on story_messages (story_id, created_at)`,
  `create table if not exists narrator_settings (
    id text primary key,
    provider text not null default 'auto',
    openai_key text,
    xai_key text,
    anthropic_key text,
    google_key text,
    updated_at timestamptz not null default now()
  )`,
];
