# Minimal shell — implementation plan

> **For agentic workers:** execute task-by-task with
> `superpowers:executing-plans` (or `subagent-driven-development` for parallel
> slices). Steps use `- [ ]` checkboxes. One commit per task.

**Goal:** Turn the `app-shell` build into the agreed minimal interface: 58px icon
strip, collapsible Files/Sessions panel, ⌘K palette, hairline surfaces, no demo,
no save controls, no non-functional chrome.

**Architecture:** Presentation-only rebuild on the existing stores and HTTP
contract. Two new shell components (`ShellStrip`, `ShellPanel`), one palette
(`CommandPalette`) and one shortcut registry (`keyboard.ts`) sit in front of the
unchanged surfaces. The panel becomes the only file list; `XWorkspace` loses its
left pane. Deletions (demo, save path, chrome) are separate tasks so each is
revertable on its own.

**Tech Stack:** Existing React 19 / TypeScript / Vite / Tailwind 4 / shadcn +
Animate UI / Motion / Express 5 / Vitest. No new dependencies. `motion` for the
two authored transitions only.

**Spec:** `docs/specs/2026-12-09-minimal-shell-design.md`
**Design system:** `docs/design.md`

## Global constraints

- Branch `app-shell`, worktree `/opt/data/agent-os/worktrees/app-shell`. No push
  without a separate go.
- Keep: revision conflicts, permission checks, honest simulation wording,
  Obsidian-compatible links, dark _and_ light parity.
- Delete only what the spec lists. Every deletion task states its test impact.
- No horizontal page scroll at 390 / 768 / 1024 / 1440.
- Labels ≥ 11px, body ≥ 12px; every interactive element has hover, focus,
  disabled and (where async) busy states.

## Review focus

1. **Save removal leaves the app unable to write notes.** The task must delete
   the path _cleanly_ (no half-wired dirty state, no dead `DraftStore`) and the
   regression must be the first line of the commit message.
2. **File-tree ownership.** The panel becomes the only list; a second tree in
   `XWorkspace` is a defect. Notes branch rebases onto this shape.
3. **Palette destructive routing.** A palette command must reach the same
   handler the surface button uses, so the confirm dialog cannot be bypassed.
4. **Demo deletion completeness.** `isDemo`, `VITE_DATA_MODE`, `demo.ts`,
   `vercel.json` demo build and five suites go together or the build breaks
   silently.
5. **Mobile shell.** Bottom bar must not be reachable-behind: it scrolls, and
   the panel sheet must trap focus.

---

## Work packages

- **A — Shell (Tasks 1-4):** strip, panel, sessions, collapse/persist.
- **B — Navigation (Tasks 5-6):** palette, shortcuts.
- **C — Surfaces (Tasks 7-12):** chrome deletions, Today, Kanban, Projects,
  Review, Work.
- **D — Removals (Tasks 13-15):** save path, demo, utilities menu.
- **E — Phone and verification (Tasks 16-17).**

---

## Task 1: Strip + panel scaffold

**Files:** `src/App.tsx`, `src/components/shell/ShellStrip.tsx` (new),
`src/components/shell/ShellPanel.tsx` (new), `src/components/Sidebar.tsx` (replaced),
`src/styles/styles.css`, `src/app/navigation.ts`

- [ ] Replace `.app-shell` grid with `58px | 260px | minmax(0,1fr)`; move the
      sidebar's nav into `ShellStrip` (six destinations + utilities button +
      status dot).
- [ ] `ShellPanel` renders the header (switch + chevron) and a body slot.
- [ ] Keep `aria-current="page"`, `aria-label` per icon, `nav` landmark.
- [ ] Delete `.sidebar`, `.brand`, `.nav-section`, `.nav-item`, `.identity`,
      `.workspace-label` blocks from `styles.css`; add strip/panel blocks per
      `docs/design.md` §5.
- [ ] Surfaces keep their page `h1`; no `.page-heading` right slot remains.

**Verify:** every surface reachable by icon; focus ring visible; no scrollbar on
the strip at 900px height. **Tests:** `navigation.test.tsx` and the nav queries
in `app.test.tsx` switch from button _names_ to `aria-label` queries.

## Task 2: Panel — Files view — DEFERRED (2026-12-09)

