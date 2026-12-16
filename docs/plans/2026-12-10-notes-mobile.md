# Notes mobile — task plan

Spec: [2026-12-10-notes-mobile-design.md](../specs/2026-12-10-notes-mobile-design.md). Branch `app-shell`, PR #5. Gate: GitHub Actions `verify` (full suite + build) on every push — never a local full-suite run.

Each task lists its files, its acceptance and what it breaks. A task that deletes behaviour names it in the commit subject.

---

## 1 · Rail tabs: Files | Archive | Sessions

**Files** `src/components/workspace/XWorkspace.tsx`, `src/components/shell/ShellPanel.tsx`, `src/components/workspace/x-workspace.css`, `tests/shell/panel-sessions.test.tsx`.

- The rail's `Files | Trash` switch becomes `Files | Archive | Sessions`.
- `ShellPanel`'s header loses its own `Files | Sessions` switch; the panel body is whatever the rail renders.
- Sessions keeps today's DTO and behaviour: lazy fetch on first open, title + muted `source · time · messages`, honest empty state, error + Retry, rows non-interactive.
- Archive shows the existing removed-notes list.

**Accept** — one switch in the app, three tabs, sessions fetch happens only when the tab opens. **Breaks** — `tests/shell/panel-sessions.test.tsx` moves from the panel header to the rail tab; update, do not delete.

## 2 · List rows, header count, empty state

**Files** `src/components/workspace/XWorkspace.tsx`, `src/components/workspace/x-workspace.css`.

- 46px rows, 12px radius, chevron gutter, 15px folder/file glyph, selected `--hover` + `--text`, `:active` feedback.
- Header: `Notes` 24px/650 and a live `N files · M folders` line; the `FILESYSTEM` micro-label goes.
- Empty state: one sentence plus one action, left aligned (replacing the two-sentence block).

**Accept** — a 12-deep tree stays readable at 390px; the count matches the tree payload; no row exceeds one line.

## 3 · Search as pills

**Files** `src/components/workspace/XWorkspace.tsx`, `src/components/workspace/x-workspace.css`.

- Labels become screen-reader-only; the two inputs become 42px rounded fields with `--surface`, 14px radius.
- Keep `htmlFor`/`id` pairs and both placeholders — the tests query them by label.

**Accept** — both fields still resolvable by `getByLabelText`; 16px input text so iOS does not zoom on focus.

## 4 · Full-screen note

**Files** `src/components/workspace/XWorkspace.tsx`, `src/components/App.tsx` (or the shell that owns the strip), `src/components/workspace/x-workspace.css`.

- While a note is open at ≤760px, the app strip is hidden and the editor fills the viewport (safe-area padded).
- Floating pill: back to files, search (focuses the file filter), new note, `1,284 words` badge, `☰` opens the panel.
- Word count derives from the draft text; no new API.

**Accept** — strip is absent only while a note is open; every pill action reachable by keyboard label; back returns to the list with scroll position kept.

## 5 · Note typography

**Files** `src/components/notes/PageIdentity.tsx` (class only), `src/components/workspace/x-workspace.css`.

- Page icon above the title; title 27px/700 `-0.025em`; body 16px/1.7 in `--muted`; links `--link`.
- Metadata inside a selected row uses `--muted`, never `--faint` (4.4:1 on `--hover`).
- CodeMirror inherits the same body size and line height.

**Accept** — measured body 16px and line height 1.7 in both editor and preview; no text below the 11px label floor.

## 6 · Archive rename and trash actions

**Files** `src/components/workspace/XWorkspace.tsx`, `src/components/workspace/x-workspace.css`, and the tests that name Trash.

- The removed-notes view is labelled **Archive**; inside it the destructive action reads **Delete permanently** and keeps its confirm.
- Each note row gains a `⋯` action opening the same sheet as the page header: `Rename / move`, `Move to trash`.
- Server untouched: `api.trash()` and its semantics stay as they are.

**Accept** — no visible string says "Trash" except the destructive verb; the row menu and page menu share one component; a note moved from the row menu disappears from the list without a reload.

## 7 · Delete the Today surface

**Files** `src/app/navigation.ts`, `src/components/shell/ShellStrip.tsx`, `src/components/Today.tsx` (delete), `src/components/today-overview.css` (delete), palette, `src/app/keyboard.ts`, and the tests listed below.

- `SURFACES` drops to seven; Today's page component and stylesheet are deleted.
- Palette entries, `g`-chords and `?` sheet renumber.
- **Kept**: `loadDaily()` / the `Daily/YYYY-MM-DD.md` convention and the `Today's note` action inside Notes.
- Commit opens with `BREAKING: the Today surface is gone; the daily-note block stays in Notes.`

**Breaks** — `tests/today-ui.test.tsx` deleted; Today cases removed from `app.test.tsx`, `navigation.test.tsx`, `command-palette.test.tsx`, `keyboard.test.tsx`. Every removal is listed in the commit body.

## 8 · Verification and record

- CI green on the branch head (full suite + build); note any rerun and why.
- `docs/status.md` updated; PR #5 body refreshed; wiki page 18 gains a "Notes on phone" section with the decision table.
- `docs/design.md` §Notes updated to describe the mobile note screen and the tab set.

**Accept** — the status doc, the PR body and the wiki agree on the same tab set, the same seven surfaces and the same Archive semantics.

---

## Order

1 → 2 → 3 independent of 7; 4 → 5 depend on 2's layout; 6 after 1; 7 last before 8 (it renumbers what 1–6 touch). Dispatch at most two in parallel, and only when their files do not overlap.

## Risks

- **Chord renumbering** is the only change that can silently break muscle memory; the sheet and palette must be updated in the same commit as `SURFACES`.
- **Hidden strip** removes one tap to surface switching; the ☰ pill is the only route while a note is open — if that proves annoying in use, the fix is a strip-on-hover, not a redesign.
- **Archive naming** rides on a bucket whose internals still say trash; that mismatch is deliberate and is why the destructive verb is spelled out.
