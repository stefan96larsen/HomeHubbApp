-- Schema fingerprint of what the migrations own (public, private, receipt-photo policies, cron jobs):
-- one row per kind of object with a count and an md5 over every definition. Run it on production
-- (Supabase MCP execute_sql) and on the test database (`npm run db:test -- --fingerprint`, which
-- also prints the per-object rows) and compare: a different row is drift between the repo and the
-- real database. To find the object, run it on production with the last line swapped for
-- `select * from objs where kind = '<kind>' order by name;`. Read-only; never touches data.
with objs as (
  select 'table' kind, n.nspname || '.' || c.relname name,
         md5(string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull
             || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), ',' order by a.attname)
             || c.relrowsecurity::text || coalesce(array_to_string(c.relacl, ','), '')) def
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'v', 'p')
  group by c.oid, n.nspname
  union all
  select 'column grants', n.nspname || '.' || c.relname,
         md5(string_agg(a.attname || '=' || array_to_string(a.attacl, ','), ';' order by a.attname))
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and a.attacl is not null
  where n.nspname in ('public', 'private')
  group by c.oid, n.nspname
  union all
  select 'policy', schemaname || '.' || tablename || ': ' || policyname,
         md5(cmd || permissive || array_to_string(roles, ',') || coalesce(qual, '') || coalesce(with_check, ''))
  from pg_policies
  where schemaname in ('public', 'private') or (schemaname = 'storage' and tablename = 'objects')
  union all
  select 'function', p.oid::regprocedure::text,
         -- comments and spacing don't count (apply_migration has stored some bodies without them)
         md5(regexp_replace(regexp_replace(pg_get_functiondef(p.oid), '--[^\n]*', '', 'g'), '\s+', ' ', 'g')
             || coalesce(array_to_string(p.proacl, ','), ''))
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prokind in ('f', 'p')
    and not exists (select 1 from pg_depend dep where dep.objid = p.oid and dep.deptype = 'e')
    and p.oid <> 'public.rls_auto_enable()'::regprocedure -- the platform's (dashboard setting), not ours
  union all
  select 'constraint', conrelid::regclass::text || ': ' || conname, md5(pg_get_constraintdef(oid))
  from pg_constraint
  where connamespace in ('public'::regnamespace, 'private'::regnamespace)
  union all
  select 'index', schemaname || '.' || indexname, md5(indexdef)
  from pg_indexes
  where schemaname in ('public', 'private')
  union all
  select 'trigger', tgrelid::regclass::text || ': ' || tgname, md5(pg_get_triggerdef(oid))
  from pg_trigger
  where not tgisinternal
    and tgrelid in (select c.oid from pg_class c where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace))
  union all
  select 'cron job', jobname, md5(schedule || command) from cron.job
)
select kind, count(*) n, md5(string_agg(name || ':' || def, ',' order by name collate "C")) hash from objs group by kind order by kind;
