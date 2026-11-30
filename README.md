# HomeHubb

Our family hub. Version 1 is a shared shopping list that works like an app on every iPhone, with no App Store needed.

- Live sync: tick something off and it disappears on everyone's phone.
- Grouped by category in the walking order of the store you pick (Netto, Meny, Rema 1000, 365discount). Tap the route icon next to the store name to drag the sections into the order you meet them, from **Indgang** to **Kasse** — the list follows at once.
- In Danish, compact and native-looking, dark mode by default (Indstillinger → Udseende for Lys / Automatisk).
- **Favoritter**: the star in the add bar opens your fixed list of everyday groceries; one tap adds one.
- **Antal**: adding something asks how many (1–5 or another amount). Switch on **Husk antal** and it's added with that amount from then on; switch it off to be asked again. Tap the amount on a row to change it.
- Swipe a row to the left to delete it (**Fortryd** brings it back).
- **Say several things at once**: tap the add field, tap the microphone on the iPhone keyboard and say e.g. _"jeg skal bruge 5 bananer, et rugbrød af Schulstad og en pose chiafrø"_. A preview shows what will be added; **Udført** adds them all (amounts, brand as a note, categories), and **Fortryd** takes the batch back. Typing a list with commas works the same way.
- Type `2 mælk` or `500 g hakket oksekød` and the amount is split out automatically; the category is guessed (Danish or English) and remembered when you correct it.
- **Forbrug** (spending): tap **Scan kvittering**, take a photo (long receipt? take up to 4 overlapping photos), tap **Læs kvittering**. The receipt is read by AI, saved, and opened so you can fix a misread line (tap it) or swipe junk away. The tab shows what you spent this week/month compared with the same point last period, per category, your top items, and **Alle kvitteringer** (newest first). Photos are never stored.
- **Madplan** (meal plan): tap a day in the week and pick one of your dishes (or **Ny ret**: name it and type or dictate the ingredients). The ingredients land on the shopping list at once, amounts merged with what's already there and the dish name as a note. **Fjern** takes the plan off again, together with the ingredients nobody has bought yet.
- **Opskrifter**: in "Ny ret", tap **Fra billede** (photo of a cookbook page) or **Fra link** (copy a recipe link first). The dish is filled in for you: ingredients, "Til N personer", short steps and a link to the original. Basics like salt and oil are marked **Har vi** and stay off the shopping list; tap to change (remembered for the household).
- Works without signal in the store; changes are saved when you're back online.

**Stack:** Vite + React + TypeScript PWA · Supabase (Postgres, Auth, Realtime, pg_cron, pg_net) · Cloudflare Workers (static assets) · GitHub Actions keep-alive.

---

## 1. Put it online (Cloudflare, one-time, ~5 min)

1. Sign up at <https://dash.cloudflare.com> (free) and go to **Workers & Pages → Create → Import a repository**; authorise GitHub for **HomeHubbApp** only.
2. Settings: project name **`homehubb`** (must match `wrangler.jsonc`), build command **`npm run check`**, deploy command `npx wrangler deploy`, non-production deploy command `npx wrangler preview`, preview builds **on**, Cloudflare Access off, path `/`, API token "Create new token". Under the Worker's **Domains**, switch on the **Preview** URLs.
3. **Deploy.** The app is served at **<https://homehubb.stefan96larsen.workers.dev>**.

### How new features get deployed

```
branch + pull request ──► CI (GitHub) + Cloudflare preview build ──► try it on the preview URL
        │
   merge to main ──────► Cloudflare: npm run check ──pass──► wrangler deploy ──► live for everyone
                                              └─fail──► nothing is deployed, the live app stays as it was
```

- Build command `npm run check` runs every quality gate (format, lint, types, tests, DB and architecture guardrails) and then builds, so **code that fails a check is never deployed**, even if it lands on `main`.
- Every branch gets its own preview: `https://<branch-name>-homehubb.stefan96larsen.workers.dev` (slashes become dashes).
- Phones pick up a new version by themselves: the app checks for updates when it opens and reloads once the new version is downloaded.
- Roll back: Worker → **Deployments** → pick an earlier version → **Deploy**, or revert the commit on `main`.

No environment variables or secrets are needed (the Supabase URL and publishable key are in `src/core/config.ts`; they are public by design). Static files, unknown paths fall back to the app (`not_found_handling: single-page-application`).

## 2. Supabase settings (one-time)

The database (tables, security rules, stores, categories) is already set up — see `supabase/migrations/`.

1. **Turn off public sign-ups** so only your family can have accounts:
   Supabase dashboard → **Authentication → Sign In / Providers** → turn off **Allow new users to sign up** → Save.
