# Økonomi: build plan

Owner's go-ahead 4 Dec 2026. Concepts: rows 8–11 on the "Homie – rebrand" design canvas (row 10 = the screens,
row 11 = Hjem and navigation). Owner's rule: **build only what has a reason**; drop or question anything that doesn't
earn its place. One phase per PR, same review loop as `HOMIE-PLAN.md`.

## Decisions

- The app has **areas**: Indkøb (Liste, Forbrug, Madplan) and Økonomi. Each area has its own swipeable pages.
- **Hjem** = one tile per area, icon and name only. It exists only for someone who sees more than one area (a child
  sees only Indkøb, so no Hjem and no Hjem button). The app always reopens on the page it was left on.
- **Økonomi is separate from food.** Forbrug stays its own page under Indkøb; Økonomi has a plain "Madbudget" post the
  family sets itself. No automatic link (owner, 4 Dec).
- **Who sees what** (enforced by RLS, not just the UI):
  - Økonomi is for the adults. "Adult" = `members.role = 'admin'` (owner's go-ahead 4 Dec). A parent who is an
    ordinary member doesn't see Økonomi until an admin turns on "Admin" for them (Administrér familien).
  - **Fælles** posts: the adults of the household.
  - **Personal** posts (Mig): only the person who made them. Sharing with the other adult is a later choice.
- **Money model:** each adult's salary is personal; what they pay into the joint account is a fælles income linked to
  them ("Fra Papa"), and their Mig page subtracts it as "Til fælleskontoen". So nothing is entered twice.
- **One kind of post** for everything: income or expense, amount (øre), how often (once / month / quarter / half year /
  year), first date, "beløbet kan ændre sig" (aconto, Betalingsservice). One add sheet for all of it.
- Amounts are month equivalents on the overview; quarterly and yearly bills show up in the month they are paid
  ("Næste regninger").

## Phases

1. ✅ **Hjem og områder** (#43) (S, no migration) — areas in `src/app/modules.ts`, Hjem screen, Hjem button (only with > 1 area),
   reopen where you were (`homehubb:place`). Visible change today: the app reopens on the last page.
2. ✅ **Økonomi: data** (#44) (M, migration `0026_economy.sql`, applied 4 Dec; RLS checked as admin, member, another family and anon) — `economy_items` + RLS (fælles = adults,
   personal = owner only) + pure month math with tests (month equivalent, payments in a month, what is left).
3. ✅ **Økonomi: Fælles** (M) — the area tile, the Fælles page (what is left this month, enkeltudgifter, næste regninger),
   the add sheet (Én gang / Fast, Fælles / Kun mig). Rename the shopping page "Indkøb" → "Liste" (the area is Indkøb).
   Move `parseKr`/`formatKr` from Forbrug to `src/core` so both use them.
4. ✅ **Økonomi: Mig** (S, no migration) — personal page: salary − til fælleskontoen − own posts. The add sheet picks the
   account (Fælleskonto / Min konto; fixed once saved), starting on the page it was opened from.
5. **Økonomi: Regninger** (M) — all fixed posts by category, the year chart (C), edit a post; aconto: "Kun denne gang" /
   "Fra nu af", årsopgørelse as a one-off.

Later, only if missed in use: sharing Mig with the other adult, amount history per post.