Attempted and parked: moving the tree into the panel while the Notes surface
still renders its own pane put two identical lists in the DOM, and removing the
pane broke 61 X-lifecycle tests that drive rename/trash/restore/preview through
it. The notes branch is rewriting that surface now. Work product kept in
`.superpowers/sdd/2026-12-09-minimal-shell/deferred-task2/` (`file-tree.tsx`,
`workspace-actions.ts`, the panel implementation). Re-open this task when the
notes explorer lands; until then the panel's Files body is intentionally empty
on Notes.

**Files:** `src/components/shell/ShellPanel.tsx`, `src/components/workspace/XWorkspace.tsx`,
`src/components/workspace/x-workspace.css`, `src/client/api.ts`

- [ ] Read the tree from `api.entries()` in the panel; folders expand, files
      select, current path highlighted.
- [ ] Selecting a file dispatches the shell's existing `openNote(path)` so the
      Notes surface opens it; no duplicate fetch logic.
- [ ] Remove the file pane (`file-pane`, `file-search`, `file-actions`) from
      `XWorkspace`; the editor fills the surface.
- [ ] Keep new-note / new-folder / today's-note actions in the panel header's
      overflow menu.

**Verify:** clicking a file in the panel opens it in the editor; a second tree
does not exist (`grep file-pane src` = 0). **Tests:** `app.test.tsx` X-lifecycle
suite must be updated to drive the panel instead of the surface pane; expect
~10 assertions to move, not to disappear.

## Task 3: Panel — Sessions view

**Files:** `src/components/shell/ShellPanel.tsx`, `src/client/api.ts`

- [ ] Segmented control switches `files` ↔ `sessions`; state is local, default
      `files` everywhere.
- [ ] Sessions body: `api.sessions()` list — title, source, time, message count;
      rows are not links yet (spec: no destination until agents are wired).
- [ ] Empty and error states: "No agent sessions yet — connect an agent." /
      "Could not read sessions. Retry."
- [ ] No filter UI in this pass (deferred; see spec table).

**Verify:** empty state renders with no agents; no click handler on rows.
**Tests:** new `panel-sessions.test.tsx` covering both states (3 cases).

## Task 4: Panel state

**Files:** `src/components/shell/ShellPanel.tsx`, `src/App.tsx`, `src/app/navigation.ts`

- [ ] `⌘B` toggles; chevron toggles; state persists per surface in
      `localStorage` (`agent-os-panel:<surface>`), defaulting to open ≥1100px and
      closed below.
- [ ] Edge hover peeks (200ms in, 300ms out) without pinning; Escape closes a
      peek but not a pinned panel.
- [ ] Collapsed state must not unmount the panel's data (tree keeps its scroll
      and expansion).

**Verify:** collapse, reload, state restored; peek does not shift content
(panel overlays at <1100px only). **Tests:** `navigation.test.tsx` +
`panel-state.test.tsx` (persistence, default per width via `matchMedia` stub).

## Task 5: Command palette

**Files:** `src/components/shell/CommandPalette.tsx` (ported from `Notes`),
`src/lib/fuzzy.ts` (ported), `src/app/navigation.ts`, `src/App.tsx`,
`src/components/ui/dialog.tsx`

- [ ] Port `useShellCommands` + `fuzzyScore` from the `Notes` branch; drop
      branch-specific commands it does not need.
- [ ] Groups: **Navigate** (six surfaces, utilities), **Notes** (file paths from
      `api.entries()`), **Actions** (new note, new folder, open today's note, new
      task, sync sources, approve/reject pending proposal, trash note).
- [ ] Destructive commands call the same `on` handlers as the surface buttons,
      so `ConfirmDialog` fires. No direct API calls from the palette.
- [ ] `⌘K` opens, `Esc` closes, focus trap + restore, keyboard up/down/enter.

**Verify:** approve-from-palette shows the confirm dialog and the grant is still
zero until confirmed. **Tests:** `palette.test.tsx` — opens with ⌘K, filters,
runs a navigation command, routes a destructive command through the dialog.

## Task 6: Shortcuts

**Files:** `src/app/keyboard.ts` (new), `src/App.tsx`, `src/components/shell/ShortcutSheet.tsx`

- [ ] `g` then `1-6` navigates; 1200ms window, ignored inside inputs, textareas
      and contenteditable.
- [ ] `?` opens the sheet (a simple dialog listing the map); `j/k` moves the
      focused row in the current list; `Esc` closes overlays.
