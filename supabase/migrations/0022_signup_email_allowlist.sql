-- Applied 30 Nov 2026 as `signup_email_allowlist`.
-- handle_new_user used to put ANY new auth user into the first household. Sign-ups are off in the dashboard, but if
-- they were ever turned on, a stranger would see the family's data. Now only invited e-mails may create an account.
create table if not exists private.allowed_emails (
  email        text primary key check (email = lower(btrim(email))),
  household_id uuid references public.households(id) on delete cascade,
  added_at     timestamptz not null default now()
);
alter table private.allowed_emails enable row level security;
revoke all on private.allowed_emails from public, anon, authenticated;

-- Existing users go on the list so nothing changes for them.
insert into private.allowed_emails (email, household_id)
select lower(btrim(u.email)), m.household_id
from auth.users u join public.members m on m.user_id = u.id
where u.email is not null
on conflict (email) do nothing;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  hid uuid;
  allowed boolean;
  palette text[] := array['#3b82f6','#ef4444','#10b981','#f59e0b','#8b5cf6','#ec4899','#14b8a6','#f97316'];
  n integer;
  dname text;
begin
  select true, a.household_id into allowed, hid
    from private.allowed_emails a
   where a.email = lower(btrim(new.email));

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
