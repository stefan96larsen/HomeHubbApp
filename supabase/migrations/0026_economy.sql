-- Økonomi (docs/OEKONOMI-PLAN.md): the family's incomes and expenses, joint ("fælles") or personal.
-- One kind of row for everything: an income or an expense, paid once or regularly.
--   * Fælles rows (owner_id is null): only the household's adults, i.e. its admins (private.is_admin).
--   * Personal rows (owner_id = a person): only that person, not even the other adult.
--   * A fælles income can name the adult who pays it in (member_id): their own page subtracts it as
--     "Til fælleskontoen", so it is never entered twice.

create table public.economy_items (
  id          uuid primary key default gen_random_uuid(),  -- client may supply
  household_id uuid not null references public.households (id) on delete cascade,
  owner_id    uuid references auth.users (id) on delete cascade,
  member_id   uuid references auth.users (id) on delete set null,
  kind        text not null check (kind in ('income', 'expense')),
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  category    text check (category is null or char_length(btrim(category)) between 1 and 30),
  amount      bigint not null check (amount between 0 and 100000000000),  -- øre
  every       text not null check (every in ('once', 'month', 'quarter', 'half', 'year')),
  -- 'once': the day it was paid. Otherwise the first payment: its day of the month, and its month for the others.
  start_on    date not null,
  end_on      date check (end_on is null or end_on >= start_on),  -- stopped (no payments after it)
  varies      boolean not null default false,  -- aconto / Betalingsservice: the amount can change
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint economy_items_member_only_on_joint check (owner_id is null or member_id is null)
);
create index economy_items_household_idx on public.economy_items (household_id);
create index economy_items_owner_idx on public.economy_items (owner_id);
create index economy_items_member_idx on public.economy_items (member_id);
create index economy_items_created_by_idx on public.economy_items (created_by);

create trigger economy_items_touch
  before update on public.economy_items
  for each row execute function private.touch_updated_at();

alter table public.economy_items enable row level security;

create policy "adults read joint, people read their own" on public.economy_items
  for select to authenticated
  using (
    (owner_id is null and (select private.is_admin(household_id)))
    or (owner_id = (select auth.uid()) and (select private.is_member(household_id)))
  );

-- A new row: written by yourself, joint only for adults, personal only for yourself, and a named payer must be in
-- the same household.
create policy "adults add joint, people add their own" on public.economy_items
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      (owner_id is null and (select private.is_admin(household_id)))
      or (owner_id = (select auth.uid()) and (select private.is_member(household_id)))
    )
    and (
      member_id is null
      or exists (select 1 from public.members m where m.user_id = economy_items.member_id and m.household_id = economy_items.household_id)
    )
  );

create policy "adults edit joint, people edit their own" on public.economy_items
  for update to authenticated
  using (
    (owner_id is null and (select private.is_admin(household_id)))
    or (owner_id = (select auth.uid()) and (select private.is_member(household_id)))
  )
  with check (
    (
      (owner_id is null and (select private.is_admin(household_id)))
      or (owner_id = (select auth.uid()) and (select private.is_member(household_id)))
    )
    and (
      member_id is null
      or exists (select 1 from public.members m where m.user_id = economy_items.member_id and m.household_id = economy_items.household_id)
    )
  );

create policy "adults delete joint, people delete their own" on public.economy_items
  for delete to authenticated
  using (
    (owner_id is null and (select private.is_admin(household_id)))
    or (owner_id = (select auth.uid()) and (select private.is_member(household_id)))
  );

revoke all on public.economy_items from anon, authenticated;
grant select, insert, delete on public.economy_items to authenticated;
-- Who owns a row, which family it belongs to and who wrote it never change (a joint row can't turn personal).
grant update (member_id, kind, name, category, amount, every, start_on, end_on, varies) on public.economy_items to authenticated;

-- Live updates between the adults' phones (RLS applies to what each phone receives).
alter publication supabase_realtime add table public.economy_items;
