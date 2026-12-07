-- Sign-up is invite-only (CLAUDE.md → Security invariants): private.handle_new_user lets a new
-- account in only with a fresh `create` row in admin_log (written by admin-users) or a single-use
-- invitation in private.allowed_emails, and puts it in that row's family.
begin;
select plan(9);

-- what GoTrue does when someone signs up
create function pg_temp.sign_up(uid uuid, email text) returns void language sql as $$
  insert into auth.users (id, email, aud, role, raw_user_meta_data, raw_app_meta_data)
  values (uid, email, 'authenticated', 'authenticated', '{}', '{}');
$$;

select throws_ok(
  $$select pg_temp.sign_up(gen_random_uuid(), 'stranger@example.test')$$,
  'P0001', 'Signup is invite-only',
  'an e-mail nobody invited can''t sign up'
);

-- invitation in private.allowed_emails
select lives_ok(
  $$select pg_temp.sign_up('0b000000-0000-4000-8000-0000000000b2', 'B-Pending@Example.test')$$,
  'an invited e-mail signs up (any case)'
);
select is(
  (select household_id from public.members where user_id = '0b000000-0000-4000-8000-0000000000b2'),
  tests.id('hb'),
  '… and joins the family that invited it'
);
select is(
  (select count(*)::int from private.allowed_emails where email = 'b-pending@example.test'), 0,
  '… and the invitation is used up'
);
select isnt(
  (select color from public.members where user_id = '0b000000-0000-4000-8000-0000000000b2'),
  (select color from public.members where user_id = tests.id('b_admin')),
  '… with a colour nobody in the family has'
);

-- admin-users writes the audit row first, then creates the account (service role)
select lives_ok(
  tests.sql_as('service', format($$insert into public.admin_log (household_id, actor, action, detail) values (%L, %L, 'create', 'new-adult@example.test')$$,
         tests.id('ha'), tests.id('a_admin'))),
  'the server key writes a create row to the admin log'
);
select lives_ok(
  $$select pg_temp.sign_up('0a000000-0000-4000-8000-0000000000a3', 'new-adult@example.test')$$,
  'an account the admin just created signs up'
);
select is(
  (select household_id from public.members where user_id = '0a000000-0000-4000-8000-0000000000a3'),
  tests.id('ha'),
  '… into the admin''s family'
);

-- an old create row (over 10 minutes) no longer lets anyone in
insert into public.admin_log (household_id, actor, action, detail, at)
values (tests.id('ha'), tests.id('a_admin'), 'create', 'late@example.test', now() - interval '11 minutes');
select throws_ok(
  $$select pg_temp.sign_up(gen_random_uuid(), 'late@example.test')$$,
  'P0001', 'Signup is invite-only',
  'a create row older than 10 minutes doesn''t let anyone in'
);

select * from finish();
rollback;
