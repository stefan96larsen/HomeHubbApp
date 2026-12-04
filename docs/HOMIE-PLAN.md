# Homie rebrand: build plan

Owner's go-ahead 30 Nov 2026. Concepts live on the "Homie – rebrand" design canvas (claude.ai artifact).
Build **one phase per PR**, in this order; every PR ships on its own (`npm run check`, screenshots, one
review agent before and one on the PR, merge when green). Tick a phase off here in the PR that finishes it.

## Decisions

- Name **Homie**, mascot and icon = kawaii **toast**. Technical names stay `homehubb` (repo, Worker, URL,
  `hh-*` storage keys, admin-users CORS) so installed apps keep working.
- Dark mode: **warm near-black** by default; **"Helt sort"** (pure OLED black) is a per-phone toggle.
  Light mode: cream.
- Titles and big numbers in **SF Pro Rounded** (`ui-rounded`, built into iOS). No web fonts (privacy).
- Personal figure from **gender + birth year** (birth year is stored, not age, so the figure grows up):

  | Age   | Mand                                                       | Kvinde                                | Vil ikke sige     |
  | ----- | ---------------------------------------------------------- | ------------------------------------- | ----------------- |
  | 0–2   | Baby-bolle                                                 | Baby-bolle                            | Baby-bolle        |
  | 3–12  | Drenge-toast (cowlick)                                     | Pige-toast (pigtails)                 | Toast             |
  | 13–19 | Teen-toast (blue headphones)                               | Teen-toast (lilac headphones)         | Toast             |
  | 20–59 | **Papa-Toast** (young, natural side-swept hair, version B) | **Mama-Toast** (bow)                  | Toast             |
  | 60+   | Bedstefar-rugbrød (glasses, white moustache)               | Bedstemor-rugbrød (glasses, grey bun) | Bedstefar-rugbrød |

  No figure chosen yet → plain toast in the member's colour.

