# Tilbud: research and build plan

Owner's ask (6 Dec 2026): see offers on the things the family buys, automatically, and/or scroll this week's offers in
the app and add them straight to the list. Inspired by goma.gg. Concepts: row 13 on the "Homie – rebrand" design canvas
(Tilbud page, an offer opened, the list with offer tags). **Nothing is built yet; the open questions at the bottom need
the owner's answers first.** One phase per PR, the usual review loop.

## Research (6 Dec 2026)

The sandbox can't reach goma.gg, Tjek or Salling directly (network policy), so the web facts below come from search
results; the database facts from our own project.

### Goma (goma.gg)

- Free Danish price-comparison site run by one private person. Compares ~80,000 products (~7,600 on offer at the time
  of indexing) across REMA 1000, Netto, Føtex, Bilka, MENY, Lidl, 365discount, Kvickly, SuperBrugsen, Brugsen, Løvbjerg,
  Spar, ABC Lavpris and Nemlig. Has **normal prices, offer prices, price per kg/l/stk and price history since 2025**,
  updated once a day; category pages ("mel på tilbud"), a price tracker, a shopping list.
- **Where its data comes from is not documented.** Product catalogue + normal prices + daily updates for 14 chains
  can't come from leaflets alone, so it almost certainly reads the chains' own web shops/apps (Salling's, Coop's,
  REMA's and Nemlig's product data) plus leaflet data (likely Tjek, the only place most leaflets are published as data).
  None of the chains except Salling has a public API; this is scraping, with each chain's terms and changing
  endpoints. Rebuilding that ourselves is a maintenance job far outside "small family app" (and a grey zone).
