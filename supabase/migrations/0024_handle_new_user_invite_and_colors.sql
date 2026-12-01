-- Restores the invite-only sign-up check (0022/0023) that 0020_member_figure accidentally replaced: 0020 was applied
-- 15 minutes after 0023 and its `create or replace private.handle_new_user()` was written from the older version.
-- Public sign-ups are off in the dashboard, so nothing was exposed; this puts the defence in depth back.
-- One function now does both: (1) only invited users join, (2) they get the first colour nobody in the household
-- uses, under a per-household lock, and a colour clash in the same instant (members_household_color_key) falls back
-- to a colour derived from the user id instead of aborting the account creation (PR #24 follow-up).
-- Also (PR #23 review, owner-approved): invitations in private.allowed_emails are single-use (the trigger consumes the
-- row), and the rows 0022 backfilled for people who already have an account are removed, so a deleted account's
-- freed e-mail can't be used to rejoin.

delete from private.allowed_emails a
 where exists (select 1 from auth.users u where lower(btrim(u.email)) = a.email);

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
  allowed boolean := false;
  em text := lower(btrim(new.email));
  palette text[] := array['#3b82f6','#ef4444','#10b981','#f59e0b','#8b5cf6','#ec4899','#14b8a6','#f97316','#64748b'];
  pick text;
  dname text;
begin
  -- 1) Created by an admin in the app just now ("Tilføj person": admin-users logs before createUser)
  select true, l.household_id into allowed, hid
    from public.admin_log l
   where l.action = 'create' and l.target is null
     and lower(btrim(l.detail)) = em
     and l.at > now() - interval '10 minutes'
   order by l.at desc
   limit 1;

  -- 2) Otherwise: on the manual invite list (single-use: the invitation is consumed)
  if not coalesce(allowed, false) then
    delete from private.allowed_emails a
     where a.email = em
    returning true, a.household_id into allowed, hid;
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
