# Homie (technical name: homehubb) — agent brief

Audience: agents only; there is no README. Read with `docs/ARCHITECTURE.md` (folders, layers, module contract, RLS
template) and `docs/UI-GUIDE.md` (screens, kit, tokens). Active plans: several families `docs/FAMILIES-PLAN.md`; Økonomi (phase 5, Regninger, is left) `docs/OEKONOMI-PLAN.md`; the shared data layer refactor `docs/REFACTOR-PLAN.md`. Finished plans (their decisions and history) are in `docs/archive/`: the Homie rebrand.
Details live in the code and `supabase/migrations/`; this file holds only decisions, invariants and facts the code
doesn't show.

## Goal and hard constraints

- Private family hub (all iPhones, Denmark, **Danish UI**) in areas: **Indkøb** (Liste, Forbrug, Madplan),
  **Økonomi** (Konto, Oversigt; only for admins = the adults) and **Opgaver** (the family's to-do list; everyone). Hjem (area tiles) only for someone who sees more than one area; the app reopens where it was left.
- **No paid Apple Developer account** → PWA only (Safari → Add to Home Screen). No App Store, TestFlight or sideloading.
- **Free tier first** (limits below). Then privacy (no tracking, zero-retention AI, nothing sold or used for training),
  then performance (small, fast app).
- Technical names stay `homehubb` (repo, Worker, workers.dev URL, `hh-*` storage keys, admin-users CORS): renaming
  breaks installed apps.
- The repo is **public**: never commit secrets, real e-mails, names of family members or data from the database.

## Roles and workflow

- **Owner (Stefan)** decides features and priorities. **Claude** designs, builds, reviews and **merges PRs itself**
  when CI + Cloudflare checks are green and review findings are addressed; `main` deploys automatically.
- **Review loop:** before the PR, run `npm run check` + `git fetch origin main && npm run shots -- --compare origin/main` (look at the changed screens) + `npm run db:test` when `supabase/` changed, while one fresh review agent reads the diff
  against the guidelines below (real findings only, with a concrete failure scenario); fix in one batch. Open the PR →
  a second fresh review agent reads the whole PR diff once (Copilot reviews are off, owner 4 Dec) → fix in one commit,
  merge when green. Another round only after a large rework or a security/data-loss fix. Previously missed mediums on unchanged code: fix if quick, else follow-up.
- **Message the owner** (don't just log) for: security issues or suspected exposure; data-loss risk; usage above ~70 %
  of a free-tier limit; outages or a broken `main`; anything that costs money; irreversible actions (dropping
  tables/columns, deleting real data, deleting deployed functions).
- **Migrations:** new file `supabase/migrations/NNNN_name.sql` (never edit an applied one; numbering, immutability
  and destructive steps are checked by `check-migrations.mjs`), applied with Supabase MCP `apply_migration` **only with
  the owner's approval in chat**, committed in the same PR. Order: (1) `npm run db:test` green (CI runs it too: every
  migration on a fresh Supabase database + the pgTAP tests in `supabase/tests/`); (2) dry run on production with
  `execute_sql`: `begin; <migration>; rollback;` (catches what only real data breaks, e.g. a new constraint);
  (3) `apply_migration`; (4) `get_advisors` (security + performance), fix new findings; (5) the repo must match the
  database: run `supabase/tests/fingerprint.sql` with `execute_sql` and compare with `npm run db:test -- --fingerprint`
  (same rows = no drift in what it covers; production matched the repo exactly on 7 Dec, after 0032), and
  pull anything applied outside the repo. A migration that drops/truncates/deletes/retypes needs a
  `-- destructive-ok: <why; owner approved, date>` line, and a `pg_dump` first (no backups on Free). Pull request
  CI doesn't re-run when main moves: if main gained a migration since the last run, merge main in first.
- **Edge Functions:** source in `supabase/functions/<name>/`, deployed with Supabase MCP `deploy_edge_function`. There
  is no `supabase/config.toml`: `admin-users` must be deployed with **`verify_jwt: false`** (it checks the token itself).
  `fetch-offers` is still deployed as a retired stub (no source in the repo).
- **Tests only where they earn their keep:** parsing (utterances, amounts, receipts, recipes), money and period math,
  list/plan merging, the offline queue, privacy/URL filters, permission rules. Add a regression test when fixing a bug
  there. Data hooks: `renderHook` with the fake client in `src/test/fakeSupabase.ts` (see `useTodo.test.ts`). Database
  rules (RLS, grants, triggers, RPCs): pgTAP in `supabase/tests/*.test.sql` with the two made-up families in
  `_seed.sql`; `catalog` and `households` check every table and function automatically (a new household table only
  needs seed rows); a rule beyond "members of the family" (admins only, own rows, a new RPC) gets a test. No tests for trivial code. New module: `npm run new:module -- <id> "<Title>"`.
- **Dependabot:** npm updates weekly (3-day cooldown against hijacked releases), security updates at once (Settings →
  Code security: alerts + security updates on, the owner gets the alert e-mails). `dependabot-merge.yml` squash-merges every
  Dependabot npm PR whose CI jobs and Cloudflare build are green, every update patch/minor and every commit Dependabot's.
  It runs when CI or Cloudflare finishes on a Dependabot branch and every 2 h, and looks at all open ones. A PR may be
  behind main (Dependabot ignores `@dependabot rebase` from `github-actions[bot]`: "only users with push access", seen
  10 Dec; owner chose this over a PAT), so after a merge it starts CI on main (`workflow_dispatch`); CI's `main-status`
  job opens the issue "main er rød: CI fejler" (assigned to the owner) when main is red and closes it when green; majors and Actions
  bumps wait for Claude (check they build, read the changelog, merge). `security-check.yml` (Tuesdays) opens/updates the
  issue "Sikkerhed: pakker skal opdateres" for `npm audit` high+ or Dependabot PRs open > 7 days, and closes it when
  clean. TypeScript majors are ignored (typescript-eslint doesn't support TS 7 yet). Accepted: moderate glob/minimatch
  findings inside `vite-plugin-pwa` → workbox-build (build-time only; npm's "fix" is a downgrade).

## Review guidelines (priority order)

1. **Data leaks between households / to anon** — every table: RLS on, explicit `grant … to authenticated` (never `anon`,
   except `public.ping()`), policies via `private.is_member(household_id)`; `security definer` ⇒ `set search_path = ''`
   and not callable by `anon`/`authenticated` unless that is the point.
2. **Secrets** — only the Supabase publishable key in code. No `service_role` / `sb_secret_` / API keys (CI scans).
3. **Lost or duplicated data** — offline queue (`src/core/offlineQueue.ts`; Liste's ops in
   `src/modules/shopping/queue.ts`) idempotent; client-generated ids; never `upsert` an update (RLS insert check fails
   for rows added by someone else).
4. **Unhandled promises** — every Supabase call awaited or `void`ed, `error` handled.
5. **Architecture** (`docs/ARCHITECTURE.md`) — modules talk only via core/ui, data access in `use*.ts` hooks, new tables
   follow the RLS template, pure logic unit-tested; extend existing patterns.
6. **UI guide** (`docs/UI-GUIDE.md`) — kit components only (a one-off duplicate of a kit component is a finding), main
   action at the bottom, tap targets ≥ 44 px, dark + light, kit `<Icon>`s (no emoji), short verb-first Danish labels.
7. Everything else is a nit — mention briefly or skip.

## Security invariants

- **Frontend** uses only the project URL + publishable key (`src/core/config.ts`, public by design; env overrides
  `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY`).
- **Only exception: Edge Function `admin-users`** reads the secret key from its own environment. It must keep: token
  checked with `auth.getUser`; caller is `members.role = 'admin'`; every target in the caller's household; household keeps
  ≥ 1 admin (also DB trigger `members_keep_an_admin`); no self-removal; an app owner's account is changed only by that owner (also their two-step login); CORS only app/previews/localhost; every action
  written to `admin_log` **before** the change; passwords never logged or returned; a removed member's receipt photos go
  to the admin first (`admin_reassign_photos`, service role only). App owners may act on another family via
  `household_id` (also logged in `owner_log`; photos go to one of that family's admins) and on whole families
  (`families`, `create_family`, `delete_family`: log → ban accounts → remove photos → `admin_delete_household` → delete
  accounts). No other code may use the secret key.
- **Sign-up is invite-only.** Dashboard: public sign-ups off, "Confirm email" off (default SMTP sends nothing, so no
  e-mails ever). DB: `private.handle_new_user` rejects a new auth user unless (a) `admin_log` has a `create` row with that
  e-mail from the last 10 min (written by `admin-users`; only service role can insert) or (b) the e-mail is in
  `private.allowed_emails` (single-use: consumed on sign-up on either path, 0025); the user joins that row's household,
  and an account without a household is refused (0025; there is no "first household" fallback). Add people in-app: Settings → Administrér familien.
  Changing either side of this handshake (the audit-first order in `admin-users` or the trigger) breaks "Tilføj person".
  This is defence in depth, **not** enough on its own: keep public sign-ups off (authorization is by e-mail, so with
  sign-ups on, someone could register an invited/just-logged e-mail first).
- **Two-step login (TOTP):** anyone turns it on in Settings → Sikkerhed; only an admin turns it off (Administrér
  familien → person → Totrinsbekræftelse, which can also require it). `app_metadata.mfa_required` (written only by
  `admin-users`: `set_mfa` by admins, `mfa_lock_self` by the person after set-up) is the lock: required + no code ⇒ the
  app shows only the set-up screen, so removing your own code through the API just asks you to set it up again.
  `set_mfa` off deletes every factor first, then clears the flag (so `mfa_lock_self` can't re-set it; a failed step leaves the person asked to set it up again, not locked out). Every admin action needs an `aal2` token when the caller has a code (`needsCodeFirst`), so a password alone can't turn it off. Code in
  `src/core/mfa.ts` (reads the stored session: no network, no flash). The phone sees admin changes at the next token
  refresh (≤ 1 h). **UI only so far:** no RLS requires `aal2` yet. Lost phone: admin turns it off.
- **Several families (0025):** `public.app_owners` (SQL only) may manage every family through `admin-users`, but sees
  only names, people and logins of other families; their data stays member-only. Owner actions are logged in
  `public.owner_log` (survives a deleted family). `admin_create_household` / `admin_delete_household` are server-key only.
- **members:** the app may update only `display_name` / `color` / `figure_sex` / `birth_year` (column grant; the last two
  pick the toast figure, 0020_member_figure); colours are unique per household (`lower(color)` index); an admin editing
  someone else's profile is logged by `log_profile_edit`; roles change only through `admin-users`.
- **Receipts:** Worker privacy filter (`worker/privacy.ts`) drops payment/card/terminal/member/cashier/contact lines and
  cuts card numbers, 6+ digit runs, CPR, phones and e-mails; `cleanReceipt()` in the app repeats the line filter.
  Photos: app shrinks to ≤ 1100 px JPEG (~100 KB); private bucket `receipt-photos/<household>/<receipt>/<n>.jpg`
  (≤ 400 KB, JPEG only, storage RLS per household), viewed via 10-min signed URLs, deleted after 30 days by a sweep
  when Forbrug opens. `payment_cards` hold nicknames only (refuse 6+ digit runs).
- **Worker** (`worker/`, `/api/*`) holds no secrets, never writes the DB or stores photos, checks the caller's session via
  `/auth/v1/user`. Recipe links: `safeUrl` (public http(s) only; no IPs/localhost/ports/credentials; every redirect
  re-checked, ≤ 3), 8 s / 3 MB, no cookies.
- **Accepted advisor findings** (don't "fix"): `public.ping()` is anon-callable security definer (keep-alive);
  leaked-password protection is off (Pro plan only); `private.heartbeat` / `private.offer_fetch` / `private.allowed_emails` / `private.usage_daily` have RLS
  without policies (owner-only on purpose).

## Data invariants (non-obvious; schema in migrations)

- **Økonomi (0026, 0029–0031):** separate from food: Forbrug stays its own page, "Madbudget" is a plain post the
  family sets, no automatic link between them (owner, 4 Dec). `economy_accounts` = accounts the family makes (name, unique per household; owner:
  null = fælles, else one person). `economy_items` = every income/expense/transfer, once or regular (`every`,
  `start_on` = first payment), on an account (`account_id`, composite FK so same household; an account with posts can't
  be deleted). A transfer (`kind = 'transfer'`) goes from `account_id` to `to_account_id`: taken off one, added to the
  other, so the family's total counts it once. The household's admins (= "the adults", `private.is_admin`) read and
  write every account and post (owner, 5 Dec); nobody else sees accounts. `owner_id`/`member_id` on posts are legacy
  (pre-0030; a before-insert trigger puts old phones' posts on the matching account); the app doesn't write them.
  Removing a person keeps their posts and accounts (owner set null, 0031; owner wants data recoverable). Children's
  access to posts (0029's own-rows branch) is undecided by the owner: leave it. A regular post's `pay_day`: `date`
  (start_on's day), `first_bank` / `last_bank` (weekends + Danish bank holidays skipped, `bankDay`, tested). Pages: Konto (one account, picked at the top) and Oversigt (all accounts; add/rename/re-own/delete). Month math
  `accountMonth` in `src/core/economy.ts` (tested).
- **Opgaver (0027, 0028):** `todo_items` = one shared list per household (name, done, optional `note`, `due_on` date
  and `assignee_id`); every member, children too. The assignee must be in the same household (insert/update policies,
  like `economy_accounts.owner_id`). Open tasks sort by deadline (nearest first), then newest; the row shows the days
  left (`dueText`, tested). No repeats yet. Offline queue in `useTodo.ts` (ids made on the phone; a resent insert's
  `23505` counts as saved; updates as `update`, only the changed fields).
- **Drift og brug (0032):** Settings → Drift og brug, app owners only (`public.app_stats()` → `private.app_stats()`,
  checks `private.is_app_owner()`). Anonymous by construction: `private.usage_daily (day, metric, n)` has no household
  or person, only counts (statement-level insert triggers on shopping_items, spending_receipts, meals_dishes,
  todo_items, economy_items; a failed count never blocks the change) and a daily snapshot (pg_cron job `usage-snapshot`,
  21:50 UTC, in the database: not one of Cloudflare's Cron Triggers). Never add a split by family or person, names,
  items or amounts (owner, 7 Dec). Egress, Worker requests and Workers AI need secret keys: the sheet links to the
  dashboards instead.
- Amounts in øre. A receipt's total wins over its lines. `spending_receipts.card_id` → `payment_cards` via composite FK
  `(card_id, household_id)`, `on delete set null (card_id)`.
- Meals change only through RPCs `meals_save_dish` (old 4-arg version kept for older phones) and `meals_apply` (one
  transaction, per-household lock, compare-and-set against what the phone read; `40001` = re-read and retry). Meal
  changes are blocked while the shopping queue has unsaved changes. Planning a dish puts **nothing** on the list; the
  family picks what they're missing in the day sheet (`setListItems`, re-plans the row with new contributions). "On the
  list" = live contributions only (`liveKeys`: unbought row, same tag and name), never the raw contribution list. Ticking off a row clears `meal_tag` / `from_meal`
  (trigger), so old plans can't touch it. `removeDish()` never touches bought rows or amounts the family added.
- **Offers are paused:** tables and `private.offers_tick()` kept; fetching runs in the DB via pg_net (Edge Functions get
  401 from tjek). Re-enable: `select cron.schedule('fetch-offers', '*/5 5 * * 1,4', 'select private.offers_tick()');`
  and restore the UI from git history before migration 0005.

## Infrastructure and free-tier limits

- **Supabase:** project "Homie", ref `wxhxahlpatcsiteurcza`, eu-west-1, Free plan: 500 MB database, 1 GB file storage,
  5 GB egress (+ 5 GB cached), 50 MB max upload, **no backups**, pauses after 1 week idle. Auto-grant on new tables
  **off** (explicit grants, incl. `service_role` for anything an Edge Function touches); auto-RLS **on** (event trigger
  `ensure_rls`). Usage: dashboard → Usage, or `select pg_size_pretty(pg_database_size(current_database()));`.
- **Keep-alive (two independent runners):** the Worker's Cron Trigger (`wrangler.jsonc`, daily 04:41 UTC,
  `scheduled()` in `worker/index.ts`) and `.github/workflows/keep-alive.yml` (every 2nd day) both call `public.ping()`.
  Cloudflare is the primary: GitHub disables scheduled workflows in public repos after 60 days without repo activity.
  Check: `select pinged_at, count from private.heartbeat;`. If the project paused anyway: dashboard → Restore project.
- **Cloudflare (Free):** Workers static assets, Worker `homehubb` (name must match `wrangler.jsonc`); 100k Worker
  requests/day (only `/api/*` counts). Cron Triggers: 5 per account. Workers AI `@cf/mistralai/mistral-small-3.1-24b-instruct`: 10,000 neurons/day,
  resets 00:00 UTC, over the limit calls fail (no charge). Workers Builds: 3,000 build minutes/month, 1 build at a time.
  Build command `npm run check` (failing checks = no deploy). `main` → https://homehubb.stefan96larsen.workers.dev;
  branches → preview URLs. One Cloudflare Secret: `SUPABASE_PUBLISHABLE_KEY` (keep-alive only; type
  Secret, because `wrangler deploy` replaces Text variables with those in `wrangler.jsonc`). Rollback: Worker → Deployments → earlier version, or revert on `main`;
  phones update via the service worker.
- **CI:** Prettier, ESLint `--max-warnings 0`, tsc (app + worker), Vitest, `check-migrations.mjs`,
  `check-architecture.mjs`, build, `npm audit` (runtime, high+), gitleaks; in parallel the `database` job (`npm run db:test`, ~1 min). Copilot reviews are off (a review agent does it); `claude-code-review.yml` needs secret
  `CLAUDE_CODE_OAUTH_TOKEN` (missing → skipped). No branch protection on the free plan: always branch → PR → green → merge.
- **Stack:** Node ≥ 22, Vite + React 19 + TypeScript 6, `vite-plugin-pwa`, supabase-js with Realtime.
- **Local:** `npm run dev` (5173). Screenshots: `npm run shots` (`scripts/shots.mjs`: builds, serves, fakes Supabase with
  the made-up family in `scripts/shots/fixtures.mjs`, frozen clock; output in `.shots/`, git-ignored); `-- --compare origin/main` (after `git fetch`)
  also shoots `main` and lists every screen that differs. Needs Playwright + Chromium (pre-installed in cloud sessions);
  not part of `npm run check`. A new screen or table: add it to `PAGES` / the fixtures. Database tests: `npm run db:test`
  (`scripts/db-test.mjs`: Docker, pinned `supabase/postgres` 17 + Supabase Auth's migrations, `_platform.sql` mirrors
  the dashboard settings and storage tables; ~5 s once images are pulled; `-- <name>` runs one file, `--keep` leaves the
  database up, `--extra=draft.sql` tries a draft). Not part of `npm run check` (Cloudflare's build has no Docker).

## Open items

- [ ] Bind admin-created sign-ups to a server-only credential (e.g. `app_metadata` set by `admin-users`) instead of
      e-mail + time (PR #23 review).
- [ ] No backups on Free: add a nightly `pg_dump` (GitHub Actions, encrypted, not committed) or move to Pro.
- [ ] Verify end-to-end on a real iPhone; adjust store layouts in Settings.
- [ ] Add `CLAUDE_CODE_OAUTH_TOKEN` to turn on AI review.
- [ ] `delete_family` race (PR #29 review): a person added to the family in the same moment can survive as an account
      without a family. Fix (migration, needs approval): `admin_delete_household` locks the household row and returns
      the deleted members' ids, so a concurrent member insert is either included or fails its foreign key.
- Follow-ups: `private.usage_bump` should `set lock_timeout = '200ms'` (PR #74 review): `exception when others` doesn't
  catch a statement timeout, so a transaction holding a day's counter row for > 8 s would make other inserts fail
  instead of only losing the count (migration, needs approval). `setListItems` re-inserts the plan row, so `meals_apply` bumps `use_count` on every list change (picker
  order drifts); fix with a `plan_update` op (migration, needs approval). "Mest købt" counts receipt lines, not units;
  self-service password change for members; `meals_save_dish` update-only flag so a stale editor can't recreate a dish
  deleted elsewhere; two-step login for everyone, then restrictive RLS that requires `aal2` for people who turned it on
  (and admins); migration needs approval. Later ideas from the archived Homie plan: Madplan i kroner (ingredient ↔
  receipt-line matching), Easter decoration.
