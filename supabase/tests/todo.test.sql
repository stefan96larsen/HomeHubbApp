-- Opgaver (CLAUDE.md → Data invariants): every member, children too, adds and ticks off tasks;
-- the assignee must be in the same family; created_by is the person adding it.
begin;
select plan(5);

select lives_ok(
  tests.sql_as('a_child', format($$insert into public.todo_items (household_id, name, created_by, assignee_id) values (%L, 'Rydde op', %L, %L)$$,
         tests.id('ha'), tests.id('a_child'), tests.id('a_admin'))),
  'a child adds a task for someone in the family'
);
select is(
  tests.rows_as('a_child', format($$update public.todo_items set done = true, done_at = now() where household_id = %L and name = 'Skift pære'$$, tests.id('ha'))),
  1::bigint,
  'a child ticks off a task'
);
select throws_ok(
  tests.sql_as('a_child', format($$insert into public.todo_items (household_id, name, created_by, assignee_id) values (%L, 'Snyd', %L, %L)$$,
         tests.id('ha'), tests.id('a_child'), tests.id('b_admin'))),
  '42501', null,
  'a task can''t be given to someone in another family'
);
select throws_ok(
  tests.sql_as('a_child', format($$update public.todo_items set assignee_id = %L where household_id = %L$$,
         tests.id('b_admin'), tests.id('ha'))),
  '42501', null,
  '… nor moved to them later'
);
select throws_ok(
  tests.sql_as('a_child', format($$insert into public.todo_items (household_id, name, created_by) values (%L, 'Snyd', %L)$$,
         tests.id('ha'), tests.id('a_admin'))),
  '42501', null,
  'a task can''t be added in someone else''s name'
);

select * from finish();
rollback;