- Moods: `glad`, `jubel` (finished), `sover` (empty), `braendt` (error). Hat: `nissehue` in December.
- **Højtidspynt is per phone** (Udseende), on by default — no migration.
- No haptics (iOS web apps can't vibrate). No points/competitions between family members.

## Constraints found in the code

- Colour literals are only allowed in `src/ui/tokens.css` and `src/ui/palette.ts` (CI `tokens-only`).
  → The mascot's colours become tokens (`--toast-*`), and the SVG parts are styled by kit classes.
- The kit already has a `Toast` (the undo message). → The mascot component is **`Mascot`**.
- `Avatar` is used in 5 places → putting the mascot inside `Avatar` changes them all at once. With the
  same toast for everyone, colour tells members apart: Settings lets each colour belong to one person only
  (a new member can still get a used colour from `handle_new_user` after someone is removed: change it
  in Settings). Phase 3 figures add a second cue.
- Modules talk only through `core`/`ui`. → "Tilføj til listen" from Forbrug and "Madplan i kroner" need a
  `core` helper; they are the last phases.
- "Ryd købte" deletes rows, so the list has no purchase history. → Rhythm comes from receipts
  (`spending_lines` + `bought_on`), or later from a small purchase log.
- "Hvem handler nu" needs no new table: `shopping_items.checked_by/checked_at` in the last 10 minutes.
- iOS caches the home-screen name and icon: everyone re-adds the app once after phase 1.

## Shared building blocks (build once, reuse everywhere)

| Block                                                                                          | Where                           | Used by                                                |
| ---------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------ |
| Tokens: warm palette, `--toast-*`, `--font-display`, motion durations, one reduced-motion rule | `src/ui/tokens.css`, `ui.css`   | everything                                             |
| `<Mascot kind mood hat size>`                                                                  | `src/ui`                        | avatars, empty states, celebration, errors, loader     |
| `Avatar` renders `Mascot` in the member's colour                                               | `src/ui/Avatar.tsx`             | list rows, header, settings, admin                     |
| `<Toaster>` loading animation                                                                  | `src/ui`                        | app start, "Henter…", pull to refresh, receipt reading |
| `celebrate()` confetti (no library, member colours)                                            | `src/ui`                        | finished list                                          |
| Pure, tested helpers: `figureFor(sex, birthYear, today)`, `holiday(date)`                      | `src/core`                      | header, settings, hats                                 |
| Charts: `Bars` (tap a bar), `Trend` (line); `Meter` exists                                     | `src/ui`                        | Forbrug                                                |
| Stats as pure functions + tests                                                                | `src/modules/spending/stats.ts` | Forbrug                                                |

## Phases

1. ✅ **Fundament og navn** (S, #21) — warm palette + "Helt sort", rounded titles, name Homie (manifest, title,
   login), toast icon in every size (`docs/brand/` → `scripts/make-icons.sh`), guides, this plan.
2. ✅ **Toasten i kittet** (M) — `Mascot` with all figures/moods/hat, `--toast-*` tokens, `Avatar` uses it.
3. ✅ **Din figur** (M) — migration: `members.figure_sex` (`mand|kvinde|andet`) + `members.birth_year`
   (checked range), extend the column grant (self + admins, like display_name/color); `figureFor` + tests;
   "Din figur" sheet in Settings (gender segmented, birth-year slider, colour). (Admins setting it for others: dropped — every member has their own phone.)
   Same migration (from PR #22 review): **unique (household_id, color)** on `members` so two phones can't
   save the same colour at once (Settings reports the clash), and `handle_new_user` picks a free colour.
   The figure is the visible second cue next to colour in the list rows.
4. ✅ **Bevægelse og fejring** (M) — tick: check pops/draws, crumbs, the adder's toast hops; last item ticked
   **on this phone** → confetti + "Alt er i kurven" sheet with the toast jumping out of the toaster and
   "Ryd købte". Never on delete/clear, never twice for the same list. All < 1 s, none with reduced motion.
5. ✅ **Små øjeblikke i listen** (M) — greeting ("God aften, <navn>"), "x af y i kurven" bar, icons on the
   section chips, sleeping toast + "Plejer I at mangle" (top `item_history`) on the empty list,
   friendlier copy ("Hvad mangler vi?"), Madplan "I aften" card with the pot.
6. ✅ **Indlæsning og fejl** (M) — `Toaster` on start/loading/pull-to-refresh/receipt reading, offline
   banner ("Ingen forbindelse", pending rows "Venter"), burnt-toast error sheet, tap your own toast to wave. (Built: splash, list loading, receipt reading, offline banner + "Venter på signal" rows, burnt toast on a failed receipt read, wave in Din figur. Pull-to-refresh: a small toast that wakes up as you pull and bobs while fetching, not the full toaster, which would push the list.)
7. ✅ **Hvem handler nu + højtidspynt** (S) — "Mama-Toast handler" pill from recent ticks; `holiday()` hats,
   per-phone toggle. (Built: pill when someone else ticked ≥ 2 items in 10 min, hidden while you tick yourself,
   offline or when nothing is left; Santa hat on every toast in December. The header greeting, seasonal ones included, was removed: it sat in iOS's status-bar blur.)
8. ✅ **Forbrug v1** (L) — month total vs last month + pace forecast, weekly bars with average, categories vs
   a normal month, average basket per store, weekday pattern, "År" period, "Toasten lærer jer at kende"
   card (each insight appears only when there is enough data). (Built: `stats.ts` + tests, kit `Bars` and
   `Meter marker`. "Normal" = full calendar months that started after the first receipt; pace needs 1,
   category comparison 2 (by share, ≥ 4 receipts in the period, ±15 %); stores need 2 trips (last three
   months, or the year); weekdays need 4 weeks and 12 trips.)
9. ✅ **Forbrug v2** (L) — price watch (unit price per `name_key`, same store first), cheapest store for the
   regular basket (only items bought in ≥ 2 stores), rhythm from receipts with "Tilføj" to the list
   (via a `core` helper). (Built: `items.ts` + tests over the last half year; items match by read name +
   unit (per piece / kg / l). Prisvagt: bought in the last 30 days, ≥ 8 % and ≥ 2 kr off the usual price;
   Billigst: bought ≥ 3 times in ≥ 2 stores, a store named when it wins most of ≥ 3 items; Rytme: ≥ 4
   days bought, due once the usual gap (2–60 days) has passed, quiet after three gaps. Price gaps over
   1.5× are taken as another size under the same name and ignored. `core/listCache.addToList`.)
10. **Later** — Madplan i kroner (ingredient ↔ receipt-line matching), Easter decoration.

## Mascot rules (also for future features)

- The toast appears when the list is empty, something is finished, something loads, something fails, or
  you tap it. Never in the middle of the list while shopping.
- One mascot animation at a time; every animation under 1 s; nothing moves with "Reducér bevægelse".
- Amber still only means "tap here". Confetti uses member colours.
