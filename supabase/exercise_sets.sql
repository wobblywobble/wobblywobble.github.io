-- Exercises logged inside a workout: e.g. Squat, 5 sets x 5 reps @ 135 lb.

create table if not exists public.exercise_sets (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workout_id   uuid references public.workouts (id) on delete cascade,
  performed_on date not null default current_date,
  exercise     text not null check (length(exercise) between 1 and 80),
  sets         integer not null default 1 check (sets between 1 and 100),
  reps         integer check (reps between 1 and 1000),
  weight       numeric check (weight >= 0 and weight < 2000),
  weight_unit  text check (weight_unit in ('lb', 'kg')),
  created_at   timestamptz not null default now()
);

create index if not exists exercise_sets_user_ex_idx on public.exercise_sets (user_id, lower(exercise), performed_on desc);
create index if not exists exercise_sets_workout_idx on public.exercise_sets (workout_id);

alter table public.exercise_sets enable row level security;

drop policy if exists "Read own sets"   on public.exercise_sets;
drop policy if exists "Add own sets"    on public.exercise_sets;
drop policy if exists "Update own sets" on public.exercise_sets;
drop policy if exists "Delete own sets" on public.exercise_sets;

create policy "Read own sets"   on public.exercise_sets for select to authenticated using (auth.uid() = user_id);
create policy "Add own sets"    on public.exercise_sets for insert to authenticated with check (auth.uid() = user_id);
create policy "Update own sets" on public.exercise_sets for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Delete own sets" on public.exercise_sets for delete to authenticated using (auth.uid() = user_id);

revoke all on public.exercise_sets from anon;
revoke truncate, references, trigger on public.exercise_sets from authenticated;

-- All-time pull-up tally (sets x reps of any exercise named "Pull-up").
create or replace function public.total_pullups() returns bigint
  language sql stable security invoker set search_path = ''
  as $$ select coalesce(sum(sets * coalesce(reps, 0)), 0)::bigint
        from public.exercise_sets where user_id = auth.uid() and lower(exercise) = 'pull-up' $$;
revoke execute on function public.total_pullups() from public, anon;
grant execute on function public.total_pullups() to authenticated;

-- Per-set logging: each set is saved as its own row (sets = 1) with its own reps and weight.
alter table public.exercise_sets add column if not exists set_number smallint check (set_number between 1 and 20);