- [ ] No `⌘1-9` (browser-owned).

**Verify:** chords work with the palette closed; `?` does not fire while typing
a note. **Tests:** `keyboard.test.tsx` — chord, suppression, Esc order.

## Task 7: Chrome deletions

**Files:** `src/App.tsx`, `src/styles/styles.css`, `src/components/*.tsx`

- [ ] Delete the top bar, breadcrumb, demo chip, app footer, identity block,
      workspace pill, the four Soon rows, and the Today explainer cards
      ("What is real here", "Agent execution", "Explore the sample workspace",
      "Sketch the project workspace").
- [ ] Page subtitles: Today only. `copy` map loses `eyebrow` and `subtitle`
      where unused.
- [ ] Delete dead CSS: `.topbar`, `.breadcrumb`, `.local-chip`, `.app-footer`,
      `.identity`, `.workspace-label`, `.demo-banner`.

**Verify:** `grep -rn "topbar\|breadcrumb\|app-footer\|local-chip" src` = 0.
**Tests:** `app.test.tsx` shell assertions on the removed chrome are deleted.

## Task 8: Today

**Files:** `src/components/Today.tsx`, `src/components/today-overview.css`

- [ ] Daily note becomes one hairline band: date, path, `Open`.
- [ ] Ready work: rows with title + one-line brief + status word.
- [ ] Waiting review: one row with the pending count and a `Review` action.
- [ ] Remove the rail column; sections stack at full width.
- [ ] Keep refresh, error and retry behaviour exactly (they are the honesty
      signals that remain).

**Verify:** no bordered card remains on Today; error states still render and
retry works. **Tests:** `today-ui.test.tsx` selectors updated to the row
structure; all 12 behaviour assertions kept.

## Task 9: Kanban

**Files:** `src/components/kanban/TaskBoard.tsx`, `src/styles/styles.css`,
`src/components/kanban/task-workflows.css`

- [ ] Columns: header row (dot, name, count) over a hairline; no column
      background or border.
- [ ] Tasks: hairline-separated rows with title, one-line brief, inline actions
      on hover/focus; no card boxes.
- [ ] Column headings are `h2` under the page `h1`.
- [ ] Empty column: one muted sentence, no dashed box.

**Verify:** zero `border-radius` + `border` pairs on task rows; counts match.
**Tests:** `taskbinding-ui.test.tsx` and the Kanban parts of `app.test.tsx`
query by row role/text; drag is still absent, so no new interaction tests.

## Task 10: Projects

**Files:** `src/components/Projects.tsx`, `src/styles/styles.css`

- [ ] The read-only status segmented control becomes plain status text (word +
      dot) next to the project name.
- [ ] Callout: tinted block with full border (`--accent-line`), no left stripe.
- [ ] Drop duplicated meta lines (revision label stays in the detail header
      only, once).

**Verify:** no `role="tablist"` on a non-interactive status; one status per
project on screen. **Tests:** `app.test.tsx` projects suite — the status
assertion moves from tab selection to text.

## Task 11: Review

**Files:** `src/components/Review.tsx`, `src/components/review.css`

- [ ] One pending count (badge), not the caption + badge pair.
- [ ] Diff panes keep their headers; drop any inner card chrome beyond the code
      surface.
- [ ] Rail rows: title + status word + source, hairline separated.

**Verify:** one `Pending` count element; approve/reject flows unchanged.
**Tests:** `review-ui.test.tsx` — count assertion deduplicated; 14 cases stay.

## Task 12: Work

**Files:** `src/components/Work.tsx`, `src/styles/styles.css`,
`src/components/kanban/task-workflows.css`

- [ ] Remove the provenance block and the `NOT AGENT EXECUTION` caption.
- [ ] State simulation once, inside the output pane: "Simulated output — no
      agent ran." (kept when `simulated` is true; removed when a real driver
      reports otherwise).
- [ ] Brief and output share one border, divider between panes only.

**Verify:** the simulation sentence is present in demo/simulated runs and absent
for real runs. **Tests:** `app.test.tsx` Work assertions updated to the new
sentence; the "no runs/tokens reported" honesty test must still pass.

## Task 13: Remove the save path

**Files:** `src/components/workspace/XWorkspace.tsx`, `src/App.tsx`, `src/app/drafts.ts`,
`src/styles/styles.css`

