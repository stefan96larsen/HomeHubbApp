-- Rules that hold for every table and function, read from the catalog: a new table or function is
-- covered the moment its migration exists, with no test to write. (CLAUDE.md → Review guidelines 1.)
begin;
select plan(9);

select is(
  array(
    select c.oid::regclass::text from pg_class c
    where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
      and c.relkind in ('r', 'p') and not c.relrowsecurity
    order by 1
  ),
  '{}'::text[],
  'every table in public and private has row level security on'
);

select is(
  array(
    select c.oid::regclass::text from pg_class c
    where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
      and c.relkind in ('r', 'p', 'v', 'm')
      and (has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
           or has_any_column_privilege('anon', c.oid, 'select, insert, update, references'))
    order by 1
  ),
  '{}'::text[],
  'anon has no privilege on any table or view'
);

-- A view normally runs with its owner's rights, past RLS: `select * from shopping_items` as a view
-- would show every family's rows. Views must use security_invoker (RLS of the person reading).
select is(
  array(
    select c.oid::regclass::text from pg_class c
    where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('v', 'm')
      and has_table_privilege('authenticated', c.oid, 'select')
      and not coalesce(c.reloptions @> array['security_invoker=true'], false)
    order by 1
  ),
  '{}'::text[],
  'every view signed-in users can read runs with their rights (security_invoker = true)'
);

select is(
  array(
    select c.oid::regclass::text from pg_class c
    where c.relnamespace = 'private'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
      and (has_table_privilege('authenticated', c.oid, 'select, insert, update, delete, truncate')
           or has_any_column_privilege('authenticated', c.oid, 'select, insert, update, references'))
    order by 1
  ),
  '{}'::text[],
  'signed-in users have no privilege on tables in private (server only)'
);

select is(
  array(
    select p.oid::regprocedure::text from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and has_schema_privilege('anon', p.pronamespace, 'usage')
      and has_function_privilege('anon', p.oid, 'execute')
      and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
    order by 1
  ),
  array['ping()'],
  'anon can call only public.ping() (keep-alive)'
);

select is(
  array(
    select p.oid::regprocedure::text from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosecdef
      and not coalesce(p.proconfig @> array['search_path=""'], false)
      and p.oid <> 'public.rls_auto_enable()'::regprocedure -- the platform's own (dashboard setting)
    order by 1
  ),
  '{}'::text[],
  'every security definer function sets search_path = '''''
);

-- A security definer function runs with the owner's rights, past RLS. Adding one that signed-in
-- users can call is a deliberate decision: add it to the list once it has been reviewed (what it
-- checks before it reads or writes anything).
select is(
  array(
    select p.oid::regprocedure::text from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosecdef
      and has_schema_privilege('authenticated', p.pronamespace, 'usage')
      and has_function_privilege('authenticated', p.oid, 'execute')
    except
    select unnest(array[
      'ping()',                    -- keep-alive, writes only the heartbeat
      'private.is_member(uuid)',   -- policy helpers: answer for the caller only
      'private.is_admin(uuid)',
      'private.is_app_owner()',
      'private.app_stats()'        -- 0032: raises unless is_app_owner(); counts only
    ])
    order by 1
  ),
  '{}'::text[],
  'only reviewed security definer functions are callable by signed-in users'
);

select is(
  array(
    select schemaname || '.' || tablename || ': ' || policyname from pg_policies
    where (schemaname in ('public', 'private') or (schemaname = 'storage' and tablename = 'objects'))
      and not roles <@ array['authenticated']::name[]
    order by 1
  ),
  '{}'::text[],
  'every policy is for signed-in users only (never public or anon)'
);

select is(
  array(
    select c.oid::regclass::text from pg_class c
    where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'p')
      and has_table_privilege('authenticated', c.oid, 'truncate, references, trigger')
    order by 1
  ),
  '{}'::text[],
  'signed-in users never get truncate, references or trigger (truncate skips RLS)'
);

select * from finish();
rollback;
