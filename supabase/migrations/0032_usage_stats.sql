-- Drift og brug (owner, 7 Dec 2026): the app owner sees how Homie is used and how much of the free tier is left,
-- across every family: counts and sizes only. Never names, items, stores, amounts, or a split by family or person.
-- Caveat: with only a few families, the owner can subtract their own family's activity from a total (the owner
-- approved totals knowing this).
--
--  1. private.usage_daily: one number per day and metric. No household_id, no user_id, so it holds no family or
--     person and survives a deleted family. Counts are of actions: an undo or an untick-and-tick counts again.
--     RLS on, no policies, no grants: only the functions below touch it.
--       counters (added to as things happen, kept forever, a few KB a year):
--         items       rows added to a shopping list (bought rows are deleted, so they can only be counted as they come)
--         receipts    receipts saved (every one is a scan, so this also tracks Workers AI use)
--         dishes      dishes created; recipes: of those, imported from a link
--         todos       tasks created; todos_done: tasks ticked off
--         economy     income/expense/transfer posts created
--       gauges (the daily snapshot, last value of the day wins, kept 400 days):
--         db_bytes, storage_bytes, photos, active (people who used the app in the last 24 hours), families, people
--  2. Statement-level triggers (one small upsert per insert statement, not per row). A failed count never blocks
--     the family's change.
--  3. private.usage_snapshot(): run daily by pg_cron (in the database: not one of Cloudflare's 5 Cron Triggers).
--  4. public.app_stats(): everything the "Drift og brug" sheet shows, as JSON. App owners only.

-- 1. The table ----------------------------------------------------------------------------------------------------
create table private.usage_daily (
  day     date   not null,
  metric  text   not null check (char_length(metric) <= 20),
  n       bigint not null default 0,
  primary key (day, metric)
);
alter table private.usage_daily enable row level security;
revoke all on private.usage_daily from public, anon, authenticated;

/** Today in Denmark, so a day's numbers match the family's day. */
create function private.usage_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Europe/Copenhagen')::date;
$$;
revoke all on function private.usage_today() from public, anon, authenticated;

create function private.usage_bump(p_metric text, p_n bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_n <= 0 then
    return;
  end if;
  insert into private.usage_daily as u (day, metric, n)
  values (private.usage_today(), p_metric, p_n)
  on conflict (day, metric) do update set n = u.n + excluded.n;
exception when others then
  -- Statistics must never cost the family a change.
  raise warning 'usage_bump(%) failed: %', p_metric, sqlerrm;
end;
$$;
revoke all on function private.usage_bump(text, bigint) from public, anon, authenticated;

-- 2. Counting triggers --------------------------------------------------------------------------------------------
-- The transition table holds only the rows actually inserted: a resent offline insert (on conflict do nothing) or a
-- refused one adds nothing.
create function private.usage_count_inserts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k bigint;
begin
  select count(*) into k from new_rows;
  perform private.usage_bump(tg_argv[0], k);
  return null;
end;
$$;
revoke all on function private.usage_count_inserts() from public, anon, authenticated;

create function private.usage_count_recipes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k bigint;
begin
  select count(*) into k from new_rows where source_url is not null;
  perform private.usage_bump('recipes', k);
  return null;
end;
$$;
revoke all on function private.usage_count_recipes() from public, anon, authenticated;

create function private.usage_count_todos_done()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k bigint;
begin
  select count(*) into k from new_rows n join old_rows o on o.id = n.id where n.done and not o.done;
  perform private.usage_bump('todos_done', k);
  return null;
end;
$$;
revoke all on function private.usage_count_todos_done() from public, anon, authenticated;

create trigger usage_count after insert on public.shopping_items
  referencing new table as new_rows for each statement execute function private.usage_count_inserts('items');
create trigger usage_count after insert on public.spending_receipts
  referencing new table as new_rows for each statement execute function private.usage_count_inserts('receipts');
create trigger usage_count after insert on public.meals_dishes
  referencing new table as new_rows for each statement execute function private.usage_count_inserts('dishes');
create trigger usage_count_recipes after insert on public.meals_dishes
  referencing new table as new_rows for each statement execute function private.usage_count_recipes();
create trigger usage_count after insert on public.todo_items
  referencing new table as new_rows for each statement execute function private.usage_count_inserts('todos');
create trigger usage_count_done after update on public.todo_items
  referencing old table as old_rows new table as new_rows for each statement execute function private.usage_count_todos_done();
create trigger usage_count after insert on public.economy_items
  referencing new table as new_rows for each statement execute function private.usage_count_inserts('economy');

-- What happened before today, from the rows that are still there. Shopping rows are deleted once bought, so "items"
-- starts at 0 today (the sheet says from when it counts).
insert into private.usage_daily (day, metric, n)
select d, m, count(*) from (
  select (created_at at time zone 'Europe/Copenhagen')::date d, 'receipts' m from public.spending_receipts
  union all select (created_at at time zone 'Europe/Copenhagen')::date, 'dishes' from public.meals_dishes
  union all select (created_at at time zone 'Europe/Copenhagen')::date, 'recipes' from public.meals_dishes where source_url is not null
  union all select (created_at at time zone 'Europe/Copenhagen')::date, 'todos' from public.todo_items
  union all select (done_at at time zone 'Europe/Copenhagen')::date, 'todos_done' from public.todo_items where done and done_at is not null
  union all select (created_at at time zone 'Europe/Copenhagen')::date, 'economy' from public.economy_items
) past
group by d, m
on conflict (day, metric) do update set n = excluded.n;
insert into private.usage_daily (day, metric, n) values (private.usage_today(), 'items', 0)
on conflict (day, metric) do nothing;

-- 3. The daily snapshot -------------------------------------------------------------------------------------------
/** People who used the app since p_since: a token refresh (about hourly while the app is open) or a login. */
create function private.usage_active_since(p_since timestamptz)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(distinct user_id) from (
    select s.user_id from auth.sessions s
    where greatest(s.updated_at, s.refreshed_at at time zone 'UTC') >= p_since
    union all
    select u.id from auth.users u where u.last_sign_in_at >= p_since
  ) a;
$$;
revoke all on function private.usage_active_since(timestamptz) from public, anon, authenticated;

create function private.usage_snapshot()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.usage_daily as u (day, metric, n)
  select private.usage_today(), m, v from (values
    ('db_bytes', pg_database_size(current_database())),
    ('storage_bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o)),
    ('photos', (select count(*) from storage.objects o where o.bucket_id = 'receipt-photos')),
    ('active', private.usage_active_since(now() - interval '24 hours')),
    ('families', (select count(*) from public.households)),
    ('people', (select count(*) from public.members))
  ) g (m, v)
  on conflict (day, metric) do update set n = excluded.n;

  delete from private.usage_daily
  where day < private.usage_today() - 400
    and metric in ('db_bytes', 'storage_bytes', 'photos', 'active', 'families', 'people');
end;
$$;
revoke all on function private.usage_snapshot() from public, anon, authenticated;

select private.usage_snapshot();
-- 21:50 UTC = 22:50 or 23:50 in Denmark: late in the family's day.
select cron.schedule('usage-snapshot', '50 21 * * *', $$select private.usage_snapshot()$$);

-- 4. What the sheet reads -----------------------------------------------------------------------------------------
create function private.app_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := private.usage_today();
begin
  if not (select private.is_app_owner()) then
    raise exception 'only the app owner can see this' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'today', today,
    'db_bytes', pg_database_size(current_database()),
    'storage_bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o),
    'photos', (select count(*) from storage.objects o where o.bucket_id = 'receipt-photos'),
    'families', (select count(*) from public.households),
    'people', (select count(*) from public.members),
    'active_day', private.usage_active_since(now() - interval '24 hours'),
    'active_week', private.usage_active_since(now() - interval '7 days'),
    'active_month', private.usage_active_since(now() - interval '30 days'),
    'keepalive_at', (select h.pinged_at from private.heartbeat h where h.id = 1),
    'items_since', (select min(u.day) from private.usage_daily u where u.metric = 'items'),
    'totals', (
      select coalesce(jsonb_object_agg(t.metric, t.n), '{}') from (
        select u.metric, sum(u.n) n from private.usage_daily u
        where u.metric in ('items', 'receipts', 'dishes', 'recipes', 'todos', 'todos_done', 'economy')
        group by u.metric
      ) t
    ),
    'today_counts', (
      select coalesce(jsonb_object_agg(u.metric, u.n), '{}') from private.usage_daily u
      where u.day = today and u.metric in ('items', 'receipts', 'dishes', 'recipes', 'todos', 'todos_done', 'economy')
    ),
    -- The last 30 days (today's gauges are the live numbers above).
    'days', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'active', d.active, 'db_bytes', d.db_bytes) order by d.day), '[]')
      from (
        select u.day,
               max(u.n) filter (where u.metric = 'active') active,
               max(u.n) filter (where u.metric = 'db_bytes') db_bytes
        from private.usage_daily u
        where u.day > today - 30 and u.metric in ('active', 'db_bytes')
        group by u.day
      ) d
    ),
    -- Receipts per month, the last 12 months.
    'months', (
      select coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'receipts', m.n) order by m.month), '[]')
      from (
        select to_char(u.day, 'YYYY-MM') as month, sum(u.n) as n from private.usage_daily u
        where u.metric = 'receipts' and u.day >= (date_trunc('month', today) - interval '11 months')::date
        group by 1
      ) m
    ),
    -- What takes the space: the five largest tables (names and sizes only).
    'tables', (
      select coalesce(jsonb_agg(jsonb_build_object('name', t.relname, 'bytes', t.bytes) order by t.bytes desc), '[]')
      from (
        select c.relname, pg_total_relation_size(c.oid) bytes
        from pg_catalog.pg_class c join pg_catalog.pg_namespace s on s.oid = c.relnamespace
        where s.nspname = 'public' and c.relkind = 'r'
        order by 2 desc limit 5
      ) t
    )
  );
end;
$$;
revoke all on function private.app_stats() from public, anon;
grant execute on function private.app_stats() to authenticated;

-- The app calls this one (PostgREST exposes public only). It runs as the caller; the owner check is above.
create function public.app_stats()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.app_stats();
$$;
revoke all on function public.app_stats() from public, anon;
grant execute on function public.app_stats() to authenticated;
