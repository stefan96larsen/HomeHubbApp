-- Weekly offers ("tilbud") from the family's stores, fetched twice a week by the
-- `fetch-offers` Edge Function from the public eTilbudsavis (Tjek) leaflet data.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- Which eTilbudsavis dealer each store is.
alter table public.stores add column if not exists tjek_dealer_id text;
update public.stores set tjek_dealer_id = case name
  when 'Netto' then '9ba51'
  when 'Meny' then '267e1m'
  when 'Rema 1000' then '11deC'
  when '365discount' then 'DWZE1w'
end
where tjek_dealer_id is null;

create table public.offers (
  id            text primary key,              -- Tjek offer id
  dealer_id     text not null,
  dealer_name   text not null,
  catalog_id    text,
  heading       text not null,
  description   text,
  price         numeric(10, 2),
  pre_price     numeric(10, 2),
  currency      text not null default 'DKK',
  quantity_text text,
  image_url     text,
  run_from      timestamptz,
  run_till      timestamptz,
  search_text   text generated always as (lower(heading || ' ' || coalesce(description, ''))) stored,
  fetched_at    timestamptz not null default now()
);
create index offers_run_till_idx on public.offers (run_till);
create index offers_dealer_idx on public.offers (dealer_id);

create table public.offer_runs (
  id           bigint generated always as identity primary key,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  status       text not null default 'running' check (status in ('running', 'ok', 'error', 'skipped')),
  catalogs     integer,
  offers       integer,
  message      text
);

alter table public.offers enable row level security;
alter table public.offer_runs enable row level security;

-- Offers are public leaflet data: every signed-in family member may read them.
create policy "signed-in users read offers" on public.offers
  for select to authenticated using (true);
create policy "signed-in users read offer runs" on public.offer_runs
  for select to authenticated using (true);

revoke all on public.offers, public.offer_runs from anon;
grant select on public.offers, public.offer_runs to authenticated;
-- The Edge Function writes with the service role (never exposed to the app).
grant all on public.offers, public.offer_runs to service_role;
grant usage, select on sequence public.offer_runs_id_seq to service_role;
grant select on public.stores to service_role;

-- Twice a week: Monday and Thursday 05:00 UTC (06:00 Danish winter time).
-- New leaflets start Thu (365), Fri (Meny), Sat (Netto) and Sun (Rema), and are
-- usually published a day or two before, so these two runs catch every week.
select cron.schedule(
  'fetch-offers-twice-weekly',
  '0 5 * * 1,4',
  $$
  select net.http_post(
    url := 'https://wxhxahlpatcsiteurcza.supabase.co/functions/v1/fetch-offers',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"source": "cron"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
