-- Review fix for 0007: foreign keys bypass RLS, so a member who knew another
-- household's store or category id could reference it. The write policies now
-- also require store_id / category_id (when set) to belong to the row's household.

drop policy "members add receipts" on public.spending_receipts;
drop policy "members edit receipts" on public.spending_receipts;
create policy "members add receipts" on public.spending_receipts
  for insert to authenticated with check (
    (select private.is_member(household_id))
    and (store_id is null or exists (select 1 from public.stores s where s.id = store_id and s.household_id = spending_receipts.household_id))
  );
create policy "members edit receipts" on public.spending_receipts
  for update to authenticated using ((select private.is_member(household_id))) with check (
    (select private.is_member(household_id))
    and (store_id is null or exists (select 1 from public.stores s where s.id = store_id and s.household_id = spending_receipts.household_id))
  );

drop policy "members add lines" on public.spending_lines;
drop policy "members edit lines" on public.spending_lines;
create policy "members add lines" on public.spending_lines
  for insert to authenticated with check (
    (select private.is_member(household_id))
    and exists (select 1 from public.spending_receipts r where r.id = receipt_id and r.household_id = spending_lines.household_id)
    and (category_id is null or exists (select 1 from public.categories c where c.id = category_id and c.household_id = spending_lines.household_id))
  );
create policy "members edit lines" on public.spending_lines
  for update to authenticated using ((select private.is_member(household_id))) with check (
    (select private.is_member(household_id))
    and exists (select 1 from public.spending_receipts r where r.id = receipt_id and r.household_id = spending_lines.household_id)
    and (category_id is null or exists (select 1 from public.categories c where c.id = category_id and c.household_id = spending_lines.household_id))
  );
