-- Test-only: two made-up families with a row in every table, and helpers to act as one person.
-- Loaded once after the migrations (as supabase_admin, so RLS doesn't apply here); every
-- *.test.sql runs in its own transaction and rolls back, so tests can't disturb each other.
-- In a test: throws_ok(tests.sql_as('a_child', $$update …$$), …), tests.count_as('b_admin',
-- $$select …$$), tests.rows_as('a_admin', $$delete …$$); plain statements run as the table owner
-- (no RLS).
--
--   family A: tests.id('a_admin') (adult/admin), tests.id('a_child') (member)
--   family B: tests.id('b_admin')
--
-- A new table with a household_id must get rows here for both families: tests/households.test.sql
-- fails until it has them (that is how a new table is checked for leaks without writing a test).

create extension if not exists pgtap with schema extensions;

create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

create table tests.ids (key text primary key, id uuid not null);
grant select on tests.ids to anon, authenticated, service_role;
insert into tests.ids values
  ('ha', '0a000000-0000-4000-8000-000000000000'),
  ('hb', '0b000000-0000-4000-8000-000000000000'),
  ('a_admin', '0a000000-0000-4000-8000-0000000000a1'),
  ('a_child', '0a000000-0000-4000-8000-0000000000a2'),
  ('b_admin', '0b000000-0000-4000-8000-0000000000b1');

create function tests.id(k text) returns uuid
language sql stable set search_path = '' as $$ select id from tests.ids where key = k $$;

-- Act as a signed-in person (what PostgREST does with their token), as anon, or as the server key.
create function tests.login(uid uuid, aal text default 'aal1') returns void
language plpgsql set search_path = '' as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', aal)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function tests.login(k text) returns void
language sql set search_path = '' as $$ select tests.login(tests.id(k)) $$;

create function tests.anon() returns void
language plpgsql set search_path = '' as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

create function tests.service() returns void
language plpgsql set search_path = '' as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end $$;

create function tests.logout() returns void
language plpgsql set search_path = '' as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'none', true);
end $$;

-- Run one statement as someone: 'a_admin', 'a_child', 'b_admin', 'anon' or 'service' (server key).
-- The test itself stays the table owner, so pgTAP keeps working; an error leaves the role reset.
create function tests.become(who text) returns void
language plpgsql set search_path = '' as $$
begin
  case who
    when 'anon' then perform tests.anon();
    when 'service' then perform tests.service();
    else perform tests.login(tests.id(who));
  end case;
end $$;

create function tests.as(who text, q text) returns void
language plpgsql set search_path = '' as $$
begin
  perform tests.become(who);
  execute q;
  perform tests.logout();
end $$;

-- How many rows `q` (a select) returns for them.
create function tests.count_as(who text, q text) returns bigint
language plpgsql set search_path = '' as $$
declare n bigint;
begin
  perform tests.become(who);
  execute format('select count(*) from (%s) x', q) into n;
  perform tests.logout();
  return n;
end $$;

-- How many rows `q` (an update or delete, without RETURNING) changes for them.
create function tests.rows_as(who text, q text) returns bigint
language plpgsql set search_path = '' as $$
declare n bigint;
begin
  perform tests.become(who);
  execute q;
  get diagnostics n = row_count;
  perform tests.logout();
  return n;
end $$;

-- The statement that runs `q` as them, for pgTAP's throws_ok / lives_ok.
create function tests.sql_as(who text, q text) returns text
language sql immutable set search_path = '' as $$ select format('select tests.as(%L, %L)', who, q) $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Tables with a household_id that a family's own members can't see, and who can.
create table tests.not_family_readable (tbl regclass primary key, why text not null);
grant select on tests.not_family_readable to anon, authenticated, service_role;
insert into tests.not_family_readable values
  ('public.owner_log', 'app owners only (they act across families)'),
  ('private.allowed_emails', 'server only: invitations');

do $$
declare
  fam record;
  acc uuid;
  acc2 uuid;
  dish uuid;
  receipt uuid;
  card uuid;
  store uuid;
  cat uuid;
