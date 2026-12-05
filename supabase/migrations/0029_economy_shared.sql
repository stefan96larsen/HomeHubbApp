-- Økonomi: the adults share every account (owner's go-ahead 5 Dec 2026). Each adult can see, add and change posts on
-- the joint account and on any family member's own account (e.g. write the other adult's phone bill), and move a post
-- to another account. Children still see nothing (economy is the admins' area).
--   * Read / delete: the household's admins see every post of the household; anyone still sees their own posts.
--   * Add / change: the same, and a post's account (owner_id) and payer (member_id) must be people of that household.

drop policy "adults read joint, people read their own" on public.economy_items;
drop policy "adults add joint, people add their own" on public.economy_items;
drop policy "adults edit joint, people edit their own" on public.economy_items;
drop policy "adults delete joint, people delete their own" on public.economy_items;

create policy "adults read every account, people read their own" on public.economy_items
  for select to authenticated
  using (
    (select private.is_admin(household_id))
    or (owner_id = (select auth.uid()) and (select private.is_member(household_id)))
  );

create policy "adults add to every account, people add their own" on public.economy_items
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      (select private.is_admin(household_id))
      or (owner_id = (select auth.uid()) and (select private.is_member(household_id)))
    )
    and (
      owner_id is null
      or exists (select 1 from public.members m where m.user_id = economy_items.owner_id and m.household_id = economy_items.household_id)
    )
    and (
      member_id is null
      or exists (select 1 from public.members m where m.user_id = economy_items.member_id and m.household_id = economy_items.household_id)
    )
  );

create policy "adults edit every account, people edit their own" on public.economy_items
  for update to authenticated
  using (
    (select private.is_admin(household_id))
    or (owner_id = (select auth.uid()) and (select private.is_member(household_id)))
  )
  with check (
    (
      (select private.is_admin(household_id))
      or (owner_id = (select auth.uid()) and (select private.is_member(household_id)))
    )
    and (
      owner_id is null
      or exists (select 1 from public.members m where m.user_id = economy_items.owner_id and m.household_id = economy_items.household_id)
    )
    and (
      member_id is null
      or exists (select 1 from public.members m where m.user_id = economy_items.member_id and m.household_id = economy_items.household_id)
    )
  );

create policy "adults delete on every account, people delete their own" on public.economy_items
  for delete to authenticated
  using (
    (select private.is_admin(household_id))
    or (owner_id = (select auth.uid()) and (select private.is_member(household_id)))
  );

-- A post can move to another account (owner_id); its family and author still never change.
grant update (owner_id) on public.economy_items to authenticated;
