-- Madplan, round 2 (review of PR #7):
--  * every plan remembers what it added to each shopping row (amount + note labels),
--    so removing one dish only takes back its own share;
--  * planning, re-planning, removing and saving a dish each happen in ONE transaction;
--  * changes to the shopping list are checked against what the phone saw
--    (compare-and-set) and meal changes are serialised per household, so two
--    phones can't overwrite each other's amounts. A mismatch raises 40001 and
--    the app re-reads and tries again.
-- Both functions are SECURITY INVOKER: the caller's RLS policies apply as usual.

-- Rows a meal plan created (removed again when no plan needs them).
alter table public.shopping_items add column from_meal boolean not null default false;

-- Replaces added_item_ids (feature unreleased, table empty when this ran).
alter table public.meals_plan
  add column contributions jsonb not null default '[]'::jsonb
    check (jsonb_typeof(contributions) = 'array' and pg_column_size(contributions) < 65536);
alter table public.meals_plan drop column added_item_ids;

create function public.meals_apply(p_household uuid, p_ops jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  op jsonb;
  new_plan public.meals_plan;
begin
  if not (select private.is_member(p_household)) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;
  -- One meal-plan change at a time per household.
  perform pg_advisory_xact_lock(hashtextextended('meals:' || p_household::text, 0));

  for op in select * from jsonb_array_elements(coalesce(p_ops -> 'plan_deletes', '[]'::jsonb)) loop
    delete from public.meals_plan
     where id = (op ->> 'id')::uuid and household_id = p_household and contributions = op -> 'contributions';
    if not found then raise exception 'meal plan changed' using errcode = '40001'; end if;
  end loop;

  for op in select * from jsonb_array_elements(coalesce(p_ops -> 'item_deletes', '[]'::jsonb)) loop
    delete from public.shopping_items
     where id = (op ->> 'id')::uuid and household_id = p_household and not checked
       and quantity is not distinct from (op ->> 'quantity') and note is not distinct from (op ->> 'note');
    if not found then raise exception 'shopping list changed' using errcode = '40001'; end if;
  end loop;

  for op in select * from jsonb_array_elements(coalesce(p_ops -> 'item_updates', '[]'::jsonb)) loop
    update public.shopping_items
       set quantity = op -> 'set' ->> 'quantity', note = op -> 'set' ->> 'note', updated_at = now()
     where id = (op ->> 'id')::uuid and household_id = p_household and not checked
       and quantity is not distinct from (op -> 'expect' ->> 'quantity')
       and note is not distinct from (op -> 'expect' ->> 'note');
    if not found then raise exception 'shopping list changed' using errcode = '40001'; end if;
  end loop;

  insert into public.shopping_items (id, household_id, name, quantity, note, category_id, added_by, from_meal)
  select x.id, p_household, x.name, x.quantity, x.note, x.category_id, (select auth.uid()), true
    from jsonb_to_recordset(coalesce(p_ops -> 'item_inserts', '[]'::jsonb))
      as x(id uuid, name text, quantity text, note text, category_id uuid);

  if jsonb_typeof(p_ops -> 'plan_insert') = 'object' then
    insert into public.meals_plan (household_id, day, dish_id, contributions)
    values (
      p_household,
      (p_ops -> 'plan_insert' ->> 'day')::date,
      (p_ops -> 'plan_insert' ->> 'dish_id')::uuid,
      coalesce(p_ops -> 'plan_insert' -> 'contributions', '[]'::jsonb)
    )
    returning * into new_plan;
    update public.meals_dishes set use_count = use_count + 1
     where id = new_plan.dish_id and household_id = p_household;
  end if;

  if p_ops ? 'dish_delete' then
    delete from public.meals_dishes where id = (p_ops ->> 'dish_delete')::uuid and household_id = p_household;
  end if;

  return case when new_plan.id is null then null else to_jsonb(new_plan) end;
end;
$$;

-- Create or update a dish and replace its ingredients, all or nothing.
create function public.meals_save_dish(p_household uuid, p_id uuid, p_name text, p_ingredients jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not (select private.is_member(p_household)) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;
  update public.meals_dishes set name = p_name where id = p_id and household_id = p_household;
  if not found then
    insert into public.meals_dishes (id, household_id, name) values (p_id, p_household, p_name);
  end if;
  delete from public.meals_ingredients where dish_id = p_id and household_id = p_household;
  insert into public.meals_ingredients (household_id, dish_id, position, name, quantity, note)
  select p_household, p_id, (e.ord - 1)::integer, e.item ->> 'name', e.item ->> 'quantity', e.item ->> 'note'
    from jsonb_array_elements(coalesce(p_ingredients, '[]'::jsonb)) with ordinality as e(item, ord);
end;
$$;

revoke all on function public.meals_apply(uuid, jsonb) from public, anon;
revoke all on function public.meals_save_dish(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.meals_apply(uuid, jsonb) to authenticated;
grant execute on function public.meals_save_dish(uuid, uuid, text, jsonb) to authenticated;
