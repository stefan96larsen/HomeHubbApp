-- Økonomi: accounts the family creates themselves (owner's go-ahead 5 Dec 2026), and transfers between them.
--   * economy_accounts: a name and an owner (null = fælles, else one person). The household's adults (admins) see,
--     add, rename, re-own and delete every account; nobody else sees any (Økonomi is the adults' area).
--   * Every post is on an account (account_id). A transfer (kind 'transfer') moves money from account_id to
--     to_account_id: taken off one, added to the other, so the family's total counts it once.
--   * Existing posts move onto accounts: a "Fælles" account and one per adult (named after them) for every
--     household; a fælles income that named a payer becomes a transfer from the payer's account to Fælles.
--   * owner_id / member_id stay (legacy, read by phones that haven't updated yet); the app no longer writes them.

create table public.economy_accounts (
  id           uuid primary key default gen_random_uuid(),  -- client may supply
  household_id uuid not null references public.households (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 30),
  owner_id     uuid references auth.users (id) on delete set null,  -- null = fælles
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint economy_accounts_id_household unique (id, household_id)
);
create index economy_accounts_household_idx on public.economy_accounts (household_id);
create unique index economy_accounts_name_idx on public.economy_accounts (household_id, lower(btrim(name)));
create index economy_accounts_owner_idx on public.economy_accounts (owner_id);
create index economy_accounts_created_by_idx on public.economy_accounts (created_by);

create trigger economy_accounts_touch
  before update on public.economy_accounts
  for each row execute function private.touch_updated_at();

alter table public.economy_accounts enable row level security;

create policy "adults read accounts" on public.economy_accounts
  for select to authenticated using ((select private.is_admin(household_id)));

create policy "adults add accounts" on public.economy_accounts
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (select private.is_admin(household_id))
    and (
      owner_id is null
      or exists (select 1 from public.members m where m.user_id = economy_accounts.owner_id and m.household_id = economy_accounts.household_id)
    )
  );

create policy "adults edit accounts" on public.economy_accounts
  for update to authenticated
  using ((select private.is_admin(household_id)))
  with check (
    (select private.is_admin(household_id))
    and (
      owner_id is null
      or exists (select 1 from public.members m where m.user_id = economy_accounts.owner_id and m.household_id = economy_accounts.household_id)
    )
  );

-- An account with posts on it can't be deleted (the posts' foreign keys); the app says to move or delete them first.
create policy "adults delete accounts" on public.economy_accounts
  for delete to authenticated using ((select private.is_admin(household_id)));

revoke all on public.economy_accounts from anon, authenticated;
grant select, insert, delete on public.economy_accounts to authenticated;
grant update (name, owner_id) on public.economy_accounts to authenticated;

-- ---------------------------------------------------------------- posts on accounts, transfers

alter table public.economy_items
  add column account_id uuid,
  add column to_account_id uuid,
  -- Same family only (composite keys), and an account with posts can't be deleted.
  add constraint economy_items_account_fk foreign key (account_id, household_id)
    references public.economy_accounts (id, household_id),
  add constraint economy_items_to_account_fk foreign key (to_account_id, household_id)
    references public.economy_accounts (id, household_id);
create index economy_items_account_idx on public.economy_items (account_id, household_id);
create index economy_items_to_account_idx on public.economy_items (to_account_id, household_id);

alter table public.economy_items drop constraint economy_items_kind_check;
alter table public.economy_items add constraint economy_items_kind_check check (kind in ('income', 'expense', 'transfer'));
alter table public.economy_items add constraint economy_items_transfer_check check (
  (kind = 'transfer') = (to_account_id is not null) and (to_account_id is null or to_account_id <> account_id)
);

-- Backfill: a Fælles account and one per adult in every household, then every post onto one.
insert into public.economy_accounts (household_id, name, owner_id, created_by)
select h.id, 'Fælles', null, null from public.households h;

insert into public.economy_accounts (household_id, name, owner_id, created_by)
select m.household_id, left(btrim(m.display_name), 30), m.user_id, null
from public.members m
where m.role = 'admin' and lower(btrim(m.display_name)) <> 'fælles'
on conflict do nothing;

-- Accounts for anyone who still owns or pays posts but is no longer an adult (so no post is left without one).
insert into public.economy_accounts (household_id, name, owner_id, created_by)
select distinct e.household_id, left(btrim(m.display_name), 30), m.user_id, null::uuid
from public.economy_items e
join public.members m on m.household_id = e.household_id and m.user_id in (e.owner_id, e.member_id)
where not exists (select 1 from public.economy_accounts a where a.household_id = e.household_id and a.owner_id = m.user_id)
on conflict do nothing;

-- The oldest account of an owner (null = fælles) in a household.
create function private.economy_account_of(hid uuid, owner uuid)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select a.id from public.economy_accounts a
  where a.household_id = hid and a.owner_id is not distinct from owner
  order by a.created_at, a.id
  limit 1;
$$;
revoke all on function private.economy_account_of(uuid, uuid) from public, anon;
grant execute on function private.economy_account_of(uuid, uuid) to authenticated;

-- Fælles incomes that named a payer: transfers from the payer's account to Fælles.
update public.economy_items e
set kind = 'transfer',
    account_id = private.economy_account_of(e.household_id, e.member_id),
    to_account_id = private.economy_account_of(e.household_id, null)
where e.owner_id is null and e.member_id is not null and e.kind = 'income'
  and private.economy_account_of(e.household_id, e.member_id) is not null;

update public.economy_items e
set account_id = private.economy_account_of(e.household_id, e.owner_id)
where e.account_id is null;

alter table public.economy_items alter column account_id set not null;

/**
 * Phones that haven't updated yet still save posts the old way (owner_id, a payer in member_id) and no account: put
 * them on the matching account, as the backfill did. A post nothing matches fails (account_id is not null).
 */
create function private.economy_item_account()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.account_id is null then
    if new.kind = 'income' and new.owner_id is null and new.member_id is not null then
      new.kind := 'transfer';
      new.account_id := private.economy_account_of(new.household_id, new.member_id);
      new.to_account_id := private.economy_account_of(new.household_id, null);
    else
      new.account_id := private.economy_account_of(new.household_id, new.owner_id);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.economy_item_account() from public, anon, authenticated;

create trigger economy_items_account
  before insert on public.economy_items
  for each row execute function private.economy_item_account();

grant update (account_id, to_account_id) on public.economy_items to authenticated;
