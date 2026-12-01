-- Several families (owner's decisions 1 Dec 2026, plan in docs/FAMILIES-PLAN.md).
-- The app owner creates and deletes families from the app; each family also has its own admin(s), who manage their
-- own people as before. The owner sees other families' names, people and logins only, never their data: every data
-- table stays scoped by private.is_member(household_id), and the owner is not a member of other families.
--
--  1. public.app_owners: who may manage all families (the admin-users function checks it; the app reads its own row
--     to show Settings -> Familier).
--  2. public.owner_log: what the owner did. Unlike admin_log it has no foreign key to households, so the entry for
--     deleting a family survives the deletion.
--  3. public.admin_create_household(name): a new family with the standard categories and store layouts.
--     public.admin_delete_household(id): deletes a family and (by cascade) all its data. Server key only.
--  4. private.handle_new_user: a new account must name its family (no more "first household" fallback, which would
--     put anyone without a family into the owner's), and the admin path also consumes a matching invitation
--     (open item from PR #27).

-- 1. App owners ---------------------------------------------------------------------------------------------------
create table public.app_owners (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  added_at  timestamptz not null default now()
);
alter table public.app_owners enable row level security;
create policy "owners see their own row" on public.app_owners
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.app_owners from anon, authenticated;
grant select on public.app_owners to authenticated;
grant select on public.app_owners to service_role;

-- The owner (the same account 0016 made the first admin).
insert into public.app_owners (user_id)
select u.id from auth.users u where u.id = '23c4600a-4ec6-4fb2-a431-a79738ec67c7'
on conflict (user_id) do nothing;

create function private.is_app_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_owners o where o.user_id = (select auth.uid()));
$$;
revoke all on function private.is_app_owner() from public, anon;
grant execute on function private.is_app_owner() to authenticated;

-- 2. Owner log ----------------------------------------------------------------------------------------------------
create table public.owner_log (
  id            bigint generated always as identity primary key,
  actor         uuid references auth.users (id) on delete set null,
  action        text not null check (char_length(action) <= 40),
  household_id  uuid,
  target        uuid,
  detail        text check (char_length(detail) <= 300),
  at            timestamptz not null default now()
);
alter table public.owner_log enable row level security;
create policy "owners read the owner log" on public.owner_log
  for select to authenticated using ((select private.is_app_owner()));
revoke all on public.owner_log from anon, authenticated;
grant select on public.owner_log to authenticated;
grant select, insert on public.owner_log to service_role;
grant update (action, household_id, target) on public.owner_log to service_role;

-- The function lists families and their members' admin rows.
grant select on public.households to service_role;

-- 3. Create and delete a family -----------------------------------------------------------------------------------
create function public.admin_create_household(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
begin
  insert into public.households (name) values (btrim(p_name)) returning id into hid;

  insert into public.categories (household_id, name, emoji, sort_order)
  select hid, c.name, c.emoji, c.sort_order
  from (values
    ('Frugt & grønt',             '🥦', 10),
    ('Brød & bagværk',            '🥖', 20),
    ('Kød & fisk',                '🥩', 30),
    ('Pålæg & færdigretter',      '🥪', 40),
    ('Mejeri & æg',               '🥛', 50),
    ('Ost',                       '🧀', 60),
    ('Pasta, ris & konserves',    '🥫', 70),
    ('Morgenmad & bagning',       '🥣', 80),
    ('Krydderier, olie & saucer', '🧂', 90),
    ('Snacks & slik',             '🍫', 100),
    ('Drikkevarer',               '🥤', 110),
    ('Frost',                     '🧊', 120),
    ('Husholdning & rengøring',   '🧽', 130),
    ('Personlig pleje',           '🧴', 140),
    ('Baby & kæledyr',            '🍼', 150),
    ('Andet',                     '🛒', 160)
  ) as c(name, emoji, sort_order);

  -- The four shops with the walking orders tuned in the first family (1 Dec 2026).
  insert into public.stores (household_id, name, sort_order, tjek_dealer_id, category_order)
  select hid, l.name, l.sort_order, l.dealer,
         array(
           select c.id from public.categories c
            where c.household_id = hid and c.name = any (l.cats)
            order by array_position(l.cats, c.name)
         )
  from (values
    ('Netto', 10, '9ba51', array['Frugt & grønt','Brød & bagværk','Morgenmad & bagning','Kød & fisk','Pasta, ris & konserves','Krydderier, olie & saucer','Pålæg & færdigretter','Frost','Ost','Mejeri & æg','Husholdning & rengøring','Personlig pleje','Drikkevarer','Snacks & slik','Baby & kæledyr','Andet']),
    ('Meny', 20, '267e1m', array['Frugt & grønt','Brød & bagværk','Kød & fisk','Pålæg & færdigretter','Ost','Mejeri & æg','Pasta, ris & konserves','Krydderier, olie & saucer','Morgenmad & bagning','Drikkevarer','Snacks & slik','Frost','Husholdning & rengøring','Personlig pleje','Baby & kæledyr','Andet']),
    ('Rema 1000', 30, '11deC', array['Frugt & grønt','Brød & bagværk','Pasta, ris & konserves','Krydderier, olie & saucer','Morgenmad & bagning','Kød & fisk','Pålæg & færdigretter','Mejeri & æg','Ost','Frost','Drikkevarer','Snacks & slik','Husholdning & rengøring','Personlig pleje','Baby & kæledyr','Andet']),
    ('365discount', 40, 'DWZE1w', array['Frugt & grønt','Brød & bagværk','Mejeri & æg','Ost','Pålæg & færdigretter','Kød & fisk','Pasta, ris & konserves','Morgenmad & bagning','Krydderier, olie & saucer','Frost','Drikkevarer','Snacks & slik','Husholdning & rengøring','Personlig pleje','Baby & kæledyr','Andet'])
  ) as l(name, sort_order, dealer, cats);

  return hid;
end;
$$;
revoke all on function public.admin_create_household(text) from public, anon, authenticated;
grant execute on function public.admin_create_household(text) to service_role;

-- Deletes a family and everything in it (members, lists, meals, receipts, cards, its admin_log). The caller
-- (admin-users) blocks logins and removes receipt photos first, and deletes the accounts afterwards.
-- A family that an app owner belongs to can't be deleted this way.
create function public.admin_delete_household(p_household uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.members m join public.app_owners o on o.user_id = m.user_id
     where m.household_id = p_household
  ) then
    raise exception 'an app owner belongs to this household' using errcode = 'P0001', hint = 'owner_household';
  end if;
  delete from public.households where id = p_household;
  return found;
end;
$$;
revoke all on function public.admin_delete_household(uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_household(uuid) to service_role;

-- 4. Sign-up: a family is required --------------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
  invited uuid;
  allowed boolean := false;
  em text := lower(btrim(new.email));
  palette text[] := array['#3b82f6','#ef4444','#10b981','#f59e0b','#8b5cf6','#ec4899','#14b8a6','#f97316','#64748b'];
  pick text;
  dname text;
begin
  -- 1) Created by an admin or the owner in the app just now (admin-users logs, in the target family, before
  --    createUser).
  select true, l.household_id into allowed, hid
    from public.admin_log l
   where l.action = 'create' and l.target is null
     and lower(btrim(l.detail)) = em
     and l.at > now() - interval '10 minutes'
   order by l.at desc
   limit 1;

  -- 2) The manual invite list (single-use). Consumed on either path, so a stale invitation can't be reused later.
  delete from private.allowed_emails a
   where a.email = em
  returning a.household_id into invited;
  if not coalesce(allowed, false) and found then
    allowed := true;
    hid := invited;
  end if;

  if not coalesce(allowed, false) then
    raise exception 'Signup is invite-only' using errcode = 'P0001', hint = 'not_invited';
  end if;
  -- No family named: refuse rather than guess (guessing used to mean the first family).
  if hid is null or not exists (select 1 from public.households h where h.id = hid) then
    raise exception 'Signup needs a household' using errcode = 'P0001', hint = 'no_household';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('member-colors:' || hid::text, 0));

  select c into pick
    from unnest(palette) with ordinality as p(c, i)
   where not exists (select 1 from public.members m where m.household_id = hid and lower(m.color) = p.c)
   order by i
   limit 1;
  pick := coalesce(pick, '#' || substr(md5(new.id::text), 1, 6));

  dname := left(coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    initcap(split_part(coalesce(new.email, 'member'), '@', 1))
  ), 40);

  begin
    insert into public.members (user_id, household_id, display_name, color)
    values (new.id, hid, dname, pick)
    on conflict (user_id) do nothing;
  exception when unique_violation then
    -- Someone took that colour in Settings at the same instant: use the user's own derived colour.
    insert into public.members (user_id, household_id, display_name, color)
    values (new.id, hid, dname, '#' || substr(md5(new.id::text), 1, 6))
    on conflict (user_id) do nothing;
  end;

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;