begin
  for fam in
    select tests.id('ha') hid, 'A' tag, tests.id('a_admin') admin
    union all
    select tests.id('hb'), 'B', tests.id('b_admin')
  loop
    insert into public.households (id, name) values (fam.hid, 'Familie ' || fam.tag);

    -- People join through the real sign-up trigger (private.handle_new_user) via an invitation.
    insert into private.allowed_emails (email, household_id) values (lower(fam.tag) || '-admin@example.test', fam.hid);
    insert into auth.users (id, email, aud, role, raw_user_meta_data, raw_app_meta_data)
    values (fam.admin, lower(fam.tag) || '-admin@example.test', 'authenticated', 'authenticated',
            jsonb_build_object('name', 'Voksen ' || fam.tag), '{}');
    update public.members set role = 'admin' where user_id = fam.admin;

    insert into public.categories (id, household_id, name) values (gen_random_uuid(), fam.hid, 'Frugt') returning id into cat;
    insert into public.stores (id, household_id, name) values (gen_random_uuid(), fam.hid, 'Butik ' || fam.tag) returning id into store;
    insert into public.payment_cards (id, household_id, name) values (gen_random_uuid(), fam.hid, 'Kort ' || fam.tag) returning id into card;
    insert into public.favorites (household_id, name) values (fam.hid, 'Mælk');
    insert into public.item_defaults (household_id, name_key, quantity) values (fam.hid, 'mælk', '2 l');
    insert into public.item_history (household_id, name_key, name, category_id) values (fam.hid, 'æbler', 'Æbler', cat);
    insert into public.shopping_items (household_id, name, category_id, store_id, added_by)
    values (fam.hid, 'Æbler', cat, store, fam.admin);

    insert into public.meals_dishes (id, household_id, name) values (gen_random_uuid(), fam.hid, 'Lasagne') returning id into dish;
    insert into public.meals_ingredients (household_id, dish_id, name) values (fam.hid, dish, 'Pasta');
    insert into public.meals_plan (household_id, day, dish_id) values (fam.hid, date '2026-12-07', dish);
    insert into public.meals_staples (household_id, name_key) values (fam.hid, 'salt');

    insert into public.spending_receipts (id, household_id, bought_on, total_ore, store_id, card_id, scanned_by, photo_paths)
    values (gen_random_uuid(), fam.hid, date '2026-12-01', 4200, store, card, fam.admin, '{}')
    returning id into receipt;
    insert into public.spending_lines (household_id, receipt_id, name, amount_ore, category_id)
    values (fam.hid, receipt, 'Æbler', 4200, cat);
    insert into storage.objects (bucket_id, name, owner)
    values ('receipt-photos', fam.hid || '/' || receipt || '/1.jpg', fam.admin);

    insert into public.economy_accounts (id, household_id, name, created_by)
    values (gen_random_uuid(), fam.hid, 'Fælles', fam.admin) returning id into acc;
    insert into public.economy_accounts (id, household_id, name, owner_id, created_by)
    values (gen_random_uuid(), fam.hid, 'Opsparing', fam.admin, fam.admin) returning id into acc2;
    insert into public.economy_items (household_id, kind, name, amount, every, start_on, account_id, created_by)
    values (fam.hid, 'expense', 'Husleje', 900000, 'month', date '2026-01-01', acc, fam.admin);
    insert into public.economy_items (household_id, kind, name, amount, every, start_on, account_id, to_account_id, created_by)
    values (fam.hid, 'transfer', 'Opsparing', 100000, 'month', date '2026-01-01', acc, acc2, fam.admin);

    insert into public.todo_items (household_id, name, created_by, assignee_id)
    values (fam.hid, 'Skift pære', fam.admin, fam.admin);

    insert into public.admin_log (household_id, actor, action, target, detail)
    values (fam.hid, fam.admin, 'rename', fam.admin, 'seed');
    insert into public.owner_log (actor, action, household_id, detail)
    values (fam.admin, 'seed', fam.hid, 'seed');
    insert into private.allowed_emails (email, household_id) values (lower(fam.tag) || '-pending@example.test', fam.hid);
  end loop;

  -- A child in family A (a plain member).
  insert into private.allowed_emails (email, household_id) values ('a-child@example.test', tests.id('ha'));
  insert into auth.users (id, email, aud, role, raw_user_meta_data, raw_app_meta_data)
  values (tests.id('a_child'), 'a-child@example.test', 'authenticated', 'authenticated', '{"name":"Barn A"}', '{}');
end $$;
