-- Applied 30 Nov 2026 as `signup_allow_admin_created_users`.
-- 0021 also blocked "Tilføj person" in the app. The admin-users Edge Function writes a 'create' row to admin_log
-- (only service_role can insert) BEFORE auth.admin.createUser, so a fresh row with the same e-mail proves an admin
-- is behind the new user and names the household. Stale rows (> 10 min) don't count.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  hid uuid;
  allowed boolean := false;
  em text := lower(btrim(new.email));
  palette text[] := array['#3b82f6','#ef4444','#10b981','#f59e0b','#8b5cf6','#ec4899','#14b8a6','#f97316'];
  n integer;
  dname text;
begin
  -- 1) Created by an admin in the app just now
  select true, l.household_id into allowed, hid
    from public.admin_log l
   where l.action = 'create' and l.target is null
     and lower(btrim(l.detail)) = em
     and l.at > now() - interval '10 minutes'
   order by l.at desc
   limit 1;

  -- 2) Otherwise: on the manual invite list
  if not coalesce(allowed, false) then
    select true, a.household_id into allowed, hid
      from private.allowed_emails a
     where a.email = em;
  end if;

  if not coalesce(allowed, false) then
    raise exception 'Signup is invite-only' using errcode = 'P0001', hint = 'not_invited';
  end if;

  if hid is null then
    select id into hid from public.households order by created_at limit 1;
  end if;
  if hid is null then
    insert into public.households (name) values ('Our home') returning id into hid;
  end if;

  select count(*) into n from public.members where household_id = hid;

  dname := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    initcap(split_part(coalesce(new.email, 'member'), '@', 1))
  );

  insert into public.members (user_id, household_id, display_name, color)
  values (new.id, hid, left(dname, 40), palette[(n % array_length(palette, 1)) + 1])
  on conflict (user_id) do nothing;

  return new;
end;
$$;
