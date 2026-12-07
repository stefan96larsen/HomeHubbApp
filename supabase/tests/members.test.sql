-- People and roles (CLAUDE.md → members): the app may change only display_name, color,
-- figure_sex and birth_year; colours are unique per family; an admin editing someone else is
-- logged; roles change only through admin-users; a family always keeps an admin.
begin;
select plan(10);

select is(
  tests.rows_as('a_child', format($$update public.members set display_name = 'Lille A' where user_id = %L$$, tests.id('a_child'))),
  1::bigint,
  'a member renames themself'
);
select throws_ok(
  tests.sql_as('a_child', format($$update public.members set role = 'admin' where user_id = %L$$, tests.id('a_child'))),
  '42501', null,
  'a member can''t make themself admin (no grant on role)'
);
select throws_ok(
  tests.sql_as('a_child', format($$update public.members set household_id = %L where user_id = %L$$, tests.id('hb'), tests.id('a_child'))),
  '42501', null,
  'a member can''t move to another family'
);
select is(
  tests.rows_as('a_child', format($$update public.members set display_name = 'Hacket' where user_id = %L$$, tests.id('a_admin'))),
  0::bigint,
  'a child can''t edit another person''s profile'
);
select is(
  tests.rows_as('a_admin', format($$update public.members set display_name = 'Barnet' where user_id = %L$$, tests.id('a_child'))),
  1::bigint,
  'an admin edits a family member''s profile'
);
select is(
  (select count(*)::int from public.admin_log where action = 'rename' and target = tests.id('a_child') and actor = tests.id('a_admin')),
  1,
  '… and that is written to the admin log'
);
select throws_ok(
  tests.sql_as('a_child', format($$update public.members set color = upper(%L) where user_id = %L$$,
         (select color from public.members where user_id = tests.id('a_admin')), tests.id('a_child'))),
  '23505', null,
  'two people in a family can''t share a colour (any case)'
);

-- even the server can't leave a family without an admin
select throws_ok(
  format($$update public.members set role = 'member' where user_id = %L$$, tests.id('a_admin')),
  'P0001', 'the household must keep an admin',
  'the last admin can''t be demoted'
);
select throws_ok(
  format($$delete from public.members where user_id = %L$$, tests.id('a_admin')),
  'P0001', 'the household must keep an admin',
  'the last admin can''t be removed'
);
update public.members set role = 'admin' where user_id = tests.id('a_child');
select lives_ok(
  format($$update public.members set role = 'member' where user_id = %L$$, tests.id('a_admin')),
  'with a second admin, the first can step down'
);

select * from finish();
rollback;
