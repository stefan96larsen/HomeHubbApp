-- Økonomi follow-up to 0030 (owner's go-ahead 5 Dec 2026):
--   * Removing a person keeps the posts that still carry their legacy owner_id (on delete cascade → set null): a post
--     lives on its account, and the account stays too (named after them, with no owner), so nothing is lost.
--   * The Fælles account made by 0030 is the oldest in its household (1 s earlier): "the fælles account" is never a tie
--     with a person's account made in the same moment (one whose owner was removed has no owner either).
--   * A regular post falls on a day of the month (start_on's day, as before), or on the month's first or last banking
--     day (weekends and Danish bank holidays skipped; worked out in the app, src/core/economy.ts).
--   * Who may read and write posts is unchanged (0029); the owner decides about children later.

alter table public.economy_items drop constraint economy_items_owner_id_fkey;
alter table public.economy_items add constraint economy_items_owner_id_fkey
  foreign key (owner_id) references auth.users (id) on delete set null;

update public.economy_accounts a
set created_at = a.created_at - interval '1 second'
where a.owner_id is null and a.created_by is null and a.name = 'Fælles'
  and not exists (
    select 1 from public.economy_accounts b
    where b.household_id = a.household_id and b.id <> a.id and b.created_at < a.created_at
  );

alter table public.economy_items
  add column pay_day text not null default 'date' check (pay_day in ('date', 'first_bank', 'last_bank'));

grant update (pay_day) on public.economy_items to authenticated;
