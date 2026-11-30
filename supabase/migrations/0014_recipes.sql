-- Recipes in Madplan: a dish can have servings, short steps and a link to the original,
-- and the household remembers which ingredients it always has at home ("Har vi").

alter table public.meals_dishes
  add column servings smallint check (servings between 1 and 50),
  add column source_url text check (char_length(source_url) <= 500 and source_url ~ '^https?://'),
  add column steps text[] not null default '{}'
    check (cardinality(steps) <= 15 and char_length(array_to_string(steps, '')) <= 3000);

-- One row per ingredient the family has decided about: at_home = true ("Har vi", skipped when
-- planning) or false (explicitly not; the recipe reader's suggestion must not flip it back).
create table public.meals_staples (
  household_id uuid not null references public.households (id) on delete cascade,
  name_key     text not null check (char_length(name_key) between 1 and 120),
  at_home      boolean not null default true,
  updated_at   timestamptz not null default now(),
  primary key (household_id, name_key)
);

alter table public.meals_staples enable row level security;
create policy "members read staples" on public.meals_staples
  for select to authenticated using ((select private.is_member(household_id)));
create policy "members add staples" on public.meals_staples
  for insert to authenticated with check ((select private.is_member(household_id)));
create policy "members edit staples" on public.meals_staples
  for update to authenticated using ((select private.is_member(household_id))) with check ((select private.is_member(household_id)));
create policy "members delete staples" on public.meals_staples
  for delete to authenticated using ((select private.is_member(household_id)));

revoke all on public.meals_staples from anon;
grant select, insert, update, delete on public.meals_staples to authenticated;

-- Save a dish with its ingredients, servings, steps, link and "Har vi" choices, all or nothing.
-- The 4-argument version stays for phones still running the previous app: it leaves the
-- new columns untouched, so an edit there can't wipe a recipe's steps or link.
create function public.meals_save_dish(
  p_household uuid,
  p_id uuid,
  p_name text,
  p_ingredients jsonb,
  p_servings smallint,
  p_source_url text,
  p_steps text[],
  p_staples jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not (select private.is_member(p_household)) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;
  update public.meals_dishes
     set name = p_name, servings = p_servings, source_url = p_source_url, steps = coalesce(p_steps, '{}')
   where id = p_id and household_id = p_household;
  if not found then
    insert into public.meals_dishes (id, household_id, name, servings, source_url, steps)
    values (p_id, p_household, p_name, p_servings, p_source_url, coalesce(p_steps, '{}'));
  end if;
  delete from public.meals_ingredients where dish_id = p_id and household_id = p_household;
  insert into public.meals_ingredients (household_id, dish_id, position, name, quantity, note)
  select p_household, p_id, (e.ord - 1)::integer, e.item ->> 'name', e.item ->> 'quantity', e.item ->> 'note'
    from jsonb_array_elements(coalesce(p_ingredients, '[]'::jsonb)) with ordinality as e(item, ord);
  -- "Har vi" from the editor: [{"name_key": "salt", "at_home": true, "suggested": false}, …]
  -- Taps in the editor replace the household's decision; the recipe reader's suggestions
  -- only fill in ingredients nobody has decided about yet (checked here, at save time).
  insert into public.meals_staples (household_id, name_key, at_home)
  select p_household, x.name_key, x.at_home
    from jsonb_to_recordset(coalesce(p_staples, '[]'::jsonb)) as x(name_key text, at_home boolean, suggested boolean)
   where x.name_key is not null and x.at_home is not null and not coalesce(x.suggested, false)
  on conflict (household_id, name_key) do update set at_home = excluded.at_home, updated_at = now();
  insert into public.meals_staples (household_id, name_key, at_home)
  select p_household, x.name_key, true
    from jsonb_to_recordset(coalesce(p_staples, '[]'::jsonb)) as x(name_key text, at_home boolean, suggested boolean)
   where x.name_key is not null and coalesce(x.suggested, false)
  on conflict (household_id, name_key) do nothing;
end;
$$;

revoke all on function public.meals_save_dish(uuid, uuid, text, jsonb, smallint, text, text[], jsonb) from public, anon;
grant execute on function public.meals_save_dish(uuid, uuid, text, jsonb, smallint, text, text[], jsonb) to authenticated;