- [ ] Delete the `Save note` button, `save-indicator`, `dirty` prop plumbing,
      `DraftStore`, the navigate-away confirm, the sign-out confirm and
      `beforeunload`.
- [ ] Remove `reportDirty` from `App` and every caller.
- [ ] Commit message opens with: "BREAKING (temporary): notes cannot be saved
      until the notes branch lands autosave."

**Verify:** `grep -rn "DraftStore\|reportDirty\|save-indicator\|Save note" src`
= 0; the editor still renders and accepts typing. **Tests:** delete the draft
and guard cases in `app.test.tsx` (~6) and `tests/approval-*` if they assert the
guard; record the deletions in the commit body.

## Task 14: Delete demo

**Files:** `src/client/demo.ts` (delete), `src/client/api.ts`, `src/App.tsx`,
`src/components/shell/Login.tsx`, `vercel.json`, `docs/reference/vercel-preview.md`,
`tests/client/demo.test.ts`, `tests/demo-ui.test.tsx`, `tests/helpers/policy-fixture.ts`,
`tests/agents/approval-authority.test.ts`, `tests/workspace/workspace-contracts-regressions.test.ts`,
`tests/workspace/recovery-settings-parity.test.ts`, `tests/workspace/recovery-settings.test.tsx`

- [ ] Delete `src/client/demo.ts`; `api` becomes the HTTP client only; remove every
      `isDemo` branch (37) and the `VITE_DATA_MODE` reference.
- [ ] Delete the five suites that import `createDemoApi` and the demo docs;
      drop the demo build from `vercel.json`.
- [ ] `package.json`: no demo script remains.

**Verify:** `grep -rn "isDemo\|VITE_DATA_MODE\|createDemoApi" src domain` = 0;
`npm run build` green. **Tests:** 519 → roughly 430; the deleted names are
listed in the commit body.

## Task 15: Utilities menu

**Files:** `src/components/shell/ShellStrip.tsx`, `src/components/ui/workspace-menu.tsx`

- [ ] One bottom icon opens a 210px menu: Permissions, Recovery, Repositories,
      theme toggle, sign-out (when authenticated).
- [ ] Utilities whose backend is missing are omitted entirely — no disabled
      rows, no `Soon` tags (spec §7).
- [ ] Menu uses `--surface`, `--radius-md`, `--shadow-1`; keyboard navigable;
      `Esc` closes and focus returns to the icon.
- [ ] Token pass on the three dialogs so their frames match `docs/design.md` §5.

**Verify:** all utilities reachable in two clicks; no dead menu entries.
**Tests:** `permissions-wiring.test.tsx`, `repository-wiring.test.tsx`,
`recovery-settings.test.tsx` keep passing with the new opener.

## Task 16: Phone shell

**Files:** `src/components/shell/ShellStrip.tsx`, `src/components/shell/ShellPanel.tsx`,
`src/styles/styles.css`

- [ ] <760px: strip becomes a horizontally scrollable bottom bar (six icons,
      44px targets, safe-area inset); panel becomes a bottom sheet with a
      backdrop and focus trap.
- [ ] Content 16px gutters; h1 26px; no horizontal page scroll.
- [ ] Palette and dialogs go full-width minus 16px.

**Verify:** at 390px `scrollWidth === innerWidth`; bottom bar reachable with the
thumb; sheet closes on backdrop and `Esc`. **Tests:** `navigation.test.tsx`
phone cases; `review-ui.test.tsx` phone-pane case unaffected.

## Task 17: Verification and docs

- [ ] `npm run build` (tsc + vite + tsc server).
- [ ] `npm test` — record the new count and every deleted suite in the PR body.
- [ ] Screenshot matrix: Today, Notes, Review, Projects, Kanban, Work at 390 /
      768 / 1440, dark and light; palette and panel collapsed/expanded.
- [ ] Run `impeccable detect --changed` over the rebuilt files; triage findings
      in the commit message.
- [ ] Update `docs/design.md` §5 if any component drifted, and `docs/status.md`.

**Definition of done:** spec acceptance list green, build green, tests green
minus the documented deletions, screenshots reviewed, PR #5 body updated with
the deletions and the save-path regression.

## Out of scope

Autosave and save-state (notes) · sessions data/filters (agents) · editable
project status (projects) · demo-harness replacement (backend) · any new backend
route · drag-and-drop on the board · new dependencies.
