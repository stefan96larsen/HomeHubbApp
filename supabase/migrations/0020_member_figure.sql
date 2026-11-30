-- Homie phase 3 (owner's decisions 30 Nov 2026): each member picks a toast figure from gender + birth
-- year (the birth year is stored, not the age, so the figure grows up by itself), and a colour belongs to
-- one person only, because the colour is what tells the toasts apart in the shopping list.

alter table public.members
  add column figure_sex text check (figure_sex in ('mand', 'kvinde', 'andet')),
  add column birth_year smallint check (birth_year between 1900 and 2100);

-- Same column grant as display_name/color (0016). RLS lets members edit their own row and admins any row
-- in their household; an admin's edit of someone else's figure is logged below, like renames.
grant update (figure_sex, birth_year) on public.members to authenticated;

-- One colour per person in a household. Older app versions allowed duplicates: before the rule, give every
-- later duplicate (by created_at) the first free palette colour, so this migration can't fail on old data.
do $$
declare
  palette text[] := array['#3b82f6','#ef4444','#10b981','#f59e0b','#8b5cf6','#ec4899','#14b8a6','#f97316','#64748b'];
  dup record;
  pick text;
begin
  for dup in
    select m.user_id, m.household_id
    from public.members m
    where exists (
      select 1 from public.members o
      where o.household_id = m.household_id and lower(o.color) = lower(m.color)
        and (o.created_at, o.user_id) < (m.created_at, m.user_id)
    )
    order by m.created_at
  loop
    select c into pick
    from unnest(palette) with ordinality as p(c, i)
    where not exists (select 1 from public.members x where x.household_id = dup.household_id and lower(x.color) = p.c)
    order by i
    limit 1;
    update public.members
       set color = coalesce(pick, '#' || substr(md5(dup.user_id::text), 1, 6))
     where user_id = dup.user_id;
  end loop;
end;
$$;

create unique index members_household_color_key on public.members (household_id, lower(color));

-- New members get the first colour nobody in the household uses (palette = MEMBER_COLORS in the app).
-- A per-household lock keeps two sign-ups at the same moment from picking the same colour.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
  palette text[] := array['#3b82f6','#ef4444','#10b981','#f59e0b','#8b5cf6','#ec4899','#14b8a6','#f97316','#64748b'];
  pick text;
  dname text;
begin
  select id into hid from public.households order by created_at limit 1;
  if hid is null then
    insert into public.households (name) values ('Our home') returning id into hid;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('member-colors:' || hid::text, 0));

  select c into pick
  from unnest(palette) with ordinality as p(c, i)
  where not exists (select 1 from public.members m where m.household_id = hid and lower(m.color) = p.c)
  order by i
  limit 1;
  -- More people than palette colours: a colour derived from the user id.
  pick := coalesce(pick, '#' || substr(md5(new.id::text), 1, 6));

  dname := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    initcap(split_part(coalesce(new.email, 'member'), '@', 1))
  );

  insert into public.members (user_id, household_id, display_name, color)
  values (new.id, hid, left(dname, 40), pick)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

-- Log figure changes made by someone else (an admin), like renames and colour changes (0017).
create or replace function private.log_profile_edit()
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
  if new.figure_sex is distinct from old.figure_sex or new.birth_year is distinct from old.birth_year then
    insert into public.admin_log (household_id, actor, action, target, detail)
    values (new.household_id, actor, 'set_figure', new.user_id,
            coalesce(new.figure_sex, '-') || ' ' || coalesce(new.birth_year::text, '-'));
  end if;
  return new;
end;
$$;
revoke all on function private.log_profile_edit() from public, anon, authenticated;

drop trigger members_log_profile_edit on public.members;
create trigger members_log_profile_edit
  after update of display_name, color, figure_sex, birth_year on public.members
  for each row execute function private.log_profile_edit();
