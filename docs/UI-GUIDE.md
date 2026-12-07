# Homie UI guide

Homie is used **with one hand, in a shop, often in a hurry**. It should feel like a calm, native iPhone app
you paid for, not a web page. Every screen should feel like the shopping list.
Rules marked **[CI]** are enforced automatically; the rest are checked in review.

## Principles

1. **One job per screen.** The page shows the list/content; details and secondary tasks open in a **Sheet** from the bottom.
2. **Thumb zone.** The main action lives at the **bottom** (like the add bar). Top of the screen = the compact page header + context only.
3. **Compact but tappable.** Every tap target is at least **44 × 44 px** (`--tap`); list rows are ~46 px high. Keep padding tight.
4. **Instant and physical.** A tap changes the screen immediately (optimistic updates, no spinners); things move
   with short ease-out transitions; sheets can be dragged down to close; nothing jumps or flickers.
5. **Tap the thing itself.** Tapping a row does the obvious action (tick off); the amount on the right opens the amount picker;
   holding a finger on a row deletes it (with "Fortryd"; in sheets, swiping a row left does); `⋯` opens the details sheet.
   Sideways swipes on a page switch pages.
6. **Dark first.** Design in dark mode (the default: warm near-black; "Helt sort" gives pure OLED black per phone), then check light (cream). Never hard-code a colour.
7. **One accent, used for actions.** The amber `--accent` marks what you act on (check marks, the add button, the chosen amount).
   Everything else is greys. Secondary info in `muted` text.
8. **Icons, not emoji.** Use `<Icon name>` from the kit (thin line icons, `currentColor`). No emoji in the interface.
9. **Short Danish labels.** The app is in Danish. Buttons are verbs ("Tilføj", "Ryd købte", "Gem", "Fortryd");
   sentence case, no all-caps labels, no jargon.

## Page anatomy

```
┌───────────────────────────────┐
│     ‹ Madplan  Indkøb  Forbrug › (me) │  page header (shell): neighbours, dots; swipe ←/→, wraps
│ Netto ⌄              12 varer │  context picker (Dropdown) + muted count/sync state
│                               │
│ Frugt & grønt                 │  small muted group label, sentence case
│ ┌───────────────────────────┐ │
│ │ ○ Bananer          [5]  ⋯ │ │  inset grouped list, hairline dividers
│ └───────────────────────────┘ │
│                               │
│ (☆  Tilføj vare          (+)) │  main action, bottom-fixed (thumb zone)
└───────────────────────────────┘
```

## The UI kit (`src/ui`) [CI: use it, don't copy it]

