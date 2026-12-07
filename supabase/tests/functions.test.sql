-- The functions the app calls (RPCs), receipt photos, anon and app owners.
begin;
select plan(12);

select throws_ok(
  tests.sql_as('a_admin', format($$select public.meals_apply(%L, '{}'::jsonb)$$, tests.id('hb'))),
  '42501', 'not a member of this household',
  'meals_apply refuses another family'
);
select throws_ok(
  tests.sql_as('a_admin', format($$select public.spending_set_default_card(%L, null)$$, tests.id('hb'))),
  '42501', 'not a member of this household',
  'spending_set_default_card refuses another family'
);
select throws_ok(
  tests.sql_as('a_admin', format($$select public.spending_set_default_card(%L, %L)$$,
         tests.id('ha'), (select id from public.payment_cards where household_id = tests.id('hb')))),
  'P0002', 'card not found',
  '… and another family''s card'
);
select is(
  (select count(*)::int from public.payment_cards where household_id = tests.id('hb') and is_default), 0,
  '… which stays untouched'
);

-- receipt photos: a folder per family
select lives_ok(
  tests.sql_as('a_admin', format($$insert into storage.objects (bucket_id, name) values ('receipt-photos', %L)$$,
         tests.id('ha') || '/x/1.jpg')),
  'a family stores a receipt photo in its own folder'
);
select throws_ok(
  tests.sql_as('a_admin', format($$insert into storage.objects (bucket_id, name) values ('receipt-photos', %L)$$,
         tests.id('hb') || '/x/1.jpg')),
  '42501', null,
  '… but not in another family''s'
);

-- anon: only the keep-alive
select lives_ok(tests.sql_as('anon', 'select public.ping()'), 'anon calls ping() (keep-alive)');
select throws_ok(tests.sql_as('anon', 'select 1 from public.members'), '42501', null, 'anon reads no table');

-- an app owner sees the owner log and the usage stats, but still not another family's data
select throws_ok(
  tests.sql_as('a_admin', 'select public.app_stats()'), '42501', 'only the app owner can see this',
  'app_stats() is for app owners only (it runs past RLS)'
);
insert into public.app_owners (user_id) values (tests.id('a_admin'));
select lives_ok(tests.sql_as('a_admin', 'select public.app_stats()'), 'an app owner reads app_stats()');
select is(tests.count_as('a_admin', 'select 1 from public.owner_log'), 2::bigint, 'an app owner reads the owner log');
select is(
  tests.count_as('a_admin', format('select 1 from public.shopping_items where household_id = %L', tests.id('hb'))),
  0::bigint,
  '… but another family''s data stays theirs'
);

select * from finish();
rollback;
