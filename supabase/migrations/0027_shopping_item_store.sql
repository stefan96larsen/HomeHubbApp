-- Indkøb: each item on the list may say which store it is bought in ("Butik" in the item's sheet).
-- The list can then show one store's items (plus those without a store), every item, or only the
-- untagged ones. A null store_id = "Uden butik": buy it wherever.

-- Target of the items' same-household foreign key (like payment_cards in 0018).
alter table public.stores add constraint stores_id_household_key unique (id, household_id);

-- The composite key keeps the store in the item's own household (foreign keys bypass RLS);
-- deleting a store keeps its items and only clears store_id (PostgreSQL 15+ column list).
alter table public.shopping_items add column store_id uuid;
alter table public.shopping_items
  add constraint shopping_items_store_fk foreign key (store_id, household_id)
  references public.stores (id, household_id) on delete set null (store_id);
create index shopping_items_store_idx on public.shopping_items (store_id);
