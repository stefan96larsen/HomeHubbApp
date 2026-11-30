-- Admin, round 2 (review of PR #13):
--  * the family always keeps an admin, enforced in the database under a per-household lock
--    (two admins demoting/removing each other at the same moment can't both succeed);
--  * renames of someone else are written to admin_log in the same transaction;
--  * admin_log.detail fits any accepted e-mail (254 chars);
--  * removing a member first hands their receipt photos to the admin (Supabase won't delete
--    a user who still owns Storage objects), via a function only the server key may call.

-- 1. Always one admin.
create function private.keep_an_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role <> 'admin' or (tg_op = 'UPDATE' and new.role = 'admin') then
    return coalesce(new, old);
  end if;
  -- The whole household is being deleted: nothing to protect.
  if not exists (select 1 from public.households h where h.id = old.household_id) then
    return coalesce(new, old);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('admins:' || old.household_id::text, 0));
  if not exists (
    select 1 from public.members m
    where m.household_id = old.household_id and m.role = 'admin' and m.user_id <> old.user_id
  ) then
    raise exception 'the household must keep an admin' using errcode = 'P0001', hint = 'last_admin';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.keep_an_admin() from public, anon, authenticated;

create trigger members_keep_an_admin
  before update of role or delete on public.members
  for each row execute function private.keep_an_admin();

-- 2. Log renames / colour changes made by someone else (an admin) in the same transaction.
create function private.log_profile_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
begin
  if actor is null or actor = new.user_id then
    return new; -- own profile, or the server (which logs its own actions)
  end if;
  if new.display_name is distinct from old.display_name then
    insert into public.admin_log (household_id, actor, action, target, detail)
    values (new.household_id, actor, 'rename', new.user_id, left(old.display_name || ' -> ' || new.display_name, 300));
  end if;
  if new.color is distinct from old.color then
    insert into public.admin_log (household_id, actor, action, target, detail)
    values (new.household_id, actor, 'set_color', new.user_id, new.color);
  end if;
  return new;
end;
$$;
revoke all on function private.log_profile_edit() from public, anon, authenticated;

create trigger members_log_profile_edit
  after update of display_name, color on public.members
  for each row execute function private.log_profile_edit();

-- 3. Room for a full e-mail address in the log.
alter table public.admin_log drop constraint admin_log_detail_check;
alter table public.admin_log add constraint admin_log_detail_check check (char_length(detail) <= 300);

-- 4. Hand a leaving member's receipt photos to someone who stays (server key only).
create function public.admin_reassign_photos(p_from uuid, p_to uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  with moved as (
    update storage.objects
       set owner = p_to, owner_id = p_to::text
     where bucket_id = 'receipt-photos' and (owner = p_from or owner_id = p_from::text)
    returning 1
  )
  select count(*)::integer from moved;
$$;
revoke all on function public.admin_reassign_photos(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_reassign_photos(uuid, uuid) to service_role;
