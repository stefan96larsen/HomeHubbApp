-- Applied 30 Nov 2026 as `revoke_rpc_execute_rls_auto_enable`.
-- public.rls_auto_enable() is the event-trigger function behind `ensure_rls` (auto-RLS on new public tables).
-- It is security definer and was callable through /rest/v1/rpc by anon and signed-in users. The event trigger
-- keeps working without these grants.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
