-- Yearly goals shown on the Goals tab.
-- kind: 'steps' (Garmin daily steps), 'run_distance' (running workouts), 'count' (logged by hand, e.g. books read).

create table if not exists public.yearly_goals (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  year       integer not null check (year between 2000 and 2100),
  kind       text not null check (kind in ('steps', 'run_distance', 'count')),
  title      text not null check (length(title) between 1 and 80),
  target     numeric not null check (target > 0),
  unit       text not null default '' check (length(unit) <= 20),
  sort       integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists yearly_goals_user_year_idx on public.yearly_goals (user_id, year);

-- Hand-logged progress for 'count' goals: one row per book/session/etc.
create table if not exists public.goal_entries (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  goal_id    uuid not null references public.yearly_goals (id) on delete cascade,
  entry_date date not null default current_date,
  amount     numeric not null default 1 check (amount > 0),
  note       text check (length(note) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists goal_entries_goal_idx on public.goal_entries (goal_id, entry_date);

alter table public.yearly_goals enable row level security;
alter table public.goal_entries enable row level security;

drop policy if exists "Own yearly goals" on public.yearly_goals;
create policy "Own yearly goals" on public.yearly_goals for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Own goal entries" on public.goal_entries;
create policy "Own goal entries" on public.goal_entries for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

revoke all on public.yearly_goals, public.goal_entries from anon;
grant select, insert, update, delete on public.yearly_goals, public.goal_entries to authenticated;

-- Starting goals for 2027 (applied once on Dec 31, 2026):
-- insert into public.yearly_goals (user_id, year, kind, title, target, unit, sort)
-- select id, 2027, 'steps', 'Walk 5 million steps', 5000000, 'steps', 1 from auth.users
-- union all select id, 2027, 'run_distance', 'Run 1,300 miles', 1300, 'mi', 2 from auth.users
-- union all select id, 2027, 'count', 'Read 24 books', 24, 'books', 3 from auth.users;
