-- Supabase's default privileges also hand `authenticated` TRUNCATE, REFERENCES and
-- TRIGGER on every new table. The Data API can't use them, but TRUNCATE bypasses
-- RLS, so strip them from all tables and from future ones (least privilege).
revoke truncate, references, trigger on all tables in schema public from authenticated, anon;
alter default privileges in schema public revoke truncate, references, trigger on tables from authenticated, anon;
