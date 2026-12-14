-- Goal history: each time goals are saved, they apply from that week on.
-- Lets past weeks be judged against the goals that were set at the time.

create table if not exists public.goal_history (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  effective_from    date not null,           -- Monday of the week the goals start applying
  workouts_per_week integer not null,
  minutes_per_week  integer not null,
  run_distance      numeric not null,
  run_unit          text not null check (run_unit in ('mi', 'km')),
  steps_per_day     integer not null,
  created_at        timestamptz not null default now()
);
create index if not exists goal_history_user_idx on public.goal_history (user_id, effective_from);

alter table public.goal_history enable row level security;
drop policy if exists "Read own goal history" on public.goal_history;
drop policy if exists "Add own goal history"  on public.goal_history;
create policy "Read own goal history" on public.goal_history for select to authenticated using (auth.uid() = user_id);
create policy "Add own goal history"  on public.goal_history for insert to authenticated with check (auth.uid() = user_id);
revoke all on public.goal_history from anon;
revoke truncate, references, trigger, update, delete on public.goal_history from authenticated;

-- Remembers the last 4-week milestone you were asked about, so each one prompts once.
alter table public.user_goals add column if not exists goal_prompt_week date;

-- One-time seed (run 2026-12-14): existing goals become the starting point for all past weeks.
-- insert into public.goal_history (user_id, effective_from, workouts_per_week, minutes_per_week, run_distance, run_unit, steps_per_day)
-- select user_id, date '2000-01-03', workouts_per_week, minutes_per_week, run_distance, run_unit, steps_per_day from public.user_goals;
