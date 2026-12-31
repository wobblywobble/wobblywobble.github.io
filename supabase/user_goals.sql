-- Weekly goals shown as progress rings. One row per person.

create table if not exists public.user_goals (
  user_id           uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  workouts_per_week integer not null default 4   check (workouts_per_week between 1 and 50),
  minutes_per_week  integer not null default 150 check (minutes_per_week between 1 and 5000),
  run_distance      numeric not null default 10  check (run_distance > 0 and run_distance < 1000),
  run_unit          text    not null default 'mi' check (run_unit in ('mi', 'km')),
  updated_at        timestamptz not null default now()
);

alter table public.user_goals enable row level security;

drop policy if exists "Read own goals"   on public.user_goals;
drop policy if exists "Add own goals"    on public.user_goals;
drop policy if exists "Update own goals" on public.user_goals;

create policy "Read own goals"   on public.user_goals for select to authenticated using (auth.uid() = user_id);
create policy "Add own goals"    on public.user_goals for insert to authenticated with check (auth.uid() = user_id);
create policy "Update own goals" on public.user_goals for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Signed-out visitors get no access at all.
-- Signed-in users can read, add and update only (rules above still apply).
revoke all on public.user_goals from anon;
revoke truncate, references, trigger, delete on public.user_goals from authenticated;

-- Yearly step goal (e.g. 5,000,000), shown as a progress card on the Week tab.
alter table public.user_goals add column if not exists steps_per_year integer check (steps_per_year between 1000 and 100000000);
alter table public.goal_history add column if not exists steps_per_year integer;
-- First year the yearly step goal applies to (set to 2027 when the goal was created on Dec 31, 2026).
alter table public.user_goals add column if not exists steps_goal_year integer;
