# Agent OS design system

Mode: **Operate** — the person is here to finish something, so scanability,
contrast and consistency outrank expression. Dark is the reference theme; light
mirrors every role. Values live in `src/styles/tokens.css`; this document is the rule
set that consumes them.

Companion documents: [Vision](../Vision.md), [Domains](../Domains.md) and
[Open-Questions](../Open-Questions.md).

## Current look (v0.0.2)

This section comes from the old `docs/product.md` "Visual direction" section.
It describes the **current look** in v0.0.2. A new visual direction is under
discussion and is **open** (OQ-09 in [Open-Questions](../Open-Questions.md)).
Do not treat this look as the approved target for the Notes mockup.

Dark by default, light optional. Near-black ink surfaces, one violet→blue accent
for interaction, semantic red/amber/green only for status. Precision over
decoration: this is an Operate surface, so density, contrast and consistency win.
No kicker labels above headings, no nested cards, no gradient text, no side
stripes on rounded boxes.

## Interface customisation (direction)

Users must be able to **fully customise the interface**: look, density, layout
and similar. This is a product direction from the owner, not an optional theme
setting. It applies to the whole app, not only Notes, though Notes is part of
it. The design system rules in this file describe the default look and the
baseline quality bar; a custom setup must still be readable and accessible.

How deep customisation goes (which parts, how far, and how users share or
reset a setup) is **open** (OQ-42 in [Open-Questions](../Open-Questions.md)).
Do not draft new visual directions here; that work happens elsewhere.

## 1. Colour roles

| Token                       | Dark                    | Role                                                 |
| --------------------------- | ----------------------- | ---------------------------------------------------- |
| `--bg`                      | `#08090d`               | page canvas                                          |
| `--sidebar`                 | `#06070a`               | icon strip and panel                                 |
| `--surface`                 | `#0e1017`               | dialogs, palette, menus, inputs                      |
| `--raised`                  | `#151822`               | hover on a raised region                             |
| `--hover`                   | `#1b1f2b`               | pointer hover                                        |
| `--selected`                | `#1f2436`               | current nav / selected row                           |
| `--border-soft`             | `rgba(255,255,255,.06)` | hairlines inside a region                            |
| `--border`                  | `#232838`               | panel edges, input borders                           |
| `--border-strong`           | `#2e3446`               | hover border, scrollbar thumb                        |
| `--text`                    | `#f3f5fa`               | primary text                                         |
| `--muted`                   | `#a8afc0`               | body copy, secondary text                            |
| `--faint`                   | `#7d8496`               | timestamps, ids — icon use only below 11px           |
| `--accent`                  | `#a79bff`               | links, active icon, focus                            |
| `--accent-fill`             | `#6c5ce7`               | primary button, brand mark (white text passes 4.5:1) |
| `--accent-soft`             | `rgba(108,92,231,.16)`  | selection wash, callout tint                         |
| `--accent-line`             | `rgba(167,155,255,.32)` | callout border                                       |
| `--green` `--amber` `--red` | status                  | only ever paired with a word                         |

Light theme (`:root[data-theme="light"]`): `--bg #f6f7fb`, `--surface #fff`,
`--text #10131c`, `--muted #4b5365`, accent `#5142c9`. Never hard-code a hex in
a component; if a role is missing, add it here for both themes.

**Contrast floor** — body ≥ 4.5:1, large text ≥ 3:1, icons ≥ 3:1. `--faint` is
the darkest text permitted and only on `--sidebar`/`--bg`; on `--surface` use
`--muted`.

## 2. Type

`--font-sans` (system stack, no webfont) for everything; `--font-mono` for
paths, revisions, ids and code only.

| Token         | px   | Use                              |
| ------------- | ---- | -------------------------------- |
| `--text-xs`   | 11   | labels, badges, meta — the floor |
| `--text-sm`   | 12.5 | panel rows, secondary UI         |
| `--text-base` | 14   | body                             |
| `--text-md`   | 15   | emphasised body, small headings  |
| `--text-lg`   | 18   | section headings                 |
| `--text-xl`   | 22   | —                                |
| `--text-2xl`  | 27   | dialog titles                    |
| `--text-3xl`  | 33   | page `h1` (26px at ≤760px)       |

Weights: 400 body, 500-550 labels and row titles, 600 headings. Tracking:
`-0.03em` at h1, `-0.022em` at h2/h3, `0` at 11px labels (uppercase labels get
`0.08em`). Body measure ≤ 65ch. Numbers in tables and counts are
`font-variant-numeric: tabular-nums`.

## 3. Space, shape, elevation

4px base scale: 4 / 8 / 12 / 16 / 24 / 32 / 48. Region padding 18-24px; row
padding 10-12px vertical; gap between regions 22-32px; more space above a
heading than below it.

Radii: `--radius-sm` 6 · `--radius-md` 9 (buttons, inputs, menu items) ·
`--radius-lg` 14 (dialogs, sheets, the palette) · `--radius-xl` 20 · pill.

Elevation is one soft pair, never a hard offset: `--shadow-1` for palette and
menus, `--shadow-2` for dialogs and sheets. Nothing else casts a shadow.

## 4. Structure

- **One region, one panel.** Regions are separated by `1px --border-soft`
  hairlines. A card inside a card is a defect, not a style.
- **The page owns the `h1`.** Panels never repeat the surface name as a heading.
- **No kicker/eyebrow above a heading**, ever.
- **Lists are rows**: hairline separated, hover `--hover`, selected `--selected`.
  A boxed card is reserved for a draggable unit; there are none today, so no
  cards on the board.
