# Homie (formerly HomeHubb) — project brief (family hub PWA)

**Audience: agents only (owner's decision 30 Nov 2026).** No human reads the code, tests or docs. There is no README.
Document only what an agent needs to work safely here: this file, `docs/ARCHITECTURE.md` (code and DB rules) and
`docs/UI-GUIDE.md` (screen rules), which the review agents also read. Structure the code as you see fit; quality still
matters (correct, safe, fast), human readability for its own sake does not.

## Goal

A private app for our family (all iPhones, Denmark) to coordinate a **shared grocery shopping list** first,
then grow into a general "family hub" (meal plan, chores, shared calendar view, expenses, pantry…).
Hard constraint: **no paid Apple Developer account** → no App Store / TestFlight / sideloading.

## Decisions already made (and why)

| Topic              | Decision                                                                                                                                                                      | Reason                                                                                                                                                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App type           | **PWA** (installable web app: Safari → Share → Add to Home Screen)                                                                                                            | Free, works on all iPhones, no Apple account. iOS 26 opens every Home Screen site as a standalone web app. Web Push works for Home Screen web apps since iOS 16.4. Home Screen web apps work in the EU (Apple reversed its iOS 17.4 removal). |
| Backend            | **Supabase free tier** (Postgres + Auth + Realtime)                                                                                                                           | User's choice.                                                                                                                                                                                                                                |
| Inactivity pausing | Free projects pause after ~1 week of low activity → **scheduled keep-alive ping** every 2 days                                                                                | Daily family use usually suffices; ping covers holidays. Paused projects keep data and can be restored.                                                                                                                                       |
| Keep-alive runner  | **GitHub Actions cron in a PRIVATE repo**                                                                                                                                     | Public repos auto-disable scheduled workflows after 60 days without activity; private repos don't.                                                                                                                                            |
| Hosting            | **Cloudflare Workers (static assets)** connected to the private GitHub repo                                                                                                   | Free, works with private repos, builds on every push, preview builds per branch. Gives a `homehubb.<account>.workers.dev` HTTPS URL.                                                                                                          |
| Auth               | **Email + password**, accounts created manually by the admin; **"Confirm email" off**; **public sign-ups disabled** after creating family accounts                            | Supabase's default SMTP only delivers to project team members, so no magic links / confirmation emails.                                                                                                                                       |
| Rejected           | Sideloading with free Apple ID (7-day expiry, 3-app limit), TestFlight/AltStore PAL (need paid dev account), Home Assistant / KitchenOwl (not a platform for custom features) |                                                                                                                                                                                                                                               |

## Homie rebrand (owner's decisions 30 Nov 2026)

- The app is called **Homie**; its mascot and icon is a kawaii **toast** (sources in `docs/brand/`, PNGs rendered by `scripts/make-icons.sh`). Concepts: the "Homie – rebrand" design canvas; build order and rules: **`docs/HOMIE-PLAN.md`** (follow it phase by phase).
- Technical names stay **homehubb** (repo, Worker, workers.dev URL, `hh-*` storage keys, admin-users CORS): renaming them would break installed apps.
- iPhones cache the home-screen name and icon: after the rename each phone must remove the app and add it again (sign in again; let pending offline changes sync first).

## Working agreement (owner ↔ Claude), set 29 Nov 2026

- **Stefan is the owner**: decides features and priorities. **Claude orchestrates the tech stack**: designs, builds, reviews and
  **merges PRs itself** when CI + Cloudflare checks are green and the review (incl. bot reviewers' findings) is addressed;
  `main` deploys automatically. No owner approval needed for routine merges.
- **Review loop (owner's request 30 Nov 2026: quality without the waiting):** (1) before the PR, `npm run check` + Playwright
  screenshots while **one fresh review agent** reads the diff against the review guidelines below and reports only real
  findings (concrete failure scenario, no nits); fix them in one batch. (2) Open the PR; Copilot reviews **once**. Fix its
  findings in one commit, reply + resolve the threads, then merge when the checks are green; **no re-review for small
  fixes**. A second Copilot round only after a large rework or a fix touching security/data loss. New "previously missed"
  mediums on unchanged code: fix in the same commit if quick, otherwise note them as follow-ups instead of another round.
- **Draw the owner in** (message him, don't just log it) for: security issues or suspected data exposure; risk of data loss;
  free-tier limits getting close (Supabase DB/storage/egress, Workers AI daily neurons, Cloudflare builds/requests, GitHub
  Actions minutes); outages or a broken deploy on `main`; anything that would cost money; irreversible actions (dropping
  tables/columns, deleting real data).
- **Free tier first**, with privacy and performance as the priorities (no tracking, no data sold or used for training,
  zero-retention AI, small fast app).

## Supabase project settings (chosen at creation)

- Region: Europe (Frankfurt preferred)
- Data API: **enabled**
- "Grant API access to new tables automatically": **OFF** → every table needs explicit `grant ... to authenticated`
- "Enable RLS on new tables automatically": **ON**
- Postgres type: default Postgres (not OrioleDB)

## Security rules

- Frontend uses only the **Project URL + publishable (anon) key**. Never commit or use the `service_role`/secret key or DB password.
- **One exception (owner's decision 30 Nov 2026):** the `admin-users` Edge Function (`supabase/functions/admin-users`) reads Supabase's secret key from its own environment (injected by Supabase, never in the repo or app) to change e-mails/passwords and add/remove accounts. It must keep: token checked with `auth.getUser`, caller must be `members.role = 'admin'`, every target in the caller's household, the household keeps ≥ 1 admin, no self-removal, CORS only for the app/previews/localhost, every action written to `admin_log`, passwords never logged or returned; the database itself keeps ≥ 1 admin per household (trigger `members_keep_an_admin`, per-household lock), logs admins' renames (trigger `members_log_profile_edit`), and before removing someone the function hands their receipt photos to the admin (`admin_reassign_photos`, service role only). No other code may use the secret key.
- Every table: RLS on, explicit grants, policies limiting access to members of the same household.

## Review guidelines (used by humans and by the Claude PR review)

Flag, in this order of importance:

1. **Data leaks between households / to anonymous users** — every table: RLS enabled, explicit `grant … to authenticated` (never `anon`, except `public.ping()`), policies via `private.is_member(household_id)`. `security definer` functions must `set search_path = ''`.
2. **Secrets** — only the Supabase _publishable_ key may appear in code. No `service_role`/`sb_secret_`/API keys anywhere (CI scans for them).
3. **Lost or duplicated shopping data** — offline queue (`src/modules/shopping/queue.ts`) must stay idempotent; inserts use client-generated ids; never `upsert` an update (RLS insert check would fail for items added by someone else).
4. **Unhandled promises** — every Supabase call is awaited or explicitly `void`ed and its `error` handled.
5. **Consistency with the architecture** (`docs/ARCHITECTURE.md`) — modules only talk to each other through core/ui, data access lives in `use*.ts` hooks, new tables follow the RLS template, pure logic is unit-tested. Prefer extending existing patterns over inventing new ones.
6. **Consistency with the UI guide** (`docs/UI-GUIDE.md`) — screens built from the `src/ui` kit (Button, Sheet, Card, Chips, Field…), one-handed layout with the main action at the bottom, tap targets ≥ 44px, works in dark and light, kit `<Icon>`s (no emoji), short verb-first Danish labels in sentence case. A one-off component that duplicates a kit component is a finding: suggest adding it to the kit instead.
7. Everything else (naming, small refactors) is a nit — mention briefly or skip.

Every PR must pass `npm run check` (format, lint, types, tests, DB guardrails, architecture/UI guardrails, build).
**Tests: only where they earn their keep** (owner, 30 Nov 2026): logic where a bug would be silent or costly — parsing
(utterances, amounts, receipts, recipes), money and period math, list/plan merging, the offline queue, privacy and URL
filters, permission rules. Add a regression test when fixing a bug in such code. No tests for trivial code or placeholders.
New modules: `npm run new:module -- <id> "<Title>"`.

## Stack (v1 built 29 Nov 2026)

- Vite + React + TypeScript 6.0 (pinned: typescript-eslint does not support TS 7 yet), `vite-plugin-pwa` (manifest, icons incl. apple-touch-icon, service worker, offline cache)
- `@supabase/supabase-js` for auth, queries, and **Realtime** (postgres_changes) so checking off an item updates every phone instantly
- Mobile-first, compact UI for one-handed use in the store that should feel like a native, paid iPhone app: warm near-black dark mode by default ("Helt sort" = pure OLED black, per phone; cream light mode; Settings → Udseende), titles in SF Pro Rounded, one amber accent, thin line icons (no emoji); **UI language: Danish** (changed from English on 29 Nov 2026; the category guesser knows Danish and English item names)
- Layers `src/core` · `src/ui` (UI kit + design tokens) · `src/app` (shell) · `src/modules/<id>` (features, each exporting a `HubModule` from `index.ts`). See `docs/ARCHITECTURE.md` and `docs/UI-GUIDE.md`.
- Hosting: Cloudflare **Workers static assets** (`wrangler.jsonc`, Worker `homehubb`). Deploy pipeline = Cloudflare Workers Builds: every push runs **`npm run check`** as the build command (failing checks = no deploy); `main` → `wrangler deploy` → https://homehubb.stefan96larsen.workers.dev; other branches → `wrangler preview` → `https://<branch>-homehubb.stefan96larsen.workers.dev`. To ship a feature: branch → PR (CI + preview) → merge to main.
- Supabase URL + publishable key are committed in `src/core/config.ts` (public by design; env vars `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` override). No Cloudflare env vars needed.
- Supabase project: **HiveMind**, ref `wxhxahlpatcsiteurcza`, region eu-west-1

## Data model (v1, see supabase/migrations/)

- `households` (id, name, created_at)
- `members` (user_id → auth.users, household_id, display_name, color, role 'admin'|'member') — one row per family member. Migration 0016: only `display_name`/`color` are updatable from the app (column grant); members edit themselves, admins (`private.is_admin`) edit anyone in the household; roles change only through `admin-users`. `admin_log` (household, actor, action, target, detail, at) readable by admins. Settings → "Administrér familien" (admins only, `src/app/AdminSheet.tsx` + `useAdmin.ts`): rename, e-mail, new password ("Lav en" generates one), admin toggle, add person, remove from family. Migration 0020 (Homie): `figure_sex` ('mand'|'kvinde'|'andet') + `birth_year` (same column grant) → toast figure via `core/figure.ts` (`figureFor`), set in Settings → Din figur (`FigureSheet`); unique index `(household_id, lower(color))` (older duplicates re-coloured first; Settings greys out taken colours; 23505 → Danish message); `handle_new_user` picks the first free palette colour under a per-household lock; `log_profile_edit` also logs an admin changing someone else's figure (`set_figure`)
- `categories` (id, household_id, name, sort_order) — sorted in store walking order
- `shopping_items` (id, household_id, name, quantity, note, category_id, added_by, created_at, checked bool, checked_by, checked_at)
- `item_history` (household_id, name_key, name, category_id, use_count) — filled by trigger; powers suggestions, "Ofte købt" and remembered categories
- `favorites` (household_id, name, name_key, sort_order) — the family's fixed quick-add list (star button)
- `item_defaults` (household_id, name_key, quantity) — "Husk antal": item is added with this amount without asking; no row = the amount picker (1–5 / other) pops up
- `stores` (household_id, name, category_order uuid[], sort_order) — per-store walking order (Netto, Meny, Rema 1000, 365discount seeded)
- `offers` (**paused 29 Nov 2026**: removed from the app and cron job `fetch-offers` unscheduled in 0005; tables, data and `private.offers_tick()` kept — re-enable with the `cron.schedule` line in 0005) (Tjek offer id, dealer_id, dealer_name, heading, description, price, pre_price, quantity_text, image_url, run_from, run_till) — read-only for signed-in users; filled by `private.offers_tick()` (pg_cron job `fetch-offers`, Mon+Thu 05:00–05:55 UTC every 5 min; state machine idle→catalogs→offers using pg_net). `offer_runs` logs each run. `stores.tjek_dealer_id` links a store to its eTilbudsavis dealer (Netto 9ba51, Meny 267e1m, Rema 1000 11deC, 365discount DWZE1w).
  - Edge Functions can NOT reach squid-api.tjek.com (401), pg_net can — that's why fetching lives in the database. The `fetch-offers` Edge Function is a retired stub.
- `spending_receipts` (id client uuid, household_id, store_id → stores, store_name, bought_on, total_ore, scanned_by) and `spending_lines` (receipt_id, position, name, name_key, raw_text, quantity, unit, amount_ore net/may be negative, category_id) — migration 0007; amounts in øre; line insert/update policies also require the receipt to be in the same household. Photos (migration 0015, owner's decision 30 Nov 2026): a small copy per page (≤1100 px JPEG q0.6, ~100 KB) in the PRIVATE bucket `receipt-photos` at `<household>/<receipt>/<n>.jpg` (storage RLS: only members of that household read/add/delete; 400 KB, JPEG only), paths in `spending_receipts.photo_paths`; viewed via 10-minute signed URLs ("Se kvitteringen"); kept 30 days: once per app start the first to open Forbrug sweeps the household folder (`photosToDelete`: expired, orphaned or unreferenced files older than 1 h), driven by what is in storage so failed deletes are retried; deleting a receipt removes its photos first. The capture sheet says plainly that the photo itself still shows card digits/names
- Forbrug module (`src/modules/spending`): scan bar (camera / photo library) → each photo goes through `scanReceipt` (`core/image.ts` + `core/scan.ts`, tested: paper found on a 320 px thumbnail, straightened and cropped, shadows divided out, contrast stretched, grey JPEG ≤1600 px; no confident paper → plain shrunk photo as before; `unsureEdges`/`extendToFrame`: an edge with clearly brighter-than-table stuff past it (shaded paper, compared with the table beside the paper or past the opposite edge) is pushed out to the photo border instead of cropped, so a hard shadow can't cut the total off; photos are scanned one at a time and only the paper's bounding box is drawn, canvases released, for iPhone memory). Measured on 60 synthetic receipt photos through the model's 1540 px resize (bench outside the repo, Tesseract as reader): lines right 61 % → 81 % (83 % before the shadow guard); contrast without cropping, black-and-white, sharpening, gamma and a live camera/auto-shutter were left out (no gain / owner: only what helps) → capture session of 1–4 photos of one receipt (tap a photo to see it full size and "Slet billede"; the × on each thumbnail has a dark disc so it shows on white paper) → "Læs kvittering" → saved at once and opened for fixing (tap a line to edit, swipe to delete) → stats per week/month (total vs same point last period, categories with "Ikke fordelt", top items) and "Alle kvitteringer" archive (newest first). Totals use the receipt total; `cleanReceipt()` folds RABAT/PANT/multi-buy lines and drops TOTAL/MOMS/payment lines. Everyone in the household sees Forbrug (owner's decision).
- `payment_cards` (id client uuid, household_id, name 1–40 unique per household, is_default ≤1 per household, sort_order) — migration 0018; nickname only, never a number (`checkCardName` refuses 6+ digit runs). `spending_receipts.card_id` with composite FK `(card_id, household_id)` → `payment_cards(id, household_id)` `on delete set null (card_id)` (a card from another household can't be used; deleting a card keeps its receipts). `spending_set_default_card(p_household, p_card|null)` (security invoker, per-household lock) switches the default in one step. Forbrug: "Betalingskort" section (add/rename/default/delete via `CardSheet`), "Betalt med" chips in the capture sheet (default preselected), card dropdown on a receipt, "Alle kort / <kort> / Uden kort" filter over totals, categories, top items and the archive (`cards.ts`, tested). A card deleted on another phone meanwhile: the receipt is saved without it and the user is told.
- `meals_dishes` (id client uuid, household_id, name, name_key generated, use_count; unique per household+name_key), `meals_ingredients` (dish_id cascade, position, name, quantity, note) and `meals_plan` (household_id, day, dish_id cascade, contributions jsonb; unique per household+day; in the realtime publication) — migrations 0009–0014; write policies also require the dish to be in the same household. `shopping_items.from_meal` marks rows a plan created. All meal changes go through two `security invoker` RPCs: `meals_save_dish` (dish + ingredients, all or nothing) and `meals_apply` (plan deletes/insert + shopping-list changes in one transaction, per-household advisory lock, every list change compare-and-set against what the phone read → `40001` = read again and retry; also a conflict: a new ingredient that meanwhile appeared on the list, deleting a dish a plan still uses). `shopping_items.meal_tag` is a row's meal-plan life: contributions carry the tag (and ingredient name key) they were made under; trigger `private.shopping_item_bought` clears the tag and `from_meal` when the row is ticked off, so old plans can't touch it after it is bought and re-added, or renamed (the trigger only edits the row itself: no cross-table locks). 40001/40P01 are retried by the meal hook and kept in the shopping queue. Meal changes are blocked while the shopping queue has unsaved offline changes. A missing amount next to a plain count counts as 1 (`countAware`), as the list displays it
- Madplan module (`src/modules/meals`): week view Mon–Sun (one dinner per day) → tap a day → pick a saved dish (search, 2 taps) or "Ny ret" (ingredients typed or dictated via `parseUtterance`) → its ingredients go straight onto the shopping list (`addDish()` in `plan.ts` merges amounts with unbought rows already on the list, dish name + brand as note) and each plan stores its `contributions` (row id, amount, note labels it owns). "Fjern" / changing the dish / deleting a dish runs `removeDish()`: only that plan's amount and labels come off; a row a plan created goes when no plan needs it and nothing the family added is left; bought rows are never touched. After a change the shopping list's offline copy is refreshed (`core/listCache.ts`). Not in v1: several meals per day, servings scaling.
- Recipes (migration 0014): `meals_dishes.servings` (1–50, recipe's own amounts, shown as "Til N personer"), `source_url`, `steps text[]` (≤15 short steps); `meals_staples` (household_id, name_key, at_home) = the family's "Har vi" decisions (true: skipped by `planDish`; false: explicitly not, so the reader's suggestion can't flip it); `meals_save_dish(p_household, p_id, p_name, p_ingredients, p_servings, p_source_url, p_steps, p_staples)` saves dish, ingredients and the editor's "Har vi" choices in one transaction (the old 4-argument version remains for older phones and leaves the recipe fields untouched). Import: "Ny ret" → "Fra billede" (1–3 photos, shrunk by `core/image.ts`, never stored) or "Fra link" (clipboard or pasted) → `POST /api/recipe` (Worker) → the editor opens filled in (name, servings, ingredients with AI-flagged basics pre-marked "Har vi", short steps, link) and is saved only when the user taps Gem. Worker (`worker/recipe.ts`, tested): `safeUrl` (public http(s) only, no IPs/localhost/ports/credentials; every redirect re-checked, ≤3), 8 s / 3 MB, no cookies; schema.org Recipe JSON-LD first (`findJsonLdRecipe`), else page text (`htmlToText`); the model writes a short Danish card (≤8 one-sentence steps, shopping-list ingredient names, staples flagged); `sanitizeRecipe` bounds everything and adds up an ingredient listed twice. Photos: every page must be readable (else 422 naming the page); pages are joined with `mergeRecipes` (overlap dropped, ≤15 steps). Progress (30 Nov 2026): with `accept: application/x-ndjson` the Worker streams one JSON line per step (`fetch` host → `found` recipe block with N ingredients / page text → `ai`; photos: `photos` → `photo` n of N) and ends with `done {recipe}` or `error {error}`; bad input still gets a plain 4xx, and callers without that header (older phones) get the plain JSON reply. The editor shows it as a checklist (`ProgressSteps` in the kit; labels and stream parsing in `meals/recipeProgress.ts`, tested).
- Cooking mode ("Lav mad" in a planned day): `CookingView` in the kit's `FullScreen` layer: large type, ingredients to tick off while cooking (not saved), steps with "Næste trin" and the current step highlighted, times/temperatures in bold (`stepParts` in `meals/cooking.ts`), "Hold skærmen tændt" via the Screen Wake Lock API (`core/wakeLock.ts`, re-acquired when the app is shown again; choice remembered on the phone).
- Shared list logic lives in `src/core` (`amount.ts`, `categorize.ts`, `utterance.ts`, `dates.ts`) so shopping and meals both use it without importing each other.
- Receipt Worker: `worker/index.ts` (`main` in wrangler.jsonc, `run_worker_first: ["/api/*"]`, AI binding). `POST /api/receipt {images: 1–4 data URIs of one receipt, categories}` (one AI call per photo in parallel, `mergeParts()` drops the overlap) → checks the caller's Supabase session via `/auth/v1/user` (no secrets in the Worker), calls `@cf/mistralai/mistral-small-3.1-24b-instruct`, returns sanitised JSON (`worker/receipt.ts`, tested). Never writes to the DB or stores photos (the app keeps its own 30-day copy, see spending_receipts). Privacy filter (`worker/privacy.ts`, tested): payment/card/terminal/member/cashier/contact lines are dropped and card numbers (incl. masked), 6+ digit runs (member/transaction numbers, barcodes), CPR, phone numbers and e-mails are cut from every kept text before the reply leaves the Worker; the app's `cleanReceipt()` repeats the line filter.
- New auth users auto-join the (single) household via trigger `private.handle_new_user`
- Helper SQL function `private.is_member(household_id)` (private schema, not exposed) used by RLS policies
- Add `shopping_items` to the `supabase_realtime` publication
- Keep-alive: `public.ping()` (security definer, granted to anon) upserts `private.heartbeat`; `.github/workflows/keep-alive.yml` calls it every 2nd day (no secrets needed)

## v1 feature list

1. Login (email + password), remembers session
2. Shared shopping list, live sync, grouped by category in store order
3. Add item (name, optional quantity/note), autocomplete from history, "added by" badge; amount picker (1–5 or other, "Husk antal" default); favourites (fixed quick-add list); several items in one sentence via iOS keyboard dictation or typing (`parseUtterance` in `src/modules/shopping/utterance.ts`: separators, Danish number words, units, "af <brand>" → note, fillers), batch add with "Fortryd"
4. Tap to check off → moves to "Købt" (folded by default); "Ryd købte"; swipe left to delete (with "Fortryd")
5. Pull down to refresh on every module page (`PullToRefresh` in the kit; modules register their loader with `onRefresh()` from `core/refresh.ts`; shopping saves its queue first)
6. Offline: show cached list in the store; queue changes when signal returns
7. Installable PWA with proper icon and standalone display

## Phase 2+ (later)

- Web Push notifications (VAPID keys + Supabase Edge Function / DB webhook) — e.g. "someone is shopping now"
- Chores, shared expenses, pantry

## Operations (facts an agent needs; there is no README)

- **Deploy:** Cloudflare Workers Builds on the repo, Worker `homehubb` (name must match `wrangler.jsonc`). Build command
  `npm run check`; deploy `npx wrangler deploy` (main), `npx wrangler preview` (branches; preview URLs on). Failing
  checks = nothing deployed. Rollback: Worker → Deployments → earlier version, or revert on `main`. Phones update
  themselves (service worker checks on open). No env vars or secrets in Cloudflare.
- **CI** (`.github/workflows/ci.yml`): Prettier, ESLint `--max-warnings 0`, tsc, Vitest, `scripts/check-migrations.mjs`
  (RLS, grants, definer search_path, secret keys), `scripts/check-architecture.mjs` (module boundaries, no DB calls in
  components, colours only via tokens, no inline styles, kit copies, scoped CSS), build, `npm audit`, gitleaks.
  Copilot reviews each PR automatically. `claude-code-review.yml` needs secret `CLAUDE_CODE_OAUTH_TOKEN` (missing → skipped).
  Dependabot weekly. GitHub free plan can't enforce branch rules: always branch → PR → green → merge.
- **Supabase dashboard (done):** public sign-ups off, "Confirm email" off. New family members: in-app Settings →
  Administrér familien → Tilføj person (or Auth → Users → Add user, auto-confirm). No e-mails are ever sent.
- **Migrations:** new file in `supabase/migrations/NNNN_name.sql`, applied with the Supabase MCP `apply_migration`
  (needs the owner's approval in chat). Every table: RLS, `private.is_member(household_id)` policies, explicit grants;
  the service role also needs explicit grants for anything an Edge Function touches (0019 lesson).
- **Keep-alive:** `.github/workflows/keep-alive.yml` calls `public.ping()` every 2nd day; if the project paused anyway:
  dashboard → Restore project (data kept).
- **Offers (paused):** re-enable with `select cron.schedule('fetch-offers', '*/5 5 * * 1,4', 'select private.offers_tick()');`
  and restore the UI from git history (before 0005). Debug: `select * from offer_runs order by id desc limit 5;`.
  Uses eTilbudsavis' public endpoint without a key (~12 requests twice a week).
- **Local:** `npm run dev` (5173), `npm run check`. Playwright screenshot harness with mocked Supabase/Worker:
  `/home/claude/scripts/shots.py <outdir>` against `npx vite preview --port 4173` (outside the repo; may not exist in a new session).

## Status / open items

- [x] Supabase project created, migrations 0001 + 0002 applied, RLS verified with simulated users
- [x] Private GitHub repo `stefan96larsen/HomeHubbApp` (Claude GitHub app has access)
- [x] v1 app built (login, live list, store switcher, usual items, auto-category, offline queue, settings)
- [x] Deploy pipeline: Cloudflare build command is `npm run check` for production and previews (set 29 Nov 2026), `workers_dev: true`; PR #1 ready to merge → first production deploy
- [x] Cloudflare Worker `homehubb` connected to the repo; branch previews work (`previews` + `preview_urls` in wrangler.jsonc, Preview URLs on), e.g. https://setup-project-brief-homehubb.stefan96larsen.workers.dev. First `main` build fails until PR #1 is merged.
- [x] Supabase: public sign-ups disabled, "Confirm email" off
- [x] Supabase: family users added (stefan, Marielykkebach), both members of the household
- [x] Weekly offers from eTilbudsavis worked (709 offers on first run) — paused on request, see data model
- [x] Danish UI, compact native-style redesign, favourites, amount picker with defaults, swipe to delete (migrations 0005 + 0006 applied)
- [ ] Verify end-to-end on a real iPhone; adjust store layouts in Settings
- Family shops at: Netto (most), Meny, Rema 1000, 365discount

- [x] Quality gates: CI (Prettier, ESLint, tsc, Vitest, DB guardrail script, build, npm audit, gitleaks), Claude PR review workflow, Dependabot
- [ ] Add `CLAUDE_CODE_OAUTH_TOKEN` repo secret (from `claude setup-token`) to turn on AI review
- Follow-up from PR #24 (put in the next migration): `handle_new_user` should retry with another colour on a
  `members_household_color_key` violation (a member claiming the picked colour in the same instant aborts account
  creation; rare, nothing lost, the admin can retry).
- Follow-ups from the 30 Nov UX sweep: "Mest købt" counts receipt lines, not units; self-service password change for
  members; `meals_save_dish` could take an update-only flag so a dish deleted elsewhere can never be recreated by a stale editor.

## Ideas for next versions

- Salling Group official API (developer.sallinggroup.dev): near-expiry markdowns at the local Netto
- Web Push: "someone is shopping now" / "Anna added 3 items"
- Madplan: servings scaling, several meals per day; chores; shared expenses; pantry
