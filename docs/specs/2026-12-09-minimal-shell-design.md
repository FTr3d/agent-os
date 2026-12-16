# Minimal shell — design spec

Status: agreed design, not implementation. Date: 2026-12-09. Branch `app-shell`.
Baseline: `8f483da` (design-system pass). Decisions below were selected by the
user in a recorded grilling session; unselected options are noted so the
reasoning survives.

## Intent

Strip the interface to what is functional and keep navigation fast. Minimalism
is the display rule; the navigation rule is _reachability_ — a 58px rail cannot
carry the product alone, so keyboard and palette take over what labels used to
do. Fewer things on screen, fewer clicks to everything.

## Settled decisions

1. **Rail** — 58px icon strip for the six surfaces. No labels, no wordmark
   subtitle, no workspace pill, no section headers, no Soon rows.
   Utilities (Permissions, Recovery, Repositories, theme, sign out) collapse
   behind one bottom icon opening a small menu.
2. **Panel** — 260px, to the right of the strip. Header holds a `Files |
Sessions` switch and a collapse chevron. Collapsible with `⌘B`; hovering the
   strip edge peeks it without pinning; state persists per surface.
   _Interim (2026-12-09):_ the Notes surface still renders its own file pane,
   because that surface is being rewritten on the `notes` branch. The panel's
   Files body therefore stays empty on Notes — two identical lists in one DOM
   is the duplication this design exists to remove — and the tree moves here
   when the notes explorer lands. Deferred work is parked in
   `.superpowers/sdd/2026-12-09-minimal-shell/deferred-task2/`.
   _Selected over:_ one expanding rail (loses the file tree while editing),
   strip-only with an overlay (makes every file action two steps).
3. **Sessions view** — ships with an honest empty state ("No agent sessions
   yet — connect an agent"). Clicking a session does nothing until agents are
   wired; the combined feed and user-side filters are deferred.
4. **Palette** — `⌘K`: navigation, note/task search, create actions, and the
   destructive actions. Destructive commands call the **same handlers** as the
   surface controls, so the existing `ConfirmDialog` remains the only approval
   path. No second gate, no palette-specific confirmation.
5. **Shortcuts** — `g` then `1–6` for surfaces (`⌘1–9` is owned by browsers and
   cannot be intercepted), `⌘K` palette, `⌘B` panel, `?` shortcut sheet, `j/k`
   list movement, `Esc` closes. Suppressed while typing.
6. **Chrome** — no top bar, no breadcrumb, no demo chip, no app footer, no
   identity block. The page owns its `h1`; subtitle on Today only.
7. **Surfaces**
   - Today: one hairline band for the daily note, rows for ready work, one row
     for waiting review. No cards.
   - Kanban: columns are headers over a hairline with a count; tasks are
     hairline-separated rows, not boxes.
   - Review: diff panes stay; the duplicated surface heading is gone; one pending
     count, not two.
   - Projects: the read-only status segmented control becomes plain status text;
     the callout is a tinted block, not a side stripe.
   - Work: provenance block and the `NOT AGENT EXECUTION` caption are removed;
     the simulation is stated once, in the output pane, in plain words.
8. **Phone** — six icons in a scrollable bottom bar; the panel becomes a sheet.
   Labels ≥ 11px, body ≥ 12px.

## Removals

`topbar`, `breadcrumb`, `local-chip`/`demo-chip`, `demo-banner`, `app-footer`,
`identity`, `workspace-label`, the four Soon rows, the "What is real here",
"Agent execution", "Explore the sample workspace" and "Sketch the project
workspace" blocks, `LOCAL · <id>` labels in lists, project meta duplication.

## Save path — removed, deliberately

The `Save` control, the save indicator, the navigate-away confirm, the sign-out
confirm, `DraftStore` and the `beforeunload` guard are **deleted in this branch**
even though autosave lands on `notes`. Consequence, accepted by the user:
between this merge and the notes branch, edited note text has no write path and
leaves without a prompt. Recorded here so the gap is not mistaken for a bug.

## Demo — deleted in full

`src/client/demo.ts` (3,122 lines), 37 `isDemo` branches, the amber chip and badge, the
sample-data banner, the `VITE_DATA_MODE=demo` build and the Vercel preview path
go. This also deletes the in-memory API double (`createDemoApi`) and the five
suites that run real behaviour against it — approval authority, workspace
contracts, recovery parity, recovery settings, demo. Accepted knowingly;
recoverable from git history and to be replaced by a server-backed harness on
the backend branch.

## Deferred, not built

| Item                                               | Owner branch | Constraint set by the user                                                  | Revisit                                      |
| -------------------------------------------------- | ------------ | --------------------------------------------------------------------------- | -------------------------------------------- |
| Autosave, save-state line, removal of dirty guards | `notes`      | debounce + flush on blur/navigate; refuse stale writes on revision conflict | when notes write path lands                  |
| Sessions data, combined agent feed, filters        | `agents`     | all connected agents combined, filtered by the user's current view          | when agent drivers land                      |
| Demo/API test harness replacement                  | `backend`    | keep the approval-authority suite alive                                     | when the backend branch has a server harness |
| Projects status control → editable                 | `projects`   | status changes stay on the surface, not in the palette                      | after this shell lands                       |

## Coordination risk

The panel's Files view duplicates the file tree currently rendered inside
`XWorkspace` (Notes). Two branches will want to own it. Rule for this branch:
the shell panel is the **only** file list; `XWorkspace` drops its left pane.
`Notes` must rebase onto that shape rather than reintroduce a second tree.

## Acceptance

- No `isDemo`, `demo-banner`, `topbar`, `DraftStore`, `Save note`, `Soon`, or
  `LOCAL ·` reference remains in `src/`.
- Every surface reachable by icon, palette and `g`-chord.
- `⌘K` → destructive command → the existing confirm dialog appears.
- Panel collapses/peeks/persists; Sessions shows its empty state.
- 390px: bottom bar scrolls, no horizontal page scroll, panel is a sheet.
- Dark and light both pass the contrast floor; `npm run build` green.
