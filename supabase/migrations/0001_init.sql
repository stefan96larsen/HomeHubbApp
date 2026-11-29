-- HomeHubb v1: households, members, shopping list, keep-alive.
-- Project settings assumed: new tables are NOT auto-exposed to the Data API,
-- RLS is auto-enabled on new tables. Every grant below is therefore explicit.

-- ---------------------------------------------------------------------------
-- Private schema for helper functions (not exposed through the Data API)
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 80),
  created_at  timestamptz not null default now()
);

create table public.members (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  household_id  uuid not null references public.households (id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 1 and 40),
  color         text not null default '#3b82f6' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at    timestamptz not null default now()
);
create index members_household_idx on public.members (household_id);

create table public.categories (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  emoji         text not null default '🛒',
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now()
);
create index categories_household_idx on public.categories (household_id, sort_order);

create table public.shopping_items (
  id            uuid primary key default gen_random_uuid(),  -- client may supply (offline queue)
  household_id  uuid not null references public.households (id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  quantity      text check (quantity is null or char_length(quantity) <= 40),
  note          text check (note is null or char_length(note) <= 200),
  category_id   uuid references public.categories (id) on delete set null,
  added_by      uuid references auth.users (id) on delete set null default auth.uid(),
  checked       boolean not null default false,
  checked_by    uuid references auth.users (id) on delete set null,
  checked_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index shopping_items_household_idx on public.shopping_items (household_id, checked);
create index shopping_items_category_idx on public.shopping_items (category_id);
create index shopping_items_added_by_idx on public.shopping_items (added_by);
create index shopping_items_checked_by_idx on public.shopping_items (checked_by);

-- Remembers everything ever added: powers suggestions, "usual items" and auto-category.
create table public.item_history (
  household_id  uuid not null references public.households (id) on delete cascade,
  name_key      text not null,                 -- lower(btrim(name))
  name          text not null,                 -- last used spelling
  category_id   uuid references public.categories (id) on delete set null,
  use_count     integer not null default 1,
  last_used_at  timestamptz not null default now(),
  primary key (household_id, name_key)
);
create index item_history_category_idx on public.item_history (category_id);

-- Keep-alive heartbeat (private, only touched by ping()).
create table private.heartbeat (
  id         smallint primary key default 1 check (id = 1),
  pinged_at  timestamptz not null default now(),
  count      bigint not null default 0
);

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------
create or replace function private.is_member(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.household_id = hid and m.user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_member(uuid) from public, anon;
grant execute on function private.is_member(uuid) to authenticated;

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger shopping_items_touch
  before update on public.shopping_items
  for each row execute function private.touch_updated_at();

-- Record every added item in history (and remember category changes).
create or replace function private.record_item_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.item_history as h (household_id, name_key, name, category_id)
    values (new.household_id, lower(btrim(new.name)), btrim(new.name), new.category_id)
    on conflict (household_id, name_key) do update
      set name = excluded.name,
          category_id = coalesce(excluded.category_id, h.category_id),
          use_count = h.use_count + 1,
          last_used_at = now();
  elsif tg_op = 'UPDATE'
        and (new.category_id is distinct from old.category_id or new.name is distinct from old.name) then
    insert into public.item_history as h (household_id, name_key, name, category_id)
    values (new.household_id, lower(btrim(new.name)), btrim(new.name), new.category_id)
    on conflict (household_id, name_key) do update
      set name = excluded.name,
          category_id = excluded.category_id;
  end if;
  return new;
end;
$$;
revoke all on function private.record_item_history() from public, anon, authenticated;

create trigger shopping_items_history
  after insert or update on public.shopping_items
  for each row execute function private.record_item_history();

-- New auth users (created by the admin in the dashboard) automatically join
-- the family household. Sign-ups are disabled, so every user is family.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
  palette text[] := array['#3b82f6','#ef4444','#10b981','#f59e0b','#8b5cf6','#ec4899','#14b8a6','#f97316'];
  n integer;
  dname text;
begin
  select id into hid from public.households order by created_at limit 1;
  if hid is null then
    insert into public.households (name) values ('Our home') returning id into hid;
  end if;

  select count(*) into n from public.members where household_id = hid;

  dname := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    initcap(split_part(coalesce(new.email, 'member'), '@', 1))
  );

  insert into public.members (user_id, household_id, display_name, color)
  values (new.id, hid, left(dname, 40), palette[(n % array_length(palette, 1)) + 1])
  on conflict (user_id) do nothing;

  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Keep-alive: called every 2 days by GitHub Actions with the publishable key.
create or replace function public.ping()
returns timestamptz
language sql
security definer
set search_path = ''
as $$
  insert into private.heartbeat as h (id, pinged_at, count)
  values (1, now(), 1)
  on conflict (id) do update set pinged_at = now(), count = h.count + 1
  returning pinged_at;
$$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.households     enable row level security;
alter table public.members        enable row level security;
alter table public.categories     enable row level security;
alter table public.shopping_items enable row level security;
alter table public.item_history   enable row level security;
alter table private.heartbeat     enable row level security;

-- households
create policy "members read their household" on public.households
  for select to authenticated using ((select private.is_member(id)));
create policy "members rename their household" on public.households
  for update to authenticated using ((select private.is_member(id))) with check ((select private.is_member(id)));

-- members
create policy "members see their family" on public.members
  for select to authenticated using ((select private.is_member(household_id)));
create policy "members edit their own profile" on public.members
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select private.is_member(household_id)));

