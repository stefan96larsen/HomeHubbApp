-- Admin (owner's decision 30 Nov 2026): Stefan administers the family's accounts in the app.
-- Renaming and colours go through RLS (below). E-mail, password, adding and removing people
-- need Supabase's secret key, which lives only inside the `admin-users` Edge Function (never in
-- the app or the repo); that function checks the caller is an admin of the same household.

alter table public.members
  add column role text not null default 'member' check (role in ('admin', 'member'));

-- The owner.
update public.members set role = 'admin' where user_id = '23c4600a-4ec6-4fb2-a431-a79738ec67c7';

create or replace function private.is_admin(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.household_id = hid and m.user_id = (select auth.uid()) and m.role = 'admin'
  );
$$;
revoke all on function private.is_admin(uuid) from public, anon;
grant execute on function private.is_admin(uuid) to authenticated;

-- Admins may rename / recolour anyone in their household (members still edit themselves).
create policy "admins edit family profiles" on public.members
  for update to authenticated
  using ((select private.is_admin(household_id)))
  with check ((select private.is_admin(household_id)));

-- Nobody can change roles (or move households) from the app: only name and colour are updatable.
revoke update on public.members from authenticated;
grant update (display_name, color) on public.members to authenticated;

-- What admins did (written by the admin-users function), readable by the household's admins.
create table public.admin_log (
  id           bigint generated always as identity primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  actor        uuid references auth.users (id) on delete set null,
  action       text not null check (char_length(action) <= 40),
  target       uuid,
  detail       text check (char_length(detail) <= 200),
  at           timestamptz not null default now()
);
alter table public.admin_log enable row level security;
create policy "admins read the admin log" on public.admin_log
  for select to authenticated using ((select private.is_admin(household_id)));
revoke all on public.admin_log from anon;
grant select on public.admin_log to authenticated;
