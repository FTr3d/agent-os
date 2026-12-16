# Universal tab bar — task plan

Spec: [2026-12-11-tab-navigation-design.md](../specs/2026-12-11-tab-navigation-design.md).
Branch `app-shell`. Gate: GitHub Actions `verify` after each push — never a local
full suite. Read `AGENTS.md` first: components resolve Animate UI → shadcn → keep.

Each task names its files, its acceptance and what it breaks.

---

## 1 · The tab model, as a pure module

**Files** new `src/components/tabs/tabState.ts`, new `tests/shell/tab-state.test.ts`.

- `PageRef` (`note` | `surface` | `session`), `Tab { id, ref, title }`, state
  `{ tabs, activeId }`.
- Reducer: `openOrFocus(ref)`, `closeTab(id)` (neighbour activation rule),
  `activate(id)`, `reorder(from,to)`, `retitle(id,title)`, `dropUnresolvable(ids)`.
- Ids are generated once per tab; the same `ref` never produces two tabs.
- Pure and DOM-free, like `paneState.ts` before it.

**Accept** — unit tests cover: focus-don't-duplicate, close-activates-neighbour,
close-last-empties, retitle on rename, unresolvable drop after retry.

---

## 2 · One strip in the surface, not per pane

**Files** `src/components/workspace/XWorkspace.tsx`, new `src/components/tabs/PageTabs.tsx`,
`src/components/workspace/x-workspace.css`; delete the per-pane `TabBar` mount.

- `PageTabs` renders from the tab state: tabs, hover `×`, trailing `+`.
- One page is visible at a time; `paneState`'s split tree is left in place but no
  longer rendered (dormant, documented as such).
- The active tab's page decides what the content area renders.

**Accept** — opening a second note appends a tab and leaves the first open; the
strip survives a rail-list switch untouched. **Breaks** — `notes-panes` tests that
assert per-pane tab strips; they move to `PageTabs`.

---

## 3 · Wire every opener to open-or-focus

**Files** `src/components/workspace/XWorkspace.tsx`, `src/App.tsx`, `src/app/navigation.ts`.

- Rail rows, `[[wikilinks]]`, hover-preview "Open", palette notes commands and deep
  links all call `openOrFocus({kind:"note",path})`.
- Deep link `?surface=Notes&path=…` opens or focuses; the URL tracks the active tab.
- Switching the rail list calls nothing on the tab state.

**Accept** — clicking the same file twice focuses one tab; switching
Notes → Sessions → Archive leaves the open note, its scroll and its caret intact.

---

## 4 · Strip icons launch

**Files** `src/components/shell/ShellStrip.tsx`, `src/App.tsx`, `src/app/navigation.ts`.

- Each icon calls `openOrFocus` with that surface's default page: Projects home,
  Kanban home, Chat home (`{kind:"surface"}`), Notes → the notes list's own page.
- The strip never mutates a hidden "current surface"; the active tab is the only
  notion of where you are.

**Accept** — pressing Chat twice gives one chat tab; pressing Notes while a note is
open focuses the notes tab, it does not close the note.

---

## 5 · The empty tab state

**Files** new `src/components/tabs/NewPageChooser.tsx`, `src/components/tabs/PageTabs.tsx`.

- No tabs: the content area shows a chooser built on shadcn `dropdown-menu` —
  `New page`, `Open page`, `Terminal` (disabled, "not yet").
- `New page` opens a note tab; `Open page` opens the notes list in the panel and
  focuses the file filter.

**Accept** — closing the last tab shows the chooser; the chooser's items are
reachable by keyboard; the terminal entry is visibly disabled with a reason.

---

## 6 · Persistence

**Files** `src/components/tabs/tabState.ts`, `src/App.tsx`, new test.

- Store `{tabs: PageRef[], activeId}` per workspace; restore on boot after auth.
- Missing pages: resolve once, retry once, then drop and note it in the console.
- Versioned key; an unreadable payload boots empty rather than throwing.

**Accept** — reload restores the same tabs and active page; a renamed/deleted note
does not block boot.

---

## 7 · The five reported defects

**Files** `src/components/workspace/x-workspace.css`, `src/components/notes/PageIdentity.tsx`,
`src/components/tabs/PageTabs.tsx`, `src/components/workspace/XWorkspace.tsx`.

- **D2** folder `+`: inline at the row's right edge, vertically centred, never
  overlapping the first child.
- **D3** hover leak: the folder `+` and its "New note" foot row reveal from that
  folder's own row/subtree, never from the list's hover.
- **D5** notes chrome: tab pills lose their boxed look (text + underline or quiet
  pill, matching the rail); `Add icon` / `Add cover` stop rendering as body buttons
  until the pointer is in the title block; the `⋯` pins to the heading's right edge,
  baseline-aligned with the title, not centred under it.
- **D1**, **D4** are already satisfied by tasks 3 and 2 — verified here, not rebuilt.

**Accept** — screenshots at 1440 and 390 in the PR body; no element overlaps another
at the folder boundary; hovering anywhere in the list reveals only the list's own
foot row.

---

## 8 · Verification and record

- CI green on the branch head; every rerun explained.
- `docs/status.md`, `docs/design.md` §Notes, PR body and wiki page 18 updated to the tab
  model; the split-pane deferral recorded in `docs/notes-deferred-features.md`.

---

## Order

1 → 2 → (3, 4 in parallel) → 5 → 6 → 7 → 8. Task 2 breaks the pane tests, so it lands
before anything that touches opening; task 7 is CSS-only and can run last without
holding anything up.

## Risks

- **Persistence is the only new failure mode**: a bad payload must boot empty, never
  throw. Test the unreadable case explicitly.
- **Dormant split code** will read as dead weight. Say in the commit why it stays.
- **Tab titles on rename** must update in place; a stale title is the most visible
  bug this model can produce.
