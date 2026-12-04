-- Opgaver: the family's shared to-do list for the home (one list per household, everyone in the family).
-- Deliberately simple for now: a name and whether it is done. No dates, people or repeats (owner, 4 Dec 2026).

create table public.todo_items (
  id          uuid primary key default gen_random_uuid(),  -- the phone makes it (offline queue: inserts are idempotent)
  household_id uuid not null references public.households (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  done        boolean not null default false,
  done_at     timestamptz,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint todo_items_done_at check (done = (done_at is not null))
);
create index todo_items_household_idx on public.todo_items (household_id);
create index todo_items_created_by_idx on public.todo_items (created_by);

create trigger todo_items_touch
  before update on public.todo_items
  for each row execute function private.touch_updated_at();

alter table public.todo_items enable row level security;

create policy "members read" on public.todo_items
  for select to authenticated using ((select private.is_member(household_id)));
create policy "members add" on public.todo_items
  for insert to authenticated
  with check (created_by = (select auth.uid()) and (select private.is_member(household_id)));
create policy "members edit" on public.todo_items
  for update to authenticated
  using ((select private.is_member(household_id)))
  with check ((select private.is_member(household_id)));
create policy "members delete" on public.todo_items
  for delete to authenticated using ((select private.is_member(household_id)));

revoke all on public.todo_items from anon, authenticated;
grant select, insert, delete on public.todo_items to authenticated;
-- Which family a task belongs to and who wrote it never change.
grant update (name, done, done_at) on public.todo_items to authenticated;

-- Live updates between the family's phones (RLS applies to what each phone receives).
alter publication supabase_realtime add table public.todo_items;