- **Goma has a "Data API" page and a public MCP connector** (listed on glama.ai as "Dagligvarepriser – Danish grocery
  prices") with tools such as `search_offers` (current + upcoming leaflet offers with validity dates),
  `compare_prices`, `get_product_details`, `get_price_history`, `show_products`. Terms, price, auth and rate limits are
  not public. **Using it needs Goma's permission** (contact address is on goma.gg). Goma's site terms say the service
  is free and aims at price transparency; nothing found allows reuse of its data in another app.

### Tjek / eTilbudsavis (what we already built)

- Migrations 0003/0004: `public.offers`, `public.offer_runs`, `private.offer_fetch` and `private.offers_tick()` fetch
  the leaflets of the family's stores (`stores.tjek_dealer_id`) through **pg_net inside Postgres** (Tjek answers 401 to
  Edge Functions). Paused in 0005 (cron unscheduled); the old UI is gone (history squashed in #21), so the UI is new work.
- **It works:** run 2 on 29 Nov fetched 709 offers from 5 leaflets (Netto, Netto Nonfood, MENY, REMA 1000, 365discount)
  in one go. Føtex has no dealer id yet (store exists). DB is 15 MB of 500 MB.
- **Data quality:** heading, description, price, quantity (503/709), image URL, valid from/to. **No normal price**
  (`pre_price` on 5 of 709), **no category**, no EAN; unit price only as text in the description ("Max. 62,50 pr. kg",
  "Kg-pris maks. 102,04"). Nonfood leaflets come along (Netto Nonfood: candles, beads, torches).
- **Terms:** Tjek's API is officially for paying customers; terms require written approval to use API content outside
  Tjek's own platforms. The v2 endpoints answer without a key today. We use them read-only, a handful of requests a
  day, for one private family: low impact, but not licensed. This is the owner's call (question 1).

### Others

- **Salling Group Developer API** (official, free key): stores, opening hours, _food-waste_ clearance offers per store,
  product lookups. No weekly leaflet/campaign feed found. Could later add "Madspild i Netto/Føtex nær os" (key = a
  secret: would live in Supabase Vault for pg_net, never in the app or Worker).
- **REMA 1000, Coop, Lidl:** no public API; only third-party scrapers (Apify etc., paid per result). Not worth it.

### Recommendation

1. **Build on Tjek now** (already built, proven, free, nothing new to host), with a source-agnostic schema
   (`offers.source`) so a better feed can replace it.
2. **Ask Goma** in parallel whether a private family app may use its Data API (draft below). If yes, swap the fetcher:
   we gain normal prices ("spar 8 kr"), categories, price history and more chains; the app side stays the same.
3. Don't scrape chains ourselves.

## Decisions (proposed, owner to confirm)

- **New page "Tilbud" in Indkøb**, between Liste and Madplan (Liste ‹ Tilbud › Madplan). It is a second page of the
  **shopping module** (`shopping-offers`, like Økonomi's two pages), because adding to the list is its main action.
  Everyone in the family sees it (children too, like Liste).
- **Only the family's stores:** a store follows a chain's leaflet when it has a chain (Indstillinger → Butikker →
  store → "Tilbud fra" picker over the chains we know). Top of the page: `Dropdown` "Alle butikker" / one store.
- **"Til jer" first:** offers matching what the family buys: favourites, `item_history` (used ≥ 2 times in the last
  ~120 days) and receipt lines (`spending_lines`, ≥ 2 times). Chips: Til jer · Alle · the family's categories (guessed
  with `core/categorize.ts` from the heading). Search field at the bottom (thumb zone), not an add field.
- **Card grid** (2 columns): picture (phase 4; category icon until then), store badge, price in `--font-display`,
  quantity + unit price, name, "I køber: Kylling" when matched. The `+` (amber, ≥ 44 px) adds; the card turns to a
  check; `Toast` "… står på listen · Netto" + Fortryd. Tap the card → `Sheet` with description, valid dates, leaflet
  name, how often the family buys it; footer `Button` "Tilføj til listen".
- **What lands on the list:** the family's own name when the offer matched one ("Kylling", not "Kyllingebryst 900 g"),
  so history, favourites and Madplan keep working; else a short cleaned heading (`capitalize`, brand caps lowered).
  `store_id` = the store the offer is from (0027). Note: "Tilbud 45 kr" (≤ 200 chars) so the shopper knows why.
  Already on the list (`findOnList`) → no duplicate, just set the store if it has none.
- **The list shows offers too** (the "automatic" part): a row whose name matches a current offer in a followed store
  gets a muted second line with the tag icon ("Tilbud i Rema 1000 · 12 kr/kg"; "Tilbud her" when it's the picked
  store). One calm `NavRow`-style card above the list: "3 af jeres varer er på tilbud" → opens Tilbud on "Til jer".
  Hidden when there are none. No amber (it's information, not an action), no badges on Hjem in phase 3.
- **One writer of the list.** The offline queue lives in memory per hook instance and is saved under one storage key,
  so a second `useShopping` on the Tilbud page would overwrite the Liste page's queue (lost changes). Tilbud therefore
  never writes the list itself: it hands "add this" to the Liste page's hook (always mounted, `SwipePages`) through a
  tiny in-memory bridge, and reads "på listen" from `core/listCache` (`openListKeys`) like Madplan.
- **Freshness:** fetch daily (leaflets start Thu–Sun and are published a day or two before), skip if fetched in the
  last 6 h. Delete offers that ended > 7 days ago. Upcoming leaflets are shown with "fra lør." and sorted after
  current ones.
- **Phones read little:** `useCachedState` copy of the current offers for the followed chains (~700 rows ≈ 250 KB
  JSON); read again only when `offer_runs`' latest `finished_at` is newer than the copy (one tiny query on resume).
  Egress per phone ≈ 2 full reads a week.
- **Privacy:** offers are public leaflet data and hold nothing about the family; nothing about the family is sent
  anywhere (matching runs on the phone). Pictures are the one leak: loading them straight from Tjek's CDN tells it
  each phone's IP. Phase 4 proxies them through the Worker (`/api/offer-image`, only Tjek's image host, cached at the
  edge, no cookies, signed-in callers only), or we skip pictures (question 3).

## Data changes (migration 0032, needs the owner's approval in chat)

- `public.offers`: add `source text not null default 'tjek'`, `catalog_label text` (to drop nonfood leaflets and show
  "Netto uge 51"), `food boolean` (false for leaflets whose label says Nonfood/"Non food"). Keep the global table with
  its `using (true)` read policy: leaflet data belongs to no household (an accepted, documented exception to the
  `is_member` template; add to CLAUDE.md's accepted findings).
- `public.offer_dealers (id text pk, name text, logo_url text)`: chains we can fetch, filled by the tick from the
  catalog response, read-only for `authenticated`. The store picker lists these; `stores.tjek_dealer_id` stays the
  link (members can already update stores).
- `private.offers_tick()`: also save `catalog_label`/`food`, upsert `offer_dealers`, prune ended offers, and fetch
  leaflets for every dealer any household follows (as today). Add the missing dealer ids (Føtex, Lidl, Bilka …) by
  looking them up once via pg_net `GET /v2/dealers?country_id=DK`.
- Re-schedule: `select cron.schedule('fetch-offers', '*/5 4 * * *', 'select private.offers_tick()');` (ticks every
  5 min in the 04 UTC hour; the 6 h guard makes it fetch once a day; ~10 requests/day to Tjek).
- `get_advisors` after applying; RLS checked as member, other family and anon.

## Matching ("Til jer" and the list tags)

Pure, tested `src/modules/shopping/offerMatch.ts` (wrong matches are the failure that would make people ignore the
feature):

- Normalise: lower case, keep æøå, strip punctuation, numbers with units, and filler words (eller, flere, varianter,
  slags, dansk, økologisk, fersk, frost, stk, pr …).
- A wanted name matches an offer when **every** word of the wanted name (≥ 3 letters) is a word of the heading or the
  start/end of a compound in it ("kylling" ⊂ "kyllingebryst", "oksekød" ⊂ "hakket oksekød 8-12 %"), with simple Danish
  plural endings (-er, -e, -r). Single short words need a whole-word hit ("is" must not hit "isbjerg").
- Nonfood leaflets never match. Ties → cheapest unit price, then current before upcoming.
- Tests: a fixture of real-looking headings (made up, not copied) with expected hits and, as important, misses.
- Later, if word matching is too noisy: let Workers AI (already used for receipts) tag each offer with the family's
  category and a short generic name once per fetch (~700 offers/week, well under 10,000 neurons/day).

## Phases

1. **Data on again** (S–M, migration 0032 needs approval): schema additions, tick changes, dealer ids, daily cron;
   check one run and the advisors. No UI change.
2. **Tilbud page** (M): `shopping-offers` page, `useOffers.ts` (cached copy + "is there a newer run"), chips, search,
   cards, offer `Sheet`, add via the bridge, store picker in Indstillinger → Butikker, shots fixtures + `PAGES`.
3. **Til jer + the list** (M): `offerMatch.ts` with tests, "Til jer" chip as default, second line on list rows, the
   card above the list.
4. **Pictures** (S, optional): Worker image proxy, `img` with lazy loading and a fixed box (no layout jumps).
5. **Later, only with a reason:** Goma as the source (if they say yes: normal prices, "spar X kr", history); weekly
   push "3 af jeres varer er på tilbud" (iOS web push needs VAPID keys = a secret in an Edge Function; needs the owner's
   go-ahead); Salling food-waste offers near the family's stores.

## Open questions for the owner

1. **Source:** OK to turn the Tjek fetch back on for private use (unlicensed but read-only and tiny), while we ask
   Goma? Or wait for Goma's answer first?
2. **Stores:** which chains should the family follow (today Netto, Meny, Rema 1000, 365discount; add Føtex, Lidl,
   Bilka?)?
3. **Pictures:** proxy them through the Worker (phase 4), or no pictures?
4. **Where on Hjem:** nothing in phase 3; later a hint on the Indkøb tile ("3 tilbud til jer")?

## Draft e-mail to Goma (owner sends it, if wanted)

> Hej. Jeg har lavet en lille privat app til min families indkøbsliste (ingen reklamer, ingen brugere uden for
> familien). Jeg vil gerne kunne vise ugens tilbud på de varer, vi plejer at købe, og lægge dem direkte på listen. Må
> jeg bruge jeres Data API til det, og i så fald på hvilke vilkår (nøgle, antal kald, krav om kildeangivelse)? Vi
> henter højst én gang i døgnet og gemmer kun de aktuelle tilbud fra de 4-6 kæder, vi handler i. Venlig hilsen …