- **One accent per screen.** Accent marks the thing you would click; it never
  fills a background except the primary button and the brand mark.
- **Empty states** are left-aligned: one sentence, one action, no illustration.
- **Delete non-functional chrome.** If a control has no backend, it does not
  ship — no disabled Soon rows, no read-only segmented controls dressed as
  filters.

## 5. Components

**Icon strip** — 58px, `--sidebar`, one 36px row per surface (38px hit area).
Active: `--selected` fill, `--accent` icon. Inactive icon `--faint`, hover
`--muted` + `--hover`. Tooltip on hover and focus; `aria-label` always. Bottom:
utilities icon + a 6px connection dot with `--amber`/`--green` and a shadow ring.

**Panel** — 260px, `--sidebar`, 1px hairline right edge. Header: `Files |
Sessions` segmented control (24-26px tall, `--selected` on the active half) and
a 26px collapse chevron. Rows: 12.5px, 6-7px vertical padding, tree indent in
12px steps with a 12px disclosure cell. Collapsed state persists per surface;
`⌘B` toggles; edge hover peeks without pinning.

**Palette** — 520px max, centered 15vh from the top, `--surface`, `--radius-lg`,
`--shadow-2`. One 42px input row, results in two groups (Navigate, Actions),
10px section labels, rows 34px with the shortcut right-aligned in `--faint`.
Selected row `--selected`. Destructive rows read `--red` and open the surface's
own confirm dialog; the palette never writes directly.

**Buttons** — 36px default, 32px small, 28px inline. Primary: `--accent-fill`
with white text. Secondary: `--raised` with `--border`. Ghost: transparent,
`--muted` text, `--hover` background. Focus: 2px `--accent` outline, 2px offset.

**Inputs** — 36-42px, `--bg` fill, `--border`, `--radius-md`, `--accent`
caret, placeholder `--faint`. Labels 12.5px `--muted` above the field, never
uppercase.

**Status** — a word plus a 6px dot, coloured `--accent` (ready), `--purple`
(doing), `--green` (done), `--amber` (waiting), `--red` (blocked). Colour is
never the only carrier.

**Dialogs** — `--surface`, `--radius-xl`, `--shadow-2`, 24px padding, title 20px,
one sentence of consequence, two buttons (cancel left, action right).
Destructive action is `--red` text on `--red-soft`, not a filled red block.

## 6. States

Every interactive element ships hover, focus-visible, active, disabled and (where
async) busy. Disabled is `opacity .45` and keeps its label. Loading is a sentence
or a 1px indeterminate line, never a spinner. Errors name the problem and the
recovery: "Could not read the workspace. Retry." Warnings that block a write
stay visible until resolved, not as a toast.

## 7. Motion

One authored moment per transition, and only where it explains a change:

- Surfaces cross-fade with a 6px rise, 180ms `--ease-out`.
- The strip's active indicator slides between icons (motion layout animation,
  240ms).
- The panel slides 160ms; the palette fades + scales from 0.98.
- Nothing else animates. No hover-scale on cards, no entrance animation per
  section, no gradient or shimmer text.

`prefers-reduced-motion: reduce` disables all of it in CSS _and_ in JS
(`SurfaceTransition` reads the query itself so jsdom is deterministic).

## 8. Responsive

| Width     | Shell                                                                                                           |
| --------- | --------------------------------------------------------------------------------------------------------------- |
| ≥1440     | strip + panel + content, content max 1240px centred                                                             |
| 1100-1440 | strip + panel, content fluid with 32px gutters                                                                  |
| 760-1100  | panel collapses by default, content 24px gutters                                                                |
| <760      | strip becomes a scrollable 6-icon bottom bar; panel is a bottom sheet; content 16px; h1 26px; tap targets ≥44px |

No horizontal page scroll at any width — the strip, toolbar and board scroll
internally instead.

## 9. Accessibility

Semantic landmarks (`nav`, `main`, `aside`), one `h1` per surface, `aria-current`
on the active destination, `aria-label` on every icon-only control, focus
trapped in dialogs and the palette, focus restored to the trigger, `Esc` closes,
list rows reachable by keyboard with a visible focus ring. Every colour pair
above clears its floor. Text selection and caret are themed from the palette.

## 10. Refusals

Adopted from the craft floor, kept here so they survive review:

No gradient text · no glass or blur as decoration · no side stripe on a rounded
box (full border or tint instead) · no hard offset shadows · no nested cards ·
no card grid as page structure · no eyebrow label · no numbered section kicks ·
no monospace as a costume · no unicode glyph standing in for an icon · no
light/dark chosen by category — the app is used in the evening, so dark leads.

## 11. Navigation: the universal tab bar

The tab strip is the app's navigation, not a per-editor convenience.

- One strip per surface, always visible, independent of the rail's list
  (`Notes · Archive · Sessions` changes the list only).
- A tab holds a **page reference** — a note path, a surface, a session — never a
  surface index. Titles come from the reference; renames rewrite the reference and
  the title together so a tab can never point at a path that no longer exists.
- Opening a page that is already open focuses its tab. Duplicates are impossible by
  construction.
- Closing activates the right neighbour, else the left; closing the last tab shows
  the chooser (`New page`, `Open page`, and `Terminal` while it is still deferred).
- The URL follows the active tab, and a URL change focuses or opens the page it
  names — deep links, Back/Forward and reload are the same mechanism.
- Strip icons launch a surface's default page; they never mutate a hidden current
  surface.
- The set persists per workspace; a payload that cannot be read boots empty rather
  than partially restored.
