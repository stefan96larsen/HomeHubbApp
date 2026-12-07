# Homie architecture

Homie is one app made of **modules** (Shopping today; Meal plan, Chores … later).
The rules below keep every module looking and working the same, and keep the code easy to extend.
Rules marked **[CI]** are enforced by `scripts/check-architecture.mjs` / `scripts/check-migrations.mjs` and fail the build.

## Folder layout

```
src/
  core/        app-wide logic: Supabase client, session, offline storage, theme, types, module contract
  ui/          the UI kit: tokens.css (all colours), ui.css, and components (Button, Sheet, Card, …)
  app/         the shell: App (top bar, tabs), LoginPage, SettingsPage, modules.ts (registry)
  modules/
    shopping/  one folder per feature
  test/        test support only (fakeSupabase: a fake client for hook tests); only *.test.ts may import it [CI]
  main.tsx     entry point
supabase/migrations/   numbered SQL migrations (never edit an applied one; add a new file) [CI]
supabase/tests/        pgTAP database tests, the two test families (_seed.sql), schema fingerprint [CI]
docs/          this file and the UI guide
scripts/       guardrails and the module scaffold
```

## Layers: who may import whom [CI]

| From ↓ / may import → | core | ui                 | app | a module                                |
| --------------------- | ---- | ------------------ | --- | --------------------------------------- |
| **core**              | ✓    | –                  | –   | –                                       |
| **ui**                | ✓    | ✓                  | –   | –                                       |
| **app**               | ✓    | ✓ (via `ui/index`) | ✓   | only its **index** (`src/modules/<id>`) |
| **a module**          | ✓    | ✓ (via `ui/index`) | –   | only **itself** (never another module)  |

Code two modules both need goes into `src/core` (logic) or `src/ui` (visuals).

## The module contract [CI]

A module is a folder `src/modules/<id>/` with:

| File                       | Purpose                                                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                 | **The only public file.** Exports `<id>Module: HubModule` (`id` = folder name).                                         |
| (opt) more pages           | Two pages over the same data (Økonomi: Konto, Oversigt) stay one module: export another `HubModule` with `id` `<id>-…`. |
| `<Name>Page.tsx`           | The main screen, receives `{ householdId }`.                                                                            |
| `<Name>Settings.tsx` (opt) | Cards shown on the Settings screen (`HubModule.Settings`).                                                              |
| `use<Thing>.ts`            | **All data access** (Supabase, realtime, offline cache). Components never call Supabase.                                |
| `<logic>.ts`               | Pure functions (no React/Supabase); tested where a bug would be silent or costly.                                       |
| `<id>.css`                 | Styles; **every class starts with `.<id>-`**, colours only via tokens.                                                  |

Register it in `src/app/modules.ts`. Easiest: `npm run new:module -- <id> "<Title>"` generates all of the above, already passing every check.

## Data patterns

**[CI]** Modules use the core parts below: `localStorage`, `visibilitychange` and `.channel(` are refused in `src/modules` (comments and tests aside). `npm run new:module` generates a hook on `useCachedState` and `useRefetchOn`.

- **Hooks own data.** `use<Thing>(householdId)` loads, subscribes to realtime with `householdChannel` (`core/realtime.ts`: changes filtered by `household_id`, deletes by id since Realtime can't filter them (never set replica identity full on these tables: other families' deleted rows would then arrive whole), a read on every (re)connect; Madplan's `useMeals.ts` is the example), and exposes actions. Against a read answer older than what is shown: Liste replays the live changes that arrived during the read with `createLiveLog` (`core/liveLog.ts`); Opgaver, Økonomi and Forbrug drop the answer, or read again, when a change on the phone overtook it (`changeSeq`). Every Supabase call is awaited or `void`ed and its `error` handled.
- **Time and the front.** In a module, run something when the app comes back to the front with `useOnResume` (`core/refresh.ts`), not a `visibilitychange` listener of its own (core and app code that reacts to going hidden keeps its own). A page that must move on over midnight while open uses `useToday` (`core/today.ts`; Opgaver, Madplan); Økonomi and Forbrug compute the date on every render, which is enough there.
- **Offline first where it matters in the store.** Keep a copy with `useCachedState` (`core/storage.ts`; `keep: false` until the first read has worked) and queue writes with `useOfflineQueue` (`core/offlineQueue.ts`: sent in order, retried with backoff, refused changes counted; client-generated ids, idempotent inserts, updates as `update`, never `upsert`). Opgaver (`useTodo.ts`) is the small example of the queue; Økonomi (`useEconomy.ts`) of the kept copy. Liste, Forbrug and the store settings read the family's categories and stores through `core/catalog.ts` (Liste and Forbrug share one kept copy); Madplan's guess of a new item's category still reads them itself.
- **Refetch on resume.** iOS freezes web apps in the background: `useRefetchOn(fetchAll, { mount, resume, refresh })` (`core/refresh.ts`) reads again on mount, when the app comes back and on pull to refresh; also on realtime `SUBSCRIBED`, and `usePageShown` (ui) for a page that stays mounted. Økonomi (`useEconomy.ts`) is the small example.

## Database pattern [CI]

Every new table follows this template (copy into a new `supabase/migrations/NNNN_<name>.sql`):

```sql
create table public.<module>_things (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  -- … columns …
  created_at   timestamptz not null default now()
);
create index <module>_things_household_idx on public.<module>_things (household_id);

alter table public.<module>_things enable row level security;
create policy "members read"   on public.<module>_things for select to authenticated using ((select private.is_member(household_id)));
create policy "members add"    on public.<module>_things for insert to authenticated with check ((select private.is_member(household_id)));
create policy "members edit"   on public.<module>_things for update to authenticated using ((select private.is_member(household_id))) with check ((select private.is_member(household_id)));
create policy "members delete" on public.<module>_things for delete to authenticated using ((select private.is_member(household_id)));

revoke all on public.<module>_things from anon;
grant select, insert, update, delete on public.<module>_things to authenticated;
-- optional live updates:
alter publication supabase_realtime add table public.<module>_things;
```

- Tables are named `<module>_…` so it's obvious who owns them.
- `security definer` functions live in the `private` schema (not exposed) and `set search_path = ''`.
- Nothing is granted to `anon` except `public.ping()` (keep-alive).
- Give the table rows for both test families in `supabase/tests/_seed.sql`: `households.test.sql` then tries to
  read, add and move rows across families and evaluates every policy against the other family's rows, and
  `catalog.test.sql` checks RLS, grants and functions, with no test to write. A rule beyond the template (admins
  only, own rows, an RPC) gets its own `*.test.sql`.

## Quality gates

`npm run check` = Prettier · ESLint · TypeScript · Vitest · DB guardrails · architecture guardrails · build. CI runs the same plus `npm audit` and gitleaks, and `npm run db:test` (every migration on a fresh Supabase database, then the pgTAP tests), and Claude reviews each pull request against `CLAUDE.md` → _Review guidelines_.
