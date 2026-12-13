-- Weight tracker: one entry per day per person.

create table if not exists public.body_weights (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  measured_on date not null default current_date,
  weight      numeric not null check (weight > 0 and weight < 1500),
  unit        text not null check (unit in ('lb', 'kg')),
  created_at  timestamptz not null default now(),
  unique (user_id, measured_on)
);

-- Only the signed-in owner can see or change their own entries.
alter table public.body_weights enable row level security;

drop policy if exists "Read own weights"   on public.body_weights;
drop policy if exists "Add own weights"    on public.body_weights;
drop policy if exists "Update own weights" on public.body_weights;
drop policy if exists "Delete own weights" on public.body_weights;

create policy "Read own weights"   on public.body_weights for select to authenticated using (auth.uid() = user_id);
create policy "Add own weights"    on public.body_weights for insert to authenticated with check (auth.uid() = user_id);
create policy "Update own weights" on public.body_weights for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Delete own weights" on public.body_weights for delete to authenticated using (auth.uid() = user_id);

-- Signed-out visitors get no access at all.
-- Signed-in users get only the basics (rules above still apply).
revoke all on public.body_weights from anon;
revoke truncate, references, trigger on public.body_weights from authenticated;
