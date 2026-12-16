create table if not exists call_sessions (
  call_id text primary key,
  setter_name text not null,
  difficulty text not null,
  archetype text not null,
  call_type text not null,
  overall_score double precision,
  booked boolean,
  analysis jsonb,
  transcript text,
  created_at timestamptz not null default now()
);

create index if not exists call_sessions_created_at on call_sessions (created_at desc);
create index if not exists call_sessions_setter on call_sessions (lower(setter_name));

create table if not exists call_attempts (
  id text primary key,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists call_attempts_lookup on call_attempts (ip_hash, created_at desc);