| Need                               | Use                                                                                                                                                                              |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any button with text               | `<Button variant="primary/secondary/ghost/danger" size wide>`                                                                                                                    |
| Icon-only button                   | `<IconButton label="…"><Icon name="…" /></IconButton>`                                                                                                                           |
| An icon                            | `<Icon name size filled>` (add new shapes to `Icon.tsx`)                                                                                                                         |
| Details / secondary task           | `<Sheet title onClose toolbar footer tall locked>` (the page behind can't scroll while it is open)                                                                               |
| Swipe between the app's pages      | `<SwipePages>` + `<PageNav>` (shell only; all pages stay mounted; rows that swipe themselves keep their swipe, except from the screen edge)                                      |
| Add field at the bottom of a page  | `<AddBar value onChange onSubmit placeholder label canAdd start end above>` inside `<PageBar>`                                                                                   |
| A page's fixed bottom bar          | `<PageBar>` around it (required on a page: a swipe moves the page with a transform, the bar must stay outside)                                                                   |
| Something to look at for a while   | `<FullScreen title onClose footer>` (covers the app, e.g. cooking mode)                                                                                                          |
| A group of settings or content     | `<Card title hint>`                                                                                                                                                              |
| Switch context at the top (store…) | `<Dropdown label options value onChange>` (native picker)                                                                                                                        |
| Pick one of several in a card      | `<Chips>` / `<Segmented>` (2–3 equal options)                                                                                                                                    |
| On/off setting                     | `<Toggle label hint checked onChange>`                                                                                                                                           |
| Form input with label              | `<Field>` / `<SelectField>`; inline input: `<TextInput>`                                                                                                                         |
| Swipe-to-delete list row           | `<SwipeRow onSwipe actionLabel="Slet">` in sheets; on a page use `swipe={false} hold` (hold to delete), so sideways swipes switch pages                                          |
| User-defined order (drag ≡)        | `<SortableList items getKey getLabel renderItem onReorder>`                                                                                                                      |
| A share of a total (bar)           | `<Meter value label marker warn>` (`marker` = a reference line, `warn` = near a limit; explain both in text)                                                                     |
| Parts of a whole (thick bar)       | `<Shares parts total>` + `<ShareDot tone>` in the legend (tones 1–3 differ in lightness)                                                                                         |
| A small column chart (tap a bar)   | `<Bars label bars selected onSelect format average averageLabel axis>`                                                                                                           |
| Step through weeks/months/years    | `<PeriodNav title sub prevLabel nextLabel onPrev onNext onReset canPrev canNext>` (tap the title to return to now)                                                               |
| Short message / undo               | `<Toast message actionLabel="Fortryd" onAction>`                                                                                                                                 |
| A family member                    | `<Avatar member>`                                                                                                                                                                |
| The toast mascot                   | `<Mascot kind mood hat size label>` (hat: season's by default, `null` = none)                                                                                                    |
| Toaster (finished / loading)       | `<Toaster mode="pop" \| "loading">`; confetti: `celebrate(colors, origin, "small" \| "normal" \| "big")` (skips reduced motion)                                                  |
| A finished list ("Godt gået")      | `<CelebrationSheet title heading actionLabel onAction onClose>` + `celebrate(…, "big")`; one thing done: `<Pop active>` around the check + `<Burst />` + `celebrate(…, "small")` |
| Crumbs from a ticked check         | `<Burst />` inside a `position: relative` check                                                                                                                                  |
| Empty screen with the toast        | `<EmptyState mascot="sover" title extra>` (`extra` = suggestions below)                                                                                                          |
| The pot (Madplan's "I aften")      | `<Pot size>`                                                                                                                                                                     |
| A calm notice with the toast       | `<Notice mood title alert>` (no signal, a failed read)                                                                                                                           |
| Loading with the toaster           | `<Toaster mode="loading" caption="Rister…">`                                                                                                                                     |
| Nothing to show / loading          | `<EmptyState icon title>`                                                                                                                                                        |
| Work that takes several seconds    | `<ProgressSteps label steps>` (ticked / current / next steps)                                                                                                                    |
| Pick a colour (palette grid)       | `<ColorGrid label options value taken onChange onCustom>` with `COLOR_PALETTE`; `colorDistance` / `TOO_CLOSE` for look-alikes                                                    |
| A settings row that opens a sheet  | `<NavRow label value icon/media onClick>` in a `<Card flush>`; no `onClick` = a row that only shows something                                                                    |
| Member colours for new people      | `MEMBER_COLORS` (same list as the sign-up trigger)                                                                                                                               |

Utility classes available everywhere: `muted`, `small`, `tiny`, `error`, `spacer`, `row`, `stack`.
Need something the kit doesn't have? Add it to `src/ui` (with its `.ui-*` styles) so every module gets it, rather than building a one-off.

## The toast mascot

- No points or competitions between family members, and no haptics (iOS web apps can't vibrate).
- The toast appears when the list is empty, something is finished, something loads, something fails, or
  you tap it. Never in the middle of the list while shopping.
- One mascot animation at a time; every animation under 1 s; nothing moves with "Reducér bevægelse".
- Amber still only means "tap here". Confetti uses member colours.

## Styling rules [CI]

- **Colours only from tokens** (`var(--bg)`, `--surface`, `--surface-2`, `--surface-3`, `--text`, `--muted`, `--line`, `--accent`,
  `--warn`, `--danger`, `--live`, `--chart-bar`, …) defined in `src/ui/tokens.css`. No hex/rgb/named colours anywhere else.
- **Type sizes from tokens:** `--text-body` (17px), `--text-sub` (15px), `--text-label` (13px), `--text-title` (22px, the page header).
- **Fonts:** body text in `--font` (SF Pro); titles and big numbers in `--font-display` (SF Pro Rounded, built into iOS, so nothing is downloaded).
- **Module classes are prefixed** with the module id: `.shopping-item`, `.meals-day`. State classes use `is-*` (`is-checked`, `is-active`).
  Don't style kit classes (`.ui-*`) from a module; wrap the element in a module class instead.
- **No bare element selectors** in module/app CSS (`button {}` would restyle every module).
- **No inline `style=`** outside the kit.
- Spacing/shape via tokens: `--page-x`, `--radius`, `--radius-sm`, `--tap`, `--safe-top`, `--safe-bottom`, `--ease`.

### Top edge on iPhone

Since iOS 26 a Home Screen app gets a soft system blur ("scroll edge effect") over its top ~40 pt. WebKit replaces it
with a solid fill only when the top centre of the page is a `position: sticky/fixed`, full-width box with an opaque
`background-color` and no `backdrop-filter`. So: the shell's top bar is solid `--bg` (never frosted), a `FullScreen`
layer is opaque, and nothing narrow (a pill, a badge) may be fixed at the top centre. `index.html` keeps the status bar
style `default` (not `black-translucent`, under which the page draws behind the status bar and stays blurred); iOS
reads that tag only when the app is added to the Home Screen, so changing it means removing and re-adding the icon.

## Checklist for a new screen

- [ ] Works one-handed: main action at the bottom, ≥ 44 px targets, compact rows
- [ ] Built from kit components and kit icons; no emoji; no new colours; module-prefixed classes
- [ ] Empty, loading, offline and error states handled (`EmptyState`, `error` text, `Toast`)
- [ ] Ordering is done by dragging (`SortableList`), not ↑/↓ buttons; an "add" field for a growing list sits in the Sheet `toolbar` so it never scrolls away
- [ ] Destructive actions can be undone (`Toast` with "Fortryd") or ask first
- [ ] Looks right in dark **and** light, on a 390 px wide screen
- [ ] Text is short, Danish, sentence case, verb-first buttons
