-- Fitness tracker: workouts table.
-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.workouts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workout_date  date not null default current_date,
  type          text not null check (type in ('running', 'pilates', 'weightlifting', 'crossfit')),
  duration_min  integer check (duration_min > 0),
  distance      numeric check (distance >= 0),
  distance_unit text check (distance_unit in ('mi', 'km')),
  notes         text,
  created_at    timestamptz not null default now()
);

create index if not exists workouts_user_date_idx on public.workouts (user_id, workout_date);

-- Only the signed-in owner can see or change their own workouts.
alter table public.workouts enable row level security;

drop policy if exists "Read own workouts"   on public.workouts;
drop policy if exists "Add own workouts"    on public.workouts;
drop policy if exists "Update own workouts" on public.workouts;
drop policy if exists "Delete own workouts" on public.workouts;

create policy "Read own workouts"   on public.workouts for select to authenticated using (auth.uid() = user_id);
create policy "Add own workouts"    on public.workouts for insert to authenticated with check (auth.uid() = user_id);
create policy "Update own workouts" on public.workouts for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Delete own workouts" on public.workouts for delete to authenticated using (auth.uid() = user_id);

-- Signed-out visitors get no access at all;
-- Signed-in users get only the basics (rules above still apply).
revoke all on public.workouts from anon;
revoke truncate, references, trigger on public.workouts from authenticated;
