-- Opgaver: a task can have a description, a deadline and a person it is for (owner, 4 Dec 2026).
--   note        free text, shown in the task's sheet
--   due_on      the day it must be done by (a date, no time); the list shows the days left
--   assignee_id who does it; must be in the same household (checked by the policies below, like
--               economy_items.member_id), cleared when that account is deleted

alter table public.todo_items
  add column note        text check (note is null or char_length(note) <= 1000),
  add column due_on      date,
  add column assignee_id uuid references auth.users (id) on delete set null;
create index todo_items_assignee_idx on public.todo_items (assignee_id);

-- A foreign key bypasses RLS, so the person must be checked against the household here (see 0008).
drop policy "members add" on public.todo_items;
create policy "members add" on public.todo_items
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (select private.is_member(household_id))
    and (
      assignee_id is null
      or exists (select 1 from public.members m where m.user_id = todo_items.assignee_id and m.household_id = todo_items.household_id)
    )
  );

drop policy "members edit" on public.todo_items;
create policy "members edit" on public.todo_items
  for update to authenticated
  using ((select private.is_member(household_id)))
  with check (
    (select private.is_member(household_id))
    and (
      assignee_id is null
      or exists (select 1 from public.members m where m.user_id = todo_items.assignee_id and m.household_id = todo_items.household_id)
    )
  );

grant update (note, due_on, assignee_id) on public.todo_items to authenticated;
