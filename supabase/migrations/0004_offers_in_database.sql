-- eTilbudsavis refuses requests from Edge Function servers (401) but answers the
-- database's own HTTP client (pg_net). So the fetch now runs entirely inside
-- Postgres as a small state machine, advanced every 5 minutes on fetch days:
--
--   idle      -> request the list of current leaflets for our stores
--   catalogs  -> read it, request every page of offers (100 per page)
--   offers    -> when all pages have arrived, save them into public.offers
--
-- pg_net is asynchronous (requests are sent after the transaction commits),
-- which is why each step happens on a separate tick.

select cron.unschedule('fetch-offers-twice-weekly')
where exists (select 1 from cron.job where jobname = 'fetch-offers-twice-weekly');

create table private.offer_fetch (
  id               smallint primary key default 1 check (id = 1),
  state            text not null default 'idle' check (state in ('idle', 'catalogs', 'offers')),
  catalog_request  bigint,
  offer_requests   bigint[] not null default '{}',
  run_id           bigint,
  updated_at       timestamptz not null default now()
);
insert into private.offer_fetch default values;
alter table private.offer_fetch enable row level security;
revoke all on private.offer_fetch from public, anon, authenticated;

create or replace function private.tjek_get(url text)
returns bigint
language sql
security definer
set search_path = ''
as $$
  select net.http_get(
    url := url,
    headers := '{"Accept": "application/json", "User-Agent": "HomeHubb family shopping list (personal, twice-weekly)"}'::jsonb,
    timeout_milliseconds := 30000
  );
$$;

