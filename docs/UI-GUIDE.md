# HomeHubb UI guide

HomeHubb is used **with one hand, in a shop, often in a hurry**. Every screen should feel like the Shopping list.
Rules marked **[CI]** are enforced automatically; the rest are checked in review.

## Principles

1. **One job per screen.** The page shows the list/content; details and secondary tasks open in a **Sheet** from the bottom.
2. **Thumb zone.** The main action lives at the **bottom** (like the add bar). Top of the screen = title + context only.
3. **Big targets.** Every tap target is at least **44 × 44 px** (`--tap`). Rows are ≥ 56 px high.
4. **Tap the thing itself.** Tapping a row does the obvious action (tick off); the `⋯` button opens the details sheet.
5. **Dark first.** Design in dark mode (the default), then check light. Never hard-code a colour.
6. **Calm, not busy.** At most one accent-coloured element per row; secondary info in `muted` text; emojis for categories, not decoration.
7. **Plain English, short.** Buttons are verbs ("Add", "Clear bought", "Save"); no jargon.

## Page anatomy

```
┌───────────────────────────────┐
│ Title                  (me)   │  app top bar (provided by the shell)
│ [Chip][Chip][Chip] →          │  optional: Chips to switch context (store, week…)
│ status line · small actions   │  optional: muted one-liner
│                               │
│ GROUP TITLE                   │  content: grouped cards/lists
│ ┌───────────────────────────┐ │
│ │ ○ Row                 ⋯   │ │
│ └───────────────────────────┘ │
│                               │
│ [ main action, bottom-fixed ] │  thumb zone
└───────────────────────────────┘
```

## The UI kit (`src/ui`) [CI: use it, don't copy it]

| Need                                | Use                                                           |
| ----------------------------------- | ------------------------------------------------------------- |
| Any button with text                | `<Button variant="primary/secondary/ghost/danger" size wide>` |
| Icon-only button (⋯ ↑ × +)          | `<IconButton label="…">` (label is required for VoiceOver)    |
| Details / secondary task            | `<Sheet title onClose toolbar footer tall>`                   |
| A group of settings or content      | `<Card title hint>`                                           |
| Pick one of several (stores, weeks) | `<Chips>` (scrolling row) / `<Segmented>` (2–3 equal options) |
| Form input with label               | `<Field>` / `<SelectField>`; inline input: `<TextInput>`      |
| A family member                     | `<Avatar member>`                                             |
| Nothing to show / loading           | `<EmptyState emoji title>`                                    |
| Member colour choices               | `MEMBER_COLORS`                                               |

Utility classes available everywhere: `muted`, `small`, `tiny`, `error`, `spacer`, `row`, `stack`.
Need something the kit doesn't have? Add it to `src/ui` (with its `.ui-*` styles) so every module gets it, rather than building a one-off.

## Styling rules [CI]

- **Colours only from tokens** (`var(--bg)`, `--surface`, `--surface-2`, `--text`, `--muted`, `--line`, `--accent`, `--deal`, `--warn`, `--danger`, …) defined in `src/ui/tokens.css`. No hex/rgb/named colours anywhere else.
- **Module classes are prefixed** with the module id: `.shopping-item`, `.meals-day`. State classes use `is-*` (`is-checked`, `is-active`).
- **No bare element selectors** in module/app CSS (`button {}` would restyle every module).
- **No inline `style=`** outside the kit.
- Spacing/shape via tokens: `--page-x`, `--radius`, `--radius-sm`, `--tap`, `--safe-top`, `--safe-bottom`.

## Checklist for a new screen

- [ ] Works one-handed: main action at the bottom, ≥ 44 px targets
- [ ] Built from kit components; no new colours; module-prefixed classes
- [ ] Empty, loading, offline and error states handled (`EmptyState`, `error` text)
- [ ] Looks right in dark **and** light, on a 390 px wide screen
- [ ] Text is short, English, verb-first buttons
