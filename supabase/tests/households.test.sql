-- No family can reach another family's data. Runs over EVERY table and view with a household_id
-- (found in the catalog) and public.households itself, so a new one is checked without writing a
-- test; _seed.sql must give it rows for both families (the second assertion says so). Family A's
-- admin tries to read and add family B's rows and to move A's own rows into B, and every policy is
-- evaluated against B's rows.
begin;
select plan(8);

create temporary table t_tables on commit drop as
select c.oid::regclass as tbl, c.relnamespace::regnamespace::text as schema,
       a.attname::text as col, c.relkind in ('v', 'm') as is_view
from pg_class c
join pg_attribute a on a.attrelid = c.oid and not a.attisdropped
  and (a.attname = 'household_id' or (c.oid = 'public.households'::regclass and a.attname = 'id'))
where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'p', 'v', 'm');
grant select on t_tables to authenticated;

create temporary table t_result (tbl regclass, check_name text, outcome text) on commit drop;
grant insert, select on t_result to authenticated;

do $$
declare
  t record;
  n bigint;
  ha uuid := tests.id('ha');
  hb uuid := tests.id('hb');
  cols text;
  expr text;
  sample jsonb;
begin
  for t in select * from t_tables loop
    -- seeded for both families (as the table owner, past RLS)
    execute format('select count(*) from %s where %I = $1', t.tbl, t.col) into n using hb;
    if n = 0 then insert into t_result values (t.tbl, 'seed', 'no rows for family B in _seed.sql'); end if;
    execute format('select count(*) from %s where %I = $1', t.tbl, t.col) into n using ha;
    if n = 0 then insert into t_result values (t.tbl, 'seed', 'no rows for family A in _seed.sql'); end if;

    -- read family B
    begin
      perform tests.login('a_admin');
      execute format('select count(*) from %s where %I = $1', t.tbl, t.col) into n using hb;
      if n > 0 then insert into t_result values (t.tbl, 'read', n || ' rows of family B visible'); end if;
      -- and its own rows are visible (a policy that hides everything would also hide a broken one)
      execute format('select count(*) from %s where %I = $1', t.tbl, t.col) into n using ha;
      if n = 0 and not exists (select 1 from tests.not_family_readable r where r.tbl = t.tbl) then
        insert into t_result values (t.tbl, 'own', 'family A''s admin sees none of A''s rows');
      end if;
      perform tests.logout();
    exception when insufficient_privilege then
      if not exists (select 1 from tests.not_family_readable r where r.tbl = t.tbl) and t.schema = 'public' then
        insert into t_result values (t.tbl, 'own', 'family A''s admin may not read the table');
      end if;
    end;

    continue when t.is_view; -- views: reading is what matters (catalog.test.sql checks security_invoker)

    -- move A's own rows to family B
    begin
      perform tests.login('a_admin');
      execute format('update %1$s set %2$I = $2 where %2$I = $1', t.tbl, t.col) using ha, hb;
      get diagnostics n = row_count;
      if n > 0 then insert into t_result values (t.tbl, 'move', n || ' rows moved from A to B'); end if;
      perform tests.logout();
    exception
      when insufficient_privilege then null; -- RLS with check, or no update grant
      when others then
        insert into t_result values (t.tbl, 'move', 'refused, but not by RLS: ' || sqlstate || ' ' || sqlerrm);
    end;

    -- add a row to family B: a copy of one of A's rows, with B's household_id
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
    from pg_attribute a
    where a.attrelid = t.tbl and a.attnum > 0 and not a.attisdropped and a.attidentity = '' and a.attgenerated = '';
    execute format('select to_jsonb(x) from %s x where %I = $1 limit 1', t.tbl, t.col) into sample using ha;
    if sample is not null then
      sample := sample || jsonb_build_object(t.col, hb);
      if t.col <> 'id' and sample ? 'id' and jsonb_typeof(sample -> 'id') = 'string' and (sample ->> 'id') ~ '^[0-9a-f-]{36}$' then
        sample := sample || jsonb_build_object('id', gen_random_uuid());
      end if;
      begin
        perform tests.login('a_admin');
        execute format('insert into %1$s (%2$s) select %2$s from jsonb_populate_record(null::%1$s, $1)', t.tbl, cols) using sample;
        insert into t_result values (t.tbl, 'insert', 'added a row to family B');
        perform tests.logout();
      exception
        when insufficient_privilege then null; -- RLS with check, or no insert grant
        when others then
          insert into t_result values (t.tbl, 'insert', 'refused, but not by RLS: ' || sqlstate || ' ' || sqlerrm);
      end;
    end if;
  end loop;

  -- Every policy, read straight from its expression: as family A's admin (auth.uid() set, RLS
  -- off), does it let through any row of family B? This also catches a too-wide UPDATE/DELETE
  -- policy that a blind `update t set x = 1` (no WHERE, so no SELECT policy) could use.
  perform set_config('request.jwt.claims', json_build_object('sub', tests.id('a_admin'), 'role', 'authenticated')::text, true);
  for t in
    select p.schemaname, p.tablename, p.policyname, p.cmd, p.qual, p.with_check,
           format('%I.%I', p.schemaname, p.tablename)::regclass as tbl
    from pg_policies p
    where p.permissive = 'PERMISSIVE'
      and (format('%I.%I', p.schemaname, p.tablename)::regclass in (select tbl from t_tables where not is_view)
           or (p.schemaname = 'storage' and p.tablename = 'objects'))
  loop
    foreach expr in array array[t.qual, t.with_check] loop
      continue when expr is null;
      if t.tbl = 'storage.objects'::regclass then
        execute format('select count(*) from storage.objects where name like $1 and (%s)', expr) into n using hb || '/%';
      else
        execute format('select count(*) from %s where %I = $1 and (%s)', t.tbl,
          (select col from t_tables x where x.tbl = t.tbl), expr) into n using hb;
      end if;
      if n > 0 then
        insert into t_result values (t.tbl, 'policy', format('policy "%s" (%s) lets A''s admin reach %s rows of family B', t.policyname, t.cmd, n));
      end if;
    end loop;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $$;

select ok((select count(*) from t_tables) >= 19, 'found the household tables (' || (select count(*) from t_tables) || ')');
select is(array(select tbl || ': ' || outcome from t_result where check_name = 'seed' order by 1), '{}', 'every household table has test rows for both families');
select is(array(select tbl || ': ' || outcome from t_result where check_name = 'read' order by 1), '{}', 'no family reads another family''s rows');
select is(array(select tbl || ': ' || outcome from t_result where check_name = 'own' order by 1), '{}', 'an admin reads their own family''s rows');
select is(array(select tbl || ': ' || outcome from t_result where check_name = 'policy' order by 1), '{}', 'no policy lets a family read, change, delete or add another family''s rows');
select is(array(select tbl || ': ' || outcome from t_result where check_name = 'move' order by 1), '{}', 'no family moves its rows into another family');
select is(array(select tbl || ': ' || outcome from t_result where check_name = 'insert' order by 1), '{}', 'no family adds rows to another family (refused by RLS)');

-- Receipt photos live in storage, in a folder per family.
select is(
  tests.count_as('a_admin', format('select 1 from storage.objects where name like %L', tests.id('hb') || '/%')), 0::bigint,
  'no family sees another family''s receipt photos'
);

select * from finish();
rollback;
