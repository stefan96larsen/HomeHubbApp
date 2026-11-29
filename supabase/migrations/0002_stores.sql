-- Stores with their own category walking order (Netto, Meny, Rema 1000, 365…).
-- category_order lists category ids in the order you meet them in that shop;
-- categories missing from the array are shown last (by categories.sort_order).

create table public.stores (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references public.households (id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 40),
  category_order  uuid[] not null default '{}',
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now()
);
create index stores_household_idx on public.stores (household_id, sort_order);

alter table public.stores enable row level security;

create policy "members read stores" on public.stores
  for select to authenticated using ((select private.is_member(household_id)));
create policy "members add stores" on public.stores
  for insert to authenticated with check ((select private.is_member(household_id)));
create policy "members edit stores" on public.stores
  for update to authenticated using ((select private.is_member(household_id))) with check ((select private.is_member(household_id)));
create policy "members delete stores" on public.stores
  for delete to authenticated using ((select private.is_member(household_id)));

revoke all on public.stores from anon;
grant select, insert, update, delete on public.stores to authenticated;

alter publication supabase_realtime add table public.stores;

-- Seed the family's four shops with a starting guess of their layouts.
-- Adjust in the app: Settings -> Store layouts.
with h as (select id from public.households order by created_at limit 1),
layouts(name, sort_order, cats) as (values
  ('Netto', 10, array['Fruit & vegetables','Bread & bakery','Meat & fish','Cold cuts & ready meals','Dairy & eggs','Cheese','Pasta, rice & cans','Breakfast & baking','Spices, oils & sauces','Snacks & sweets','Drinks','Frozen','Household & cleaning','Personal care','Baby & pets','Other']),
  ('Meny', 20, array['Fruit & vegetables','Bread & bakery','Meat & fish','Cold cuts & ready meals','Cheese','Dairy & eggs','Pasta, rice & cans','Spices, oils & sauces','Breakfast & baking','Drinks','Snacks & sweets','Frozen','Household & cleaning','Personal care','Baby & pets','Other']),
  ('Rema 1000', 30, array['Fruit & vegetables','Bread & bakery','Pasta, rice & cans','Spices, oils & sauces','Breakfast & baking','Meat & fish','Cold cuts & ready meals','Dairy & eggs','Cheese','Frozen','Drinks','Snacks & sweets','Household & cleaning','Personal care','Baby & pets','Other']),
  ('365discount', 40, array['Fruit & vegetables','Bread & bakery','Dairy & eggs','Cheese','Cold cuts & ready meals','Meat & fish','Pasta, rice & cans','Breakfast & baking','Spices, oils & sauces','Frozen','Drinks','Snacks & sweets','Household & cleaning','Personal care','Baby & pets','Other'])
)
insert into public.stores (household_id, name, sort_order, category_order)
select h.id, l.name, l.sort_order,
       array(
         select c.id from public.categories c
         where c.household_id = h.id and c.name = any (l.cats)
         order by array_position(l.cats, c.name)
       )
from h, layouts l;
