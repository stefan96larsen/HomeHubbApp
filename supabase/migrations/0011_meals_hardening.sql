-- Madplan, round 3 (second review of PR #7):
--  * compare-and-set also checks the item name (a renamed row is not the same demand);
--  * an inserted ingredient that meanwhile appeared on the list (another phone) is a
--    conflict, so the retry merges into it instead of adding a duplicate;
--  * deleting a dish is a conflict while any plan still uses it (the retry cleans it up);
--  * buying a row ends its meal-plan life: plans stop counting on it and it is no
--    longer "from_meal", so re-adding it later can't be undone by removing an old plan;
--  * dish changes are sent over Realtime.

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
       set quantity = op -> 'set' ->> 'quantity', note = op -> 'set' ->> 'note', updated_at = now()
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
    -- Every plan with this dish must have been cleaned up above (else its groceries would be orphaned).
    if exists (select 1 from public.meals_plan where dish_id = (p_ops ->> 'dish_delete')::uuid and household_id = p_household) then
      raise exception 'meal plan changed' using errcode = '40001';
    end if;
    delete from public.meals_dishes where id = (p_ops ->> 'dish_delete')::uuid and household_id = p_household;
  end if;

  return case when new_plan.id is null then null else to_jsonb(new_plan) end;
end;
$$;

-- Buying a row ends its meal-plan life (runs as the member who ticks it off; RLS applies).
create function private.shopping_item_bought()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.checked and not old.checked then
    new.from_meal := false;
    update public.meals_plan p
       set contributions = coalesce(
             (select jsonb_agg(c) from jsonb_array_elements(p.contributions) c where c ->> 'id' <> new.id::text),
             '[]'::jsonb)
     where p.household_id = new.household_id
       and p.contributions @> jsonb_build_array(jsonb_build_object('id', new.id::text));
  end if;
  return new;
end;
$$;

create trigger shopping_item_bought
  before update of checked on public.shopping_items
  for each row execute function private.shopping_item_bought();

revoke all on function private.shopping_item_bought() from public, anon;

alter publication supabase_realtime add table public.meals_dishes;
