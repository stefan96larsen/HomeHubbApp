# Refactor plan: a shared data layer (no visible change)

Goal: new modules and changes take less time, without changing anything the family sees (screens, texts, timing,
offline behaviour). Agreed with the owner 5 Dec 2026 after an architecture review and a second, independent review.
**One PR per step, in this order**; every PR ships on its own.

## Rules for every step

- **No visible change.** `npm run shots -- --compare origin/main` (after `git fetch origin main`) must report every screen identical. A difference is either
  fixed or named in the PR and approved by the owner.
- **Tests before moving code.** Behaviour that is about to move gets characterisation tests on today's code first.
- **One hook per PR** when moving data hooks; Liste (the shopping list) last and alone.
- **Behaviour checklist in the PR** for each moved hook: when it reads again (resume, pull to refresh, page shown,
  realtime reconnect, online), storage keys, when the offline copy is saved, `pending`/"Gemmer…" semantics, error texts.
- Error texts stay word for word (there are four different "offline" texts on purpose; don't merge them).

## Steps

1. ✅ **Screenshot harness** — `npm run shots` (`scripts/shots.mjs`, made-up family in `scripts/shots/fixtures.mjs`):
   fake Supabase (REST, auth, realtime), frozen clock, seeded `Math.random`, dark + light, online / offline / loading;
   `--compare <ref>` builds the ref in a temporary worktree and diffs every screen.
2. ✅ **Characterisation tests of the offline queues** (`useShopping.test.ts`, `useTodo.test.ts`, 31 in all): send order,
   one at a time, backoff 2 → 4 → … → 30 s and its reset, nothing scheduled after unmount, pull to refresh waits for
   the run, a change queued during the re-read joins the same run, refused changes counted and not applied, offline
   changes kept and sent on reconnect, and what differs (Liste: upsert-ignore-duplicates, 23503 retried without the
   store, a sync run with an empty queue, live events replayed over an older read; Opgaver: 23505 = saved, the login
   renewed on every run, a read repeated when a live event arrived during it, at most three reads). Also: a send still
   on its way when the page closes schedules nothing, a saved change shows before the re-read, resume sends then reads,
   a realtime reconnect reads again. Each was checked by breaking the code
   on purpose. Hooks are tested with `src/test/fakeSupabase.ts` (a fake client: records every query, holds answers
   back, plays realtime events) in a `happy-dom` test environment.
3. ✅ **`createOfflineQueue`** (`core/offlineQueue.ts`: the engine without React, plus the `useOfflineQueue` hook;
   Opgaver moved in #58, Liste in its own PR after it) with options for the real differences: flush with an empty queue
   (Liste re-reads and shows "Gemmer…", Opgaver doesn't), `getSession()` only when something is queued or always,
   `repair(op, error)` (Liste's 23503 retry without the missing category/store), thrown errors caught. **Intended
   change, named in the PR:** a thrown error in Liste's send (rare: supabase-js returns network errors) used to reject
   the run, and nothing retried it until the next trigger; the engine now retries it like a returned network error, as
   Opgaver did.
4. ✅ **Small data parts in core**: `useCachedState(key, fallback, { keep, read, write })` and `isKept(key)` (`core/storage.ts`),
   `useRefetchOn(fetch, { mount, resume, refresh })` (`core/refresh.ts`; a page that stays mounted keeps `usePageShown`
   from ui, since core can't import ui), `householdChannel(...)` with the unfiltered-DELETE handling, and a pure,
   tested `liveLog` (Liste's replay of live events that arrive during a read) for Liste's stale answers (Opgaver, Økonomi and Forbrug keep their own `changeSeq` check). Each page
   keeps exactly the triggers it has today. Økonomi, Forbrug, Madplan, one per PR. ✅ Økonomi (#60, 9
   characterisation tests in `useEconomy.test.ts`). ✅ Forbrug (#61, `useSpending` and `useListKeys`, 10 tests in
   `useSpending.test.ts`; `useCachedState` got `read`/`write` for its trimmed copy and old receipts' defaults; the
   known bug below is pinned by a test and kept as it is). ✅ Madplan (#62, `useMeals`, 9 tests in `useMeals.test.ts`; the
   first user of `householdChannel` in `core/realtime.ts`; its dishes get `withRecipeDefaults` via `read`). ✅ Opgaver
   (#63, `householdChannel`, `useCachedState` with `keep: loaded`, `useRefetchOn` for send-then-read; 5 more tests in
   `useTodo.test.ts`: live changes, deletes by id and other families' ignored, the kept copy). ✅ Liste
   (#64, `householdChannel`, `useCachedState`, `useRefetchOn`; 7 more tests in `useShopping.test.ts`: subscriptions, live
   changes and deletes incl. a delete replayed over an older read, the kept copy, no family). ✅ `liveLog` (`core/liveLog.ts`, pure, 5
   tests): Liste's replay of live changes over an older read.
5. ✅ **Shared categories and stores** (one cache, reading the old `spending-categories:` / `spending-stores:` keys once
   as a fallback; `useStoreSettings` stays online-only), the shared "is it already on the list" lookup for
   `addItem` and `addToList` (only the lookup: their patches differ), `capitalize` (no trim), `useOnResume`,
   `useToday({ tick })` for Opgaver and Madplan only (Økonomi and Forbrug keep computing the date per render).
   One PR each. ✅ Categories and stores (`core/catalog.ts`: `readCategories`, `readStores`, `useKeptCatalog`;
   `useCachedState` got `formerKey`; Liste, Forbrug and the store settings read through it). ✅ `findOnList`
   (`core/onList.ts`, for `addItem` and `addToList`) and `capitalize` (`core/text.ts`, every copy in the app; the Worker keeps its own). ✅ `useOnResume` (`core/refresh.ts`; ShoppersNow, and
   `useRefetchOn`'s resume) and `useToday({ active, every })` (`core/today.ts`; Opgaver every minute, Madplan just
   after midnight, which also moves the shown week if it was the current one).
6. ✅ **Template, guardrails, docs**: `new:module` generates the new pattern; `check-architecture.mjs` refuses
   `visibilitychange`, `localStorage` and `supabase.channel` in modules (use the core parts); ARCHITECTURE.md data
   patterns updated; finished plans archived (mascot rules move to UI-GUIDE.md).
   ✅ Template and guardrails (`new:module` makes a hook on `useCachedState` + `useRefetchOn`; rule 5 in
   `check-architecture.mjs`; ARCHITECTURE.md → Data patterns). ✅ Finished plans archived in `docs/archive/` (the Homie plan; Økonomi stays active until phase 5); mascot rules in
   UI-GUIDE.md → The toast mascot.
7. **(Optional) generated database types** (`createClient<Database>`), stamped with the last migration number so
   `check-migrations.mjs` can tell when they are stale. jsonb columns and RPC arguments keep their domain types.

## Known bugs found on the way (fixed only with the owner's OK, each in its own commit)

- **Forbrug** saves its offline copy before the first read has worked: a first start without signal stores `[]`, and
  the next start shows "Ingen kvitteringer endnu" instead of loading.
- **Madplan** has the same: a first start without signal keeps `[]` as its dishes, so the next start shows the empty
  page at once instead of loading (pinned by a test in `useMeals.test.ts`; the fix is `keep: loaded`).
- **Liste**: a change the queue just saved goes straight into the server copy, bypassing the live-event log, so a
  read that started before it can show the old row for a moment.

## Not doing

React Query / Zustand (the offline queue is the hard part and stays ours), a router, a CSS rewrite, splitting big pages
before they are touched for a feature, and re-reading fewer tables after Liste's queue drains (it changes timing).