2. **Add each family member:** **Settings → **Administrér familien** → **Tilføj person** in the app (admin only), or Authentication → Users → Add user → Create new user**.
   Enter their email and a password, and tick **Auto Confirm User**.
   They join the family automatically; their name is taken from the email (e.g. `anna@…` → "Anna") and can be changed in the app under Settings.

No emails are ever sent, so the emails only need to be unique, not real inboxes.

## 3. Install on each iPhone

1. Open the Cloudflare address in **Safari**.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Open **HomeHubb** from the home screen and sign in once.

## Keep-alive

Supabase pauses free projects after a week of inactivity. `.github/workflows/keep-alive.yml` pings the database every second day.
If a ping ever fails, GitHub emails you; open the Supabase dashboard and click **Restore project** (data is kept).
You can run it by hand under **Actions → Keep Supabase awake → Run workflow**.

## Weekly offers (tilbud) — paused

The offers feature is switched off for now: it's gone from the app and the job was unscheduled in `supabase/migrations/0005_favorites_defaults_danish.sql` (the tables and fetch function are kept). To turn fetching back on, run in the SQL Editor: `select cron.schedule('fetch-offers', '*/5 5 * * 1,4', 'select private.offers_tick()');` and bring the UI back from git history (commit before 0005).

How it worked: a database job (`pg_cron` job **fetch-offers**, see `supabase/migrations/0004_offers_in_database.sql`) runs every **Monday and Thursday from 06:00** Danish time. It reads the public eTilbudsavis leaflet data for every store that has a `tjek_dealer_id` and saves the offers in the `offers` table (old ones are removed automatically). It's free: it runs inside the Supabase database, no extra services or keys.

- Check the last runs: Supabase → SQL Editor → `select * from offer_runs order by id desc limit 5;`
- Run it by hand: `select private.offers_tick(true);` then `select private.offers_tick();` twice more, ~10 seconds apart.
- Add another chain (e.g. Lidl): add the store in the app, then set its eTilbudsavis id:
  `update stores set tjek_dealer_id = '<id>' where name = 'Lidl';` (the id is the `publicId` on the chain's etilbudsavis.dk page).

Note: this uses eTilbudsavis' public endpoint without an official API key, for personal use at a gentle rate (~12 requests twice a week). If it ever stops working, ask Tjek for a key at services@tjek.com.

## Quality gates

Every pull request runs these checks (`.github/workflows/ci.yml`); merge only when they are all green:

| Check                            | What it catches                                                                                                                                                                                                |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prettier                         | inconsistent formatting                                                                                                                                                                                        |
| ESLint (`--max-warnings 0`)      | bugs such as unhandled promises, broken React hook usage                                                                                                                                                       |
| TypeScript                       | type errors                                                                                                                                                                                                    |
| Vitest                           | regressions in list logic, offline queue, category guessing, amounts, favourites, store ordering                                                                                                               |
| `scripts/check-migrations.mjs`   | tables without Row Level Security, tables exposed to anonymous users, unsafe `security definer` functions, committed secret keys                                                                               |
| `scripts/check-architecture.mjs` | modules reaching into each other, database calls inside components, colours outside the design tokens, inline styles, copies of UI-kit components, unscoped CSS, modules that don't follow the module contract |
| Build                            | anything that would break the deployed app                                                                                                                                                                     |
| `npm audit`                      | known vulnerable runtime dependencies                                                                                                                                                                          |
| gitleaks                         | secrets in the git history                                                                                                                                                                                     |

**AI review:** `.github/workflows/claude-code-review.yml` has Claude review every pull request and comment inline, using the criteria in `CLAUDE.md` → _Review guidelines_. To turn it on, run `claude setup-token` on your computer (uses your Claude subscription) and add the token as the repository secret **`CLAUDE_CODE_OAUTH_TOKEN`** (GitHub → Settings → Secrets and variables → Actions). Until then the job is skipped.

**Dependabot** opens update PRs weekly; they go through the same checks.

**Rule:** nothing is pushed straight to `main`. Work happens on a branch → pull request → green checks + review → merge. (GitHub's free plan can't _enforce_ this on private repos; GitHub Pro can, under Settings → Rules.)

Run everything locally before pushing:

```bash
npm run check
```

## Development

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build into dist/
```

Database changes go in a new file in `supabase/migrations/` (apply it in the Supabase SQL Editor or with the Supabase CLI). Every new table needs: RLS enabled, policies using `private.is_member(household_id)`, and an explicit `grant … to authenticated` (this project does not expose new tables automatically).

### Adding a new module (meal plan, chores, …)

```bash
npm run new:module -- meals "Madplan"
```

This creates `src/modules/meals/` (page, data hook, logic + test, stylesheet, public `index.ts`) already following every rule, and registers it. A tab bar appears automatically once there are two modules. Read `docs/ARCHITECTURE.md` (code + database patterns) and `docs/UI-GUIDE.md` (how screens should look and behave) first.