-- categories
create policy "members read categories" on public.categories
  for select to authenticated using ((select private.is_member(household_id)));
create policy "members add categories" on public.categories
  for insert to authenticated with check ((select private.is_member(household_id)));
create policy "members edit categories" on public.categories
  for update to authenticated using ((select private.is_member(household_id))) with check ((select private.is_member(household_id)));
create policy "members delete categories" on public.categories
  for delete to authenticated using ((select private.is_member(household_id)));

-- shopping_items
create policy "members read items" on public.shopping_items
  for select to authenticated using ((select private.is_member(household_id)));
create policy "members add items" on public.shopping_items
  for insert to authenticated
  with check ((select private.is_member(household_id)) and added_by = (select auth.uid()));
create policy "members edit items" on public.shopping_items
  for update to authenticated using ((select private.is_member(household_id))) with check ((select private.is_member(household_id)));
create policy "members delete items" on public.shopping_items
  for delete to authenticated using ((select private.is_member(household_id)));

-- item_history (written only by trigger; members can read and forget entries)
create policy "members read history" on public.item_history
  for select to authenticated using ((select private.is_member(household_id)));
create policy "members forget history" on public.item_history
  for delete to authenticated using ((select private.is_member(household_id)));

-- ---------------------------------------------------------------------------
-- Grants (Data API exposure is opt-in in this project)
-- ---------------------------------------------------------------------------
revoke all on public.households, public.members, public.categories,
              public.shopping_items, public.item_history from anon;
grant select, update                 on public.households     to authenticated;
grant select, update                 on public.members        to authenticated;
grant select, insert, update, delete on public.categories     to authenticated;
grant select, insert, update, delete on public.shopping_items to authenticated;
grant select, delete                 on public.item_history   to authenticated;
revoke all on private.heartbeat from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime (live updates on every phone)
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.shopping_items, public.categories, public.members;

-- ---------------------------------------------------------------------------
-- Seed: the family household + categories in Netto walking order
-- ---------------------------------------------------------------------------
with h as (
  insert into public.households (name) values ('Our home') returning id
)
insert into public.categories (household_id, name, emoji, sort_order)
select h.id, c.name, c.emoji, c.sort_order
from h, (values
  ('Fruit & vegetables',   '🥦', 10),
  ('Bread & bakery',       '🥖', 20),
  ('Meat & fish',          '🥩', 30),
  ('Cold cuts & ready meals','🥪', 40),
  ('Dairy & eggs',         '🥛', 50),
  ('Cheese',               '🧀', 60),
  ('Pasta, rice & cans',   '🥫', 70),
  ('Breakfast & baking',   '🥣', 80),
  ('Spices, oils & sauces','🧂', 90),
  ('Snacks & sweets',      '🍫', 100),
  ('Drinks',               '🥤', 110),
  ('Frozen',               '🧊', 120),
  ('Household & cleaning', '🧽', 130),
  ('Personal care',        '🧴', 140),
  ('Baby & pets',          '🍼', 150),
  ('Other',                '🛒', 160)
) as c(name, emoji, sort_order);
