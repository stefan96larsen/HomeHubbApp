-- Favourites (the family's fixed quick-add list), remembered default amounts,
-- Danish category names, and pausing the weekly offers fetch.

-- ---------------------------------------------------------------------------
-- Favourites: a hand-picked, ordered list of things the family buys often.
create table public.favorites (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households (id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  name_key      text generated always as (lower(btrim(name))) stored,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  unique (household_id, name_key)
);
create index favorites_household_idx on public.favorites (household_id, sort_order);

alter table public.favorites enable row level security;

create policy "members read favorites" on public.favorites
  for select to authenticated using ((select private.is_member(household_id)));
create policy "members add favorites" on public.favorites
  for insert to authenticated with check ((select private.is_member(household_id)));
create policy "members edit favorites" on public.favorites
  for update to authenticated using ((select private.is_member(household_id))) with check ((select private.is_member(household_id)));
create policy "members delete favorites" on public.favorites
  for delete to authenticated using ((select private.is_member(household_id)));

revoke all on public.favorites from anon;
grant select, insert, update, delete on public.favorites to authenticated;

-- ---------------------------------------------------------------------------
-- Default amounts: "always add 2 x Mælk" without asking. No row = ask every time.
create table public.item_defaults (
  household_id  uuid not null references public.households (id) on delete cascade,
  name_key      text not null check (name_key = lower(btrim(name_key)) and char_length(name_key) between 1 and 120),
  quantity      text not null check (char_length(btrim(quantity)) between 1 and 40),
  updated_at    timestamptz not null default now(),
  primary key (household_id, name_key)
);

alter table public.item_defaults enable row level security;

create policy "members read defaults" on public.item_defaults
  for select to authenticated using ((select private.is_member(household_id)));
create policy "members add defaults" on public.item_defaults
  for insert to authenticated with check ((select private.is_member(household_id)));
create policy "members edit defaults" on public.item_defaults
  for update to authenticated using ((select private.is_member(household_id))) with check ((select private.is_member(household_id)));
create policy "members delete defaults" on public.item_defaults
  for delete to authenticated using ((select private.is_member(household_id)));

revoke all on public.item_defaults from anon;
grant select, insert, update, delete on public.item_defaults to authenticated;

alter publication supabase_realtime add table public.favorites, public.item_defaults;

-- ---------------------------------------------------------------------------
-- The app is in Danish: rename the seeded categories (only those never renamed).
update public.categories c
set name = d.da
from (values
  ('Fruit & vegetables',      'Frugt & grønt'),
  ('Bread & bakery',          'Brød & bagværk'),
  ('Meat & fish',             'Kød & fisk'),
  ('Cold cuts & ready meals', 'Pålæg & færdigretter'),
  ('Dairy & eggs',            'Mejeri & æg'),
  ('Cheese',                  'Ost'),
  ('Pasta, rice & cans',      'Pasta, ris & konserves'),
  ('Breakfast & baking',      'Morgenmad & bagning'),
  ('Spices, oils & sauces',   'Krydderier, olie & saucer'),
  ('Snacks & sweets',         'Snacks & slik'),
  ('Drinks',                  'Drikkevarer'),
  ('Frozen',                  'Frost'),
  ('Household & cleaning',    'Husholdning & rengøring'),
  ('Personal care',           'Personlig pleje'),
  ('Baby & pets',             'Baby & kæledyr'),
  ('Other',                   'Andet')
) as d(en, da)
where c.name = d.en;

-- ---------------------------------------------------------------------------
-- Offers ("deals") are switched off in the app for now: stop fetching them.
-- The tables, private.offers_tick() and the data stay; to turn it back on run
--   select cron.schedule('fetch-offers', '*/5 5 * * 1,4', 'select private.offers_tick()');
select cron.unschedule(jobid) from cron.job where jobname = 'fetch-offers';
