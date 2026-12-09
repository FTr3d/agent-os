# Agent OS design system

Mode: **Operate**. The visitor completes a task; scanability and consistency
outrank expression. Reference theme is dark; light mirrors every role.

## Roles

| Token | Dark | Role |
|---|---|---|
| `--bg` | `#08090d` | page canvas |
| `--sidebar` | `#06070a` | navigation rail |
| `--surface` | `#0e1017` | panels, cards, inputs on canvas |
| `--raised` | `#151822` | hover / nested row |
| `--hover` | `#1b1f2b` | pointer hover |
| `--selected` | `#1f2436` | current item |
| `--border-soft` | `rgba(255,255,255,.06)` | hairlines inside a surface |
| `--border` | `#232838` | panel edges, input borders |
| `--text` | `#f3f5fa` | primary text |
| `--muted` | `#a8afc0` | body copy, secondary text |
| `--faint` | `#7d8496` | meta, timestamps (floor: 4.5:1 on surface) |
| `--accent` | `#a79bff` | links, active icon |
| `--accent-fill` | `#6c5ce7` | primary button, brand mark |
| `--accent-soft` | `rgba(108,92,231,.16)` | selection, callout tint |
| `--green/amber/red` | status | only for status, never decoration |

Light theme: `--bg #f6f7fb`, `--surface #fff`, `--text #10131c`, accent `#5142c9`.

## Type

`--font-sans` system stack; `--font-mono` for paths, ids and code only.
Scale: 11 / 12.5 / 14 / 15 / 18 / 22 / 27 / 33 px. Headings weight 600,
tracking `-0.022em` (`-0.03em` at h1). Body measure ≤ 65ch.

## Space and shape

4px base scale. Radii: 6 (control) / 9 (button, input) / 14 (panel, card) / 20
(dialog) / pill. One elevation (`--shadow-1`); dialogs get `--shadow-2`.

## Structure rules

- One panel per surface region. Flat sections separated by `1px --border-soft`
  hairlines — never a card inside a card.
- The page owns the `h1`; panels never repeat the surface name as a heading.
- No eyebrow/kicker above a heading.
- Lists are rows with hairlines; cards only where the unit is draggable
  (Kanban) or independently actionable.
- Empty states are left-aligned, one sentence plus one action.

## Motion

One authored moment: the sidebar active indicator slides between rows
(`motion` layout animation), surfaces cross-fade with a 6px rise on navigation.
Everything honours `prefers-reduced-motion` (JS and CSS).
