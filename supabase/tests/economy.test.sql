-- Økonomi (CLAUDE.md → Data invariants): only the family's admins (the adults) see and change
-- accounts and posts; an account with posts can't be deleted; a post stays on its family's accounts.
begin;
select plan(7);

select is(tests.count_as('a_admin', 'select 1 from public.economy_accounts'), 2::bigint, 'an adult sees every account in the family');
select is(tests.count_as('a_admin', 'select 1 from public.economy_items'), 2::bigint, 'an adult sees every post');
select is(tests.count_as('a_child', 'select 1 from public.economy_accounts'), 0::bigint, 'a child sees no accounts');
select is(tests.count_as('a_child', 'select 1 from public.economy_items'), 0::bigint, 'a child sees no shared posts');
select throws_ok(
  tests.sql_as('a_child', format($$insert into public.economy_accounts (household_id, name) values (%L, 'Lommepenge')$$, tests.id('ha'))),
  '42501', null,
  'a child can''t make an account'
);
select throws_ok(
  tests.sql_as('a_admin', format($$delete from public.economy_accounts where household_id = %L and name = 'Fælles'$$, tests.id('ha'))),
  '23503', null,
  'an account with posts can''t be deleted'
);
-- a post in family A on one of family B's accounts (the composite foreign key refuses it)
select throws_ok(
  format(
    $$insert into public.economy_items (household_id, kind, name, amount, every, start_on, account_id)
      values (%L, 'expense', 'Snyd', 100, 'once', current_date, %L)$$,
    tests.id('ha'), (select id from public.economy_accounts where household_id = tests.id('hb') limit 1)
  ),
  '23503', null,
  'a post can''t sit on another family''s account'
);

select * from finish();
rollback;
