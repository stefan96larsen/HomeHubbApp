## What and why

<!-- One or two sentences: what changes for the family, and why. -->

## Checklist

- [ ] CI is green (format, lint, types, tests, database guardrails, database tests, build, audit, secret scan)
- [ ] Claude review comments are addressed or answered
- [ ] New database tables: RLS enabled, explicit grants, household-scoped policies, migration file added in `supabase/migrations/`, rows for both test families in `supabase/tests/_seed.sql`
- [ ] No secret keys in code (only the publishable Supabase key is allowed)
- [ ] New logic has unit tests
- [ ] Tried on a phone-sized screen (dark and light)
