-- The admin-users Edge Function runs with the service role. This project does not grant new tables
-- to any API role automatically, so the function could not read members (every admin got 403).
-- Grant exactly what the function does: read the family and change roles; write and mark its log.
grant select on public.members to service_role;
grant update (role) on public.members to service_role;
grant select, insert on public.admin_log to service_role;
grant update (action, target) on public.admin_log to service_role;
