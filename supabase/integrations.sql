-- Device imports: Garmin (workouts + daily steps) and Oura (sleep + readiness).

-- 1) Workouts can now come from Garmin as well as manual logging.
alter table public.workouts add column if not exists source text not null default 'manual';
alter table public.workouts add column if not exists external_id text;
alter table public.workouts drop constraint if exists workouts_type_check;
alter table public.workouts add constraint workouts_type_check
  check (type in ('running', 'pilates', 'weightlifting', 'crossfit', 'other'));
create unique index if not exists workouts_source_external_idx
  on public.workouts (user_id, source, external_id);

-- 2) Daily steps (from Garmin).
create table if not exists public.daily_steps (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day        date not null,
  steps      integer not null default 0,
  distance_m integer,
  step_goal  integer,
  source     text not null default 'garmin',
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- 3) Nightly sleep and readiness (from Oura).
create table if not exists public.daily_recovery (
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day              date not null,
  sleep_seconds    integer,
  time_in_bed_s    integer,
  sleep_efficiency integer,
  sleep_score      integer,
  readiness_score  integer,
  source           text not null default 'oura',
  updated_at       timestamptz not null default now(),
  primary key (user_id, day)
);

-- 4) Daily step goal for the steps ring.
alter table public.user_goals add column if not exists steps_per_day integer not null default 10000
  check (steps_per_day between 100 and 100000);

-- 5) Private connection settings and keys. NO policies for signed-in users:
--    only the sync program (service role) can read or write this table.
create table if not exists public.integrations (
  user_id        uuid not null references auth.users (id) on delete cascade,
  provider       text not null check (provider in ('garmin', 'oura')),
  api_key        text,          -- Garmin personal API key
  client_id      text,          -- Oura app
  client_secret  text,          -- Oura app
  oauth_state    text,          -- Oura sign-in round trip
  access_token   text,
  refresh_token  text,
  token_expires  timestamptz,
  status         text not null default 'pending',
  last_sync_at   timestamptz,
  last_error     text,
  created_at     timestamptz not null default now(),
  primary key (user_id, provider)
);

alter table public.daily_steps    enable row level security;
alter table public.daily_recovery enable row level security;
alter table public.integrations   enable row level security;

drop policy if exists "Read own steps"    on public.daily_steps;
drop policy if exists "Read own recovery" on public.daily_recovery;
create policy "Read own steps"    on public.daily_steps    for select to authenticated using (auth.uid() = user_id);
create policy "Read own recovery" on public.daily_recovery for select to authenticated using (auth.uid() = user_id);

-- Imported data is written only by the sync program; the website can just read it.
revoke all on public.daily_steps, public.daily_recovery, public.integrations from anon, authenticated;
grant select on public.daily_steps, public.daily_recovery to authenticated;

-- 6) All-time step tally for the signed-in user.
create or replace function public.total_steps() returns bigint
  language sql stable security invoker set search_path = ''
  as $$ select coalesce(sum(steps), 0)::bigint from public.daily_steps where user_id = auth.uid() $$;
revoke execute on function public.total_steps() from public, anon;
grant execute on function public.total_steps() to authenticated;
