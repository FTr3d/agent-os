# Notes on phone — Obsidian/Notion mobile design

Status: **specified, nothing implemented.** Branch `app-shell`. Decisions taken 2026-12-10 with the user against a rendered six-frame mock (`/workspace/hermes/cache/scratch/notes-mobile/mock.html`).

## Why

The notes surface is the app's main screen. On a 390px phone it currently renders as a squeezed desktop panel: labelled inputs, a full-width `Files | Trash` switch, three stacked text buttons, 40px flat rows, a 16px title and a six-button toolbar that wraps into a grid. The user supplied Notion and Obsidian mobile screenshots as the target: floating chrome, borderless rows with a filled selection, large quiet type, one bottom pill.

## Decisions (user-confirmed)

| #   | Decision                                                                                                                                                                          |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | **A · Obsidian rows** for the file list: 46px borderless rows, chevron gutter, folder/file glyphs, open note as a filled row.                                                     |
| Q2  | **D · Full-screen note**: the app strip is hidden while a note is open; a single floating pill at the bottom carries back, search, new note, word count and ☰ (opens the panel). |
| Q3  | **Files + Search only** in the sheet menu; Tags / All properties / Bookmarks deferred.                                                                                            |
| Q4  | **Yes** to a live `N files · M folders` count and a one-line empty state.                                                                                                         |
| Q5  | Tabs become **`Files \| Archive \| Sessions`**, used "as a main screen of sorts". Sessions moves out of the panel header.                                                         |
| Q6  | **Archive = the existing removed-notes bucket, renamed**; permanent delete lives inside it and spells out the verb. No second bucket, no `Archive/` folder convention.            |
| Q7  | Trash actions move to **a row action plus the page `⋯` sheet**; the tab disappears, the action does not.                                                                          |
| Q8  | **Delete the Today surface entirely.** Its building block — the daily-note call and `Daily/YYYY-MM-DD.md` convention — stays in Notes as `Today's note`.                          |

`Q1`–`Q4` were answered against rendered frames A/B/C (list) and D/E/F (note screen); `Q5`–`Q8` were answered as prose and carry no mock.

## Blast radius

- **`SURFACES` 8 → 7**: `src/app/navigation.ts` and every consumer (`ShellStrip`, palette, chords). Today's page component and its stylesheet go with it.
- **Keyboard**: `g 1..6` no longer maps one-to-one; chords renumber to five plus Agents, and `tests/shell/keyboard.test.tsx` / `navigation.test.tsx` change with them.
- **Tests referencing Today**: `tests/today-ui.test.tsx` is deleted; `app.test.tsx`, `navigation.test.tsx`, `command-palette.test.tsx` drop their Today cases. None of these are skipped silently — the removals are listed in the task commit that deletes the surface.
- **Panel header**: loses its `Files | Sessions` switch; the notes rail owns the tabs. `tests/shell/panel-sessions.test.tsx` moves to the rail's Sessions tab.
- **Server**: unchanged. `api.trash()` keeps its name and contract; the rename is presentational.
- **Desktop**: rows and tabs restyle in the rail; the reading column and split panes are untouched.

## Look

- **Header**: `Notes` at 24px/650 with a muted 11px count line under it (`49 files · 10 folders`).
- **Tabs**: a breadcrumb pill row — 17px/600, selected pill `--hover` with a `--border-soft` edge, 32px tall.
- **Search**: 42px rounded fields (`--surface`, 14px radius), labels for screen readers only.
- **Rows**: 46px, 12px radius, 16.5px label, chevron in a 14px gutter, folder/file glyph at 15px; selected row `--hover` with `--text`; press feedback on `:active`.
- **Floating bar**: pill, `--surface` at 92%, 1px `--border`, 40px buttons, accent-filled primary, sits 14px above the strip (or the safe-area edge when the strip is hidden).
- **Note**: page icon, title 27px/700 with `-0.025em` tracking, body 16px/1.7 on `--muted`, links in `--link`.
- **Contrast rule discovered in the mock**: `--faint` clears 4.5:1 on `--surface` but only reaches 4.4:1 on `--hover`; metadata inside a selected row uses `--muted`. This applies to the shipped CSS, not just the mock.

## Not in scope

Tags, All properties, Bookmarks; session→chat wiring (read-only rows); any server change; autosave (the `notes` branch owns it); the desktop reading column.

## Open questions

None. The frontier is empty; this spec is the artifact awaiting approval to execute.
