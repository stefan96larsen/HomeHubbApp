-- Madplan, round 4 (third review of PR #7):
-- A row's "meal life" is now a tag on the row itself instead of the bought-trigger
-- editing meals_plan. The old trigger locked the shopping row and then plan rows,
-- while meals_apply locks plan rows and then shopping rows: a tick-off during a
-- plan change could deadlock. Now the trigger only touches the row being updated.
-- Contributions carry the tag they were made under (+ the ingredient's name key);
-- a row that was bought (tag cleared) or renamed is no longer theirs.

alter table public.shopping_items add column meal_tag uuid;

create or replace function private.shopping_item_bought()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.checked and not old.checked then
    new.from_meal := false;
    new.meal_tag := null;
  end if;
  return new;
end;
$$;

create or replace function public.meals_apply(p_household uuid, p_ops jsonb)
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
       and name = (op ->> 'name')
       and quantity is not distinct from (op ->> 'quantity') and note is not distinct from (op ->> 'note');
    if not found then raise exception 'shopping list changed' using errcode = '40001'; end if;
  end loop;

  for op in select * from jsonb_array_elements(coalesce(p_ops -> 'item_updates', '[]'::jsonb)) loop
    update public.shopping_items
       set quantity = op -> 'set' ->> 'quantity',
           note = op -> 'set' ->> 'note',
           meal_tag = (op -> 'set' ->> 'meal_tag')::uuid,
           updated_at = now()
     where id = (op ->> 'id')::uuid and household_id = p_household and not checked
       and name = (op -> 'expect' ->> 'name')
       and quantity is not distinct from (op -> 'expect' ->> 'quantity')
       and note is not distinct from (op -> 'expect' ->> 'note');
    if not found then raise exception 'shopping list changed' using errcode = '40001'; end if;
  end loop;

  -- New rows only for ingredients that are still not on the list.
  if exists (
    select 1
      from jsonb_to_recordset(coalesce(p_ops -> 'item_inserts', '[]'::jsonb)) as x(name text)
      join public.shopping_items s
        on s.household_id = p_household and not s.checked and lower(btrim(s.name)) = lower(btrim(x.name))
  ) then
    raise exception 'shopping list changed' using errcode = '40001';
  end if;

  insert into public.shopping_items (id, household_id, name, quantity, note, category_id, added_by, from_meal, meal_tag)
  select x.id, p_household, x.name, x.quantity, x.note, x.category_id, (select auth.uid()), true, x.meal_tag
    from jsonb_to_recordset(coalesce(p_ops -> 'item_inserts', '[]'::jsonb))
      as x(id uuid, name text, quantity text, note text, category_id uuid, meal_tag uuid);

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
    -- Every plan with this dish must have been cleaned up above (else its groceries would be orphaned).
    if exists (select 1 from public.meals_plan where dish_id = (p_ops ->> 'dish_delete')::uuid and household_id = p_household) then
      raise exception 'meal plan changed' using errcode = '40001';
    end if;
    delete from public.meals_dishes where id = (p_ops ->> 'dish_delete')::uuid and household_id = p_household;
  end if;

  return case when new_plan.id is null then null else to_jsonb(new_plan) end;
end;
$$;