create or replace function private.fmt_num(n numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(case when n = trunc(n) then trunc(n)::text else rtrim(rtrim(round(n, 2)::text, '0'), '.') end, '.', ',');
$$;

create or replace function private.offers_tick(force boolean default false)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  st          private.offer_fetch;
  dealers     text[];
  resp        record;
  cat         jsonb;
  reqs        bigint[] := '{}';
  pages       integer;
  n_cat       integer := 0;
  pending     integer;
  n_offers    integer;
  summary     text := '';
  new_run     bigint;
begin
  select * into st from private.offer_fetch where id = 1 for update;

  -- Safety net: a run stuck for over an hour is abandoned.
  if st.state <> 'idle' and st.updated_at < now() - interval '1 hour' then
    update public.offer_runs set status = 'error', finished_at = now(), message = 'Timed out in state ' || st.state where id = st.run_id;
    update private.offer_fetch set state = 'idle', updated_at = now() where id = 1;
    return 'timed out, reset';
  end if;

  ------------------------------------------------------------------ idle
  if st.state = 'idle' then
    if not force and exists (
      select 1 from public.offer_runs where status = 'ok' and started_at > now() - interval '6 hours'
    ) then
      return 'skipped: already fetched recently';
    end if;

    select array_agg(distinct s.tjek_dealer_id) into dealers from public.stores s where s.tjek_dealer_id is not null;
    if dealers is null then return 'no stores with an eTilbudsavis id'; end if;

    insert into public.offer_runs (status) values ('running') returning id into new_run;
    update private.offer_fetch
      set state = 'catalogs',
          run_id = new_run,
          offer_requests = '{}',
          catalog_request = private.tjek_get('https://squid-api.tjek.com/v2/catalogs?limit=50&dealer_ids=' || array_to_string(dealers, ',')),
          updated_at = now()
      where id = 1;
    return 'requested leaflets for ' || array_to_string(dealers, ',');
  end if;

  ------------------------------------------------------------------ catalogs
  if st.state = 'catalogs' then
    select h.status_code, h.content, h.error_msg into resp from net._http_response h where h.id = st.catalog_request;
    if not found then return 'waiting for leaflet list'; end if;
    if resp.status_code is distinct from 200 then
      update public.offer_runs set status = 'error', finished_at = now(),
        message = format('Leaflet list failed: HTTP %s %s', resp.status_code, coalesce(resp.error_msg, left(resp.content, 200)))
        where id = st.run_id;
      update private.offer_fetch set state = 'idle', updated_at = now() where id = 1;
      return 'error fetching leaflets';
    end if;

    for cat in select value from jsonb_array_elements(resp.content::jsonb) loop
      if coalesce((cat ->> 'offer_count')::int, 0) > 0 and (cat ->> 'run_till')::timestamptz > now() then
        n_cat := n_cat + 1;
        summary := summary || format('%s: %s (%s); ', coalesce(cat -> 'dealer' ->> 'name', cat ->> 'dealer_id'), cat ->> 'label', cat ->> 'offer_count');
        pages := ceil((cat ->> 'offer_count')::numeric / 100)::int;
        for i in 0 .. pages - 1 loop
          reqs := reqs || private.tjek_get(format('https://squid-api.tjek.com/v2/offers?catalog_ids=%s&limit=100&offset=%s', cat ->> 'id', i * 100));
        end loop;
      end if;
    end loop;

    update public.offer_runs set catalogs = n_cat, message = rtrim(summary, '; ') where id = st.run_id;
    update private.offer_fetch set state = 'offers', offer_requests = reqs, updated_at = now() where id = 1;
    return format('requested %s pages from %s leaflets', coalesce(array_length(reqs, 1), 0), n_cat);
  end if;

  ------------------------------------------------------------------ offers
  select count(*) into pending
  from unnest(st.offer_requests) r(id)
  where not exists (select 1 from net._http_response h where h.id = r.id);
  if pending > 0 then return format('waiting for %s of %s pages', pending, coalesce(array_length(st.offer_requests, 1), 0)); end if;

  if exists (select 1 from net._http_response h where h.id = any (st.offer_requests) and h.status_code is distinct from 200) then
    update public.offer_runs set status = 'error', finished_at = now(), message = 'Some offer pages failed to download' where id = st.run_id;
    update private.offer_fetch set state = 'idle', updated_at = now() where id = 1;
    return 'error fetching offer pages';
  end if;

  insert into public.offers as t (id, dealer_id, dealer_name, catalog_id, heading, description, price, pre_price,
                                  currency, quantity_text, image_url, run_from, run_till, fetched_at)
  select distinct on (o ->> 'id')
    o ->> 'id',
    o ->> 'dealer_id',
    coalesce(o -> 'branding' ->> 'name', o -> 'dealer' ->> 'name', o ->> 'dealer_id'),
    o ->> 'catalog_id',
    btrim(o ->> 'heading'),
    nullif(btrim(o ->> 'description'), ''),
    (o -> 'pricing' ->> 'price')::numeric,
    round((o -> 'pricing' ->> 'pre_price')::numeric, 2),
    coalesce(o -> 'pricing' ->> 'currency', 'DKK'),
    case
      when o -> 'quantity' -> 'unit' ->> 'symbol' = 'pcs' then
        case when (o -> 'quantity' -> 'pieces' ->> 'from')::numeric > 1
             then private.fmt_num((o -> 'quantity' -> 'pieces' ->> 'from')::numeric) || ' stk' end
      when (o -> 'quantity' -> 'size' ->> 'from') is not null and (o -> 'quantity' -> 'unit' ->> 'symbol') is not null then
        private.fmt_num((o -> 'quantity' -> 'size' ->> 'from')::numeric)
        || case when (o -> 'quantity' -> 'size' ->> 'to')::numeric > (o -> 'quantity' -> 'size' ->> 'from')::numeric
                then '-' || private.fmt_num((o -> 'quantity' -> 'size' ->> 'to')::numeric) else '' end
        || ' ' || (o -> 'quantity' -> 'unit' ->> 'symbol')
    end,
    coalesce(o -> 'images' ->> 'thumb', o -> 'images' ->> 'view'),
    (o ->> 'run_from')::timestamptz,
    (o ->> 'run_till')::timestamptz,
    now()
  from net._http_response h
  cross join lateral jsonb_array_elements(h.content::jsonb) o
  where h.id = any (st.offer_requests)
    and coalesce(btrim(o ->> 'heading'), '') <> ''
  on conflict (id) do update set
    heading = excluded.heading, description = excluded.description, price = excluded.price,
    pre_price = excluded.pre_price, quantity_text = excluded.quantity_text, image_url = excluded.image_url,
    run_from = excluded.run_from, run_till = excluded.run_till, dealer_name = excluded.dealer_name,
    fetched_at = excluded.fetched_at;
  get diagnostics n_offers = row_count;

  delete from public.offers where run_till < now() - interval '1 day';

  update public.offer_runs set status = 'ok', finished_at = now(), offers = n_offers where id = st.run_id;
  update private.offer_fetch set state = 'idle', offer_requests = '{}', updated_at = now() where id = 1;
  return format('saved %s offers', n_offers);
end;
$$;

revoke all on function private.offers_tick(boolean) from public, anon, authenticated;
revoke all on function private.tjek_get(text) from public, anon, authenticated;

-- Twice a week: Monday and Thursday from 05:00 UTC (06:00 Danish winter time),
-- ticking every 5 minutes for an hour. The first ticks do the work; failed runs
-- are retried on the next tick; later ticks are skipped once a run succeeded.
-- New leaflets start Thu (365), Fri (Meny), Sat (Netto) and Sun (Rema) and are
-- usually published a day or two before, so Monday + Thursday catch every week.
select cron.schedule('fetch-offers', '*/5 5 * * 1,4', $$select private.offers_tick()$$);
