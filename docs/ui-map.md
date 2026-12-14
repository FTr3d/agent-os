# UI map — every visible thing, where it sits, and the code that draws it

Date: 2026-12-14, third pass (calendar rows re-verified by the Task 12
integration/a11y pass, same day — the fixes that pass made are marked below).
Source: the running app (`npm run dev`, auth disabled) at
`277c3ee` on `Notes` plus the working tree's uncommitted edits, rendered at
1440×900 and 390×844 in Chromium. Dead CSS for the removed Today/Projects/Work
shells (`.rail-*`, `.work-*`, `.focus-task`, `.project-*`, `.task-*` leftovers)
was deleted without a visible change, so this date still stands as the last
visual capture. This is a **map, not a spec**: it describes
what is on screen and points at the component that draws it. Reference
screenshots for the visible claims: `/opt/data/agent-os/session-reports/ui-map-screens`
(one PNG per state at 1440×900 and 390×844, captured with a Playwright
sweep plus live checks).

**Use it like this.** A spatial phrase ("bottom left of the Notes page", "the
box that opens from the three dots") resolves in three steps:

1. Find the surface in §2–§4 (or the overlay in §5).
2. Find the region in that surface's table — position, what you see, selector.
3. Edit the component named there; the selector is the stable anchor, the line
   numbers are orientation only (they drift, selectors rarely do).

If the phrase does not fit any row, §7 indexes the phrases this map was built
for, and §8 records the three portal hosts that make "the rail" live in a
different file than the thing that renders it.

---

## 1. Shell anatomy (all surfaces)

The shell is a CSS grid: **58px icon strip | 260px panel | rest**. Collapsing
the panel sets the middle track to `0px` and leaves the panel mounted
(`inert`, opacity 0) — the track is kept so it can animate.

```
┌────┬───────────────────────────┬──────────────────────────────────────────┐
│ 1  │ 2  panel header           │ 4  page-strip-host                       │
│    │ Notes Archive Sessions    │    Kanban  Weekly review.md  Chat  +     │
│ 58 │ ⌕  +  ‹                   ├──────────────────────────────────────────┤
│ px │───────────────────────────│ 5  surface-stack                         │
│    │ 3  panel body             │    .surface-panel (the visible surface)  │
│    │    (Notes rail host)      │                                          │
│    │                           │                                          │
│ ⋮  │                           │                                          │
│ ☰  │  footer note              │                                          │
│ ●  │                           │                                          │
└────┴───────────────────────────┴──────────────────────────────────────────┘
```

| #   | What you see                                                                  | Position                                         | Component (file:line)                                                                    | Selector / CSS                                                                    |
| --- | ----------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | Icon strip, one icon per surface (Notes, Kanban, Chat)                        | Full height, left edge                           | `ShellStrip.tsx:27–91`                                                                   | `.shell-strip` (`styles.css:206`), `.strip-item`, active pill `.strip-active`     |
| 1a  | Utilities hamburger                                                           | Bottom of the strip, above the dot               | `App.tsx:946–963` passes `menu`, trigger from `ui/workspace-menu.tsx:59–71`              | `.strip-item.menu-trigger`, aria-label `Utilities`                                |
| 1b  | Amber connection dot                                                          | Bottom of the strip, last item                   | `ShellStrip.tsx:82–87`                                                                   | `.status-dot.warning`                                                             |
| 2   | Panel header: surface view tabs, search glyph, create glyph, collapse chevron | Top of the 260px panel                           | `ShellPanel.tsx:59–80`; tabs + glyphs are portalled in from `XWorkspace.tsx:3938–4001`   | `.panel-header`, `.panel-tabs` (host), `.panel-collapse`                          |
| 3   | Panel body — the Notes file rail is portalled here                            | Below the header, 260px wide                     | `ShellPanel.tsx:81–87` (`data-testid="panel-body"`); rail built at `XWorkspace.tsx:4023` | `.panel-body.notes-rail`                                                          |
| 4   | Page strip: one tab per open page, close `×` on hover, trailing `+`           | Top of the content column, full width, 44px tall | `App.tsx:999` hosts it; `tabs/PageTabs.tsx:117–147` renders it                           | `.page-strip-host`, `.page-tabs`, `.page-tab`, `.page-tab-close`, `.page-tab-new` |
| 5   | The active surface                                                            | Fills the content column below the strip         | `App.tsx:1000–1056`                                                                      | `.surface-stack`, `.surface-panel`; `main[data-surface="…"]`                      |
| 5a  | Shell-level error banner                                                      | Top of the content column, above the surface     | `App.tsx:993–997`                                                                        | `.notice.error.shell-alert`                                                       |
| 5b  | "Show panel" chevron when the panel is collapsed                              | Floating at the left edge of the content         | `App.tsx:979–991`                                                                        | `.panel-expand`                                                                   |
| 5c  | Invisible hover strip that peeks the panel (<1100px)                          | Left edge of the content column                  | `App.tsx:971–978`                                                                        | `.panel-peek-edge`                                                                |
| —   | Overlays live outside the grid                                                | Above everything                                 | `App.tsx:1060–1083`                                                                      | see §5                                                                            |

Layout facts an edit must not break: the strip is 58px, the panel 260px
(`styles.css:188–200`), the content is a flowing document for Kanban/Chat but a
height-bounded flex column while Notes is active (`styles.css:466–481`), the
Notes column carries **no gutter or max-width** — the surface reaches the rail's
edge at every width (`e2e/design-invariants.spec.ts` pins it), no text is set
below **11px** (labels and meta sit at 11–12px; the same spec keeps the rail from
scrolling sideways as those labels grow), and
the app has **no page heading or footer** — the surface owns the viewport.

---

## 2. Notes surface (`.surface-panel[aria-label="Notes workspace"]`)

Notes is the only surface that is always mounted (hidden + inert when another
surface is active). Its rail is not rendered next to the editor: on desktop it
portals into the shell panel, and its tabs row portals into the panel header.

```
PANEL (260px)                              MAIN
┌───────────────────────────────────────┬──────────────────────────────────┐
│ Notes  Archive  Sessions   ⌕   +   ‹  │ Kanban  Weekly review.md  Chat + │
├───────────────────────────────────────┼──────────────────────────────────┤
│ (count row, only while filtering)     │      Weekly review          ⋯    │
│ ▾ Daily                               │      [frontmatter property chips]│
│     Monday.md                         │      ──────────────────────      │
│ ▾ Projects                            │      # Weekly review             │
│   ▾ Agent OS                          │                                  │
│       Agent OS.md                     │      Some text.                  │
│ Weekly review.md                      │                                  │
│ ───────────────────────────────────   │                                  │
│ + New note                            │                                  │
│ Markdown, text and attachments…       │                                  │
└───────────────────────────────────────┴──────────────────────────────────┘
```

**Measured geometry (1440×900).** Strip 0–58, panel 58–318, content 318–1440.
The note's chrome column — identity row, title and `⋯` — is **700px wide,
centred in the pane** (x 529–1229), so `⋯` sits at x≈1171, not at the window
edge; the Markdown body spans the pane (x 378–1380). `Add icon` / `Add cover`
live in the identity row but only paint on hover, so a resting screenshot shows
neither.

### 2.1 Rail (lives in the panel)

| What you see                                           | Position                                                                            | Component (file:line)              | Selector                                                                                |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------- |
| View switch `Notes / Archive / Sessions`               | Panel header, left                                                                  | `XWorkspace.tsx:3938–3966`         | `.rail-tabs` (portalled into `.panel-tabs`), selected button `.selected`                |
| Search glyph (magnifier)                               | Panel header, right group                                                           | `XWorkspace.tsx:3975–3984`         | `.rail-icon`, aria-label `Search notes`                                                 |
| Create glyph (`+`)                                     | Panel header, right group                                                           | `XWorkspace.tsx:3985–4000`         | `.rail-icon`, aria-label `Create`, `aria-haspopup="menu"`                               |
| Create menu (`New note` / `New folder`)                | Anchored under the `+`; Escape does not close it in this build — the `+` toggles it | `XWorkspace.tsx:4035–4060`         | `.rail-menu[role="menu"]`                                                               |
| Search field                                           | Below the header, only while search is open                                         | `XWorkspace.tsx:4061–4076`         | `.rail-search` (`#note-filter`)                                                         |
| File/folder count ("N files · M folders")              | Above the tree, only while filtering or in a foreign workspace                      | `XWorkspace.tsx:4005–4011`, `4082` | `.rail-count`, `.rail-count-row`                                                        |
| Tree                                                   | Body of the panel                                                                   | `XWorkspace.tsx:4125`              | `.tree`, `role="region"`, aria-label `Workspace file tree` (the region is Task 12: axe forbids a bare label on an unroled div) |
| Folder row                                             | Indented by depth × 14px                                                            | `XWorkspace.tsx:529–561`           | `.tree-branch`, `.tree-folder-row`, `.tree-folder`; per-folder `+` = `.tree-folder-add` |
| File row                                               | Indented, icon + name                                                               | `XWorkspace.tsx:637–664`           | `.file-row.tree-file`, selected `.selected`, `aria-label` = path                        |
| File-kind badge (`text`, `binary`, …)                  | Right end of a file row                                                             | `XWorkspace.tsx:658–660`           | `.file-kind-badge`                                                                      |
| `+ New note` row                                       | Bottom of the list, above the footer                                                | `XWorkspace.tsx:4323–4336`         | `.rail-create-row`, `.rail-create`                                                      |
| Footer ("Markdown, text and attachments · local disk") | Bottom of the panel                                                                 | `XWorkspace.tsx:4338–4344`         | `.pane-foot`                                                                            |
| Archive list / empty copy                              | Same body, when `Archive` is selected                                               | `XWorkspace.tsx:4285–4320`         | `.trash-item`, `.empty-copy`                                                            |
| Search results                                         | Same body, when the query is non-empty                                              | `XWorkspace.tsx:4206–4262`         | `.search-hits`, `.search-hit`, `.search-heading`                                        |
| Sessions list                                          | Same body, when `Sessions` is selected                                              | `SessionsList.tsx:86–93`           | `.sessions-list`, `.sessions-row`                                                       |
| Foreign-workspace marker                               | Count row prefix + disabled create controls                                         | `XWorkspace.tsx:4018–4033`         | `.rail-count` prefix "Selected workspace"                                               |

### 2.2 Page strip (top of the content column, over every surface)

| What you see                                 | Position                             | Component                   | Selector                                              |
| -------------------------------------------- | ------------------------------------ | --------------------------- | ----------------------------------------------------- |
| Tab (title, 13px; active = accent underline) | Top row of content                   | `tabs/PageTabs.tsx:66–87`   | `.page-tab`, active `.page-tab--active`; `role="tab"` |
| Close `×`                                    | Inside a tab, only on hover/focus    | `tabs/PageTabs.tsx:88–102`  | `.page-tab-close`, aria-label `Close <title>`         |
| `+` new tab                                  | After the last tab, never inside one | `tabs/PageTabs.tsx:136–144` | `.page-tab-new`, aria-label `New tab`                 |

Task 12: the tablist now owns only tabs — a `display: contents` wrapper
(`role="tablist"` aria-label `Open pages`) sits inside `.page-tabs` so the
trailing `+` is a sibling, never a child of the list (axe
`aria-required-children`). Selectors and layout are unchanged.

The strip is built in `XWorkspace.tsx:3929–3937` and portals into the shell's
slot (`App.tsx:999`); on the phone it renders inline at the top of the editor.

### 2.3 Editor pane (the page)

| What you see                                                                           | Position                                                   | Component (file:line)                                                   | Selector                                                                                                                                                     |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Add icon / Add cover zone                                                              | Top of the chrome column, above the title; paints on hover | `notes/PageIdentity.tsx:157–280`, mounted `XWorkspace.tsx:3535–3551`    | `.page-identity`, `.page-identity-cover`, `.page-identity-icon`, `.page-identity-add`                                                                        |
| Note title (file name without `.md`)                                                   | Left of the `⋯`                                            | `XWorkspace.tsx:3552–3567`                                              | `.editor-heading`, `.editor-title h2`                                                                                                                        |
| `⋯` note actions                                                                       | Right end of the title row                                 | trigger `XWorkspace.tsx:3366–3376`; menu `3604–3632`                    | `.note-actions-trigger` (aria-label `Note actions`), menu `.note-menu-pop`                                                                                   |
| Note actions menu items                                                                | Anchored right under `⋯`                                   | `XWorkspace.tsx:3300–3365`                                              | items: `Edit`/`Preview` (label follows state), `History`, `Rename / move`, `Add property` (only when the note has no properties), `Move to trash`            |
| Phone version of the same menu                                                         | Bottom sheet                                               | `XWorkspace.tsx:3574–3603`                                              | `.note-actions-sheet`, `.note-actions-menu`                                                                                                                  |
| Properties panel (collapsible `Properties` header, one row per key)                    | Between the title row and the editor body                  | `notes/PropertiesInspector.tsx:76+`, mounted `XWorkspace.tsx:3641–3655` | `.props-panel`, `.props-toggle`, `.props-row`, `.props-key`, `.props-value`, `.props-add`; the raw frontmatter also stays visible in the editor source below |
| Body                                                                                   | Fills the rest of the page                                 | `XWorkspace.tsx:3887–3918`                                              | `.page-body` (+ `data-tab-id`)                                                                                                                               |
| Markdown editor                                                                        | The body for a note                                        | `notes/NoteEditor.tsx` (CodeMirror), mounted `XWorkspace.tsx:1193–1206` | `.markdown-editor`                                                                                                                                           |
| General-file heading (path + size + media type)                                        | Title row for a non-note file                              | `XWorkspace.tsx:3659–3679`                                              | `.editor-heading`, `.editor-title h2`, `.micro`                                                                                                              |
| General-file toolbar (Download)                                                        | Directly under that heading                                | `XWorkspace.tsx:3680–3690`                                              | `.editor-toolbar`, `.download-link`                                                                                                                          |
| Text file editor                                                                       | Body for a `.txt`-like file                                | `XWorkspace.tsx:1212–1223`                                              | `.markdown-editor.text-file-editor`                                                                                                                          |
| Image / binary preview                                                                 | Body for an attachment                                     | `XWorkspace.tsx:3726–3760`                                              | `.general-file`, `.binary-image`                                                                                                                             |
| Read-limit card ("Note too large to open")                                             | Body, when the note exceeds the read limit                 | `XWorkspace.tsx:3460–3486`                                              | `.general-file--limited`                                                                                                                                     |
| Blank page ("Untitled" + chooser)                                                      | Body, when no tab is open                                  | `XWorkspace.tsx:3786–3801`                                              | `.note-blank`, `.note-blank-title`, `.note-blank-hint`                                                                                                       |
| Page chooser ("Choose a page" dropdown: `New page`, `Open page`, `Terminal — not yet`) | On the blank page                                          | `tabs/NewPageChooser.tsx:37–57`                                         | `.page-chooser`, `.page-chooser-trigger`, `.page-chooser-deferred`                                                                                           |
| History panel (snapshots, diffs, restore)                                              | Replaces the body while `History` is on                    | `XWorkspace.tsx:3810–3820` → `FileHistory.tsx:589`                      | `.note-history`, `.fhp`, `.fhp-diff`                                                                                                                         |
| Rich preview                                                                           | Replaces the body in Preview mode                          | `XWorkspace.tsx:1177–1192` → `NotePreview.tsx:1630`                     | `.note-preview.note-preview--rich`                                                                                                                           |
| Link-settings notice + retry                                                           | Above the body when link settings fail                     | `XWorkspace.tsx:3841–3860`                                              | `.link-format-note`, `.link-settings-retry`                                                                                                                  |
| Slash menu (`/` in the editor)                                                         | Floating at the caret                                      | `notes/SlashMenu.tsx:34`                                                | `.slash-menu`, `.slash-menu__group`                                                                                                                          |
| Hover preview of a wikilink                                                            | Floating card near the link                                | `notes/HoverPreview.tsx:228`                                            | `.hover-preview__card`, `.hover-preview__path`                                                                                                               |
| Wikilink autocomplete                                                                  | CodeMirror tooltip at the caret                            | `notes/wikilinkComplete.ts`                                             | CodeMirror `.cm-tooltip-autocomplete` (no app class)                                                                                                         |
| "Move note to trash?" dialog                                                           | Centered modal                                             | `XWorkspace.tsx:4376–4389` → `ui/confirm-dialog.tsx:70`                 | `.confirm-dialog`                                                                                                                                            |

There is **one page at a time**. The pane split tree still exists in
`notes/paneState.ts` but is not rendered (`XWorkspace.tsx:3879–3886`): do not
describe or style a second pane.

### 2.4 Phone-only chrome in Notes (≤760px)

| What you see                                             | Position                                     | Component                                   | Selector                         |
| -------------------------------------------------------- | -------------------------------------------- | ------------------------------------------- | -------------------------------- |
| `← Files` back button                                    | Left of the title row                        | `XWorkspace.tsx:3554–3560` (and 3464, 3661) | `.mobile-back`                   |
| Floating dock: back, search, new note, word count, panel | Pinned near the bottom of the editor         | `XWorkspace.tsx:3494–3534`                  | `.note-dock`, `.note-dock-count` |
| Panel as a bottom sheet                                  | Slides over the content above the bottom bar | `styles.css:1232–1246`                      | `.shell-panel` (fixed, 70dvh)    |

---

## 3. Kanban surface (`.surface-panel[aria-label="Kanban workspace"]`)

```
page strip:  Kanban ×   Weekly review.md   Chat   +
──────────────────────────────────────────────────────────────────────────────
[Board][Calendar][List]  [Local fixture board]  Not synced   [Refresh board]  [New task]
┌ task form — only while creating or editing (board view) ───────────────────┐
│ CAPTURE AN INTENTION / TASK DETAILS                                         │
│ New task / Prepare & move                                                   │
│ Task title [____________]     Brief  Required before Ready [____________]   │
│ Status [Inbox ▾]  Outcome [____________]        [Create task]  [Cancel]      │
└─────────────────────────────────────────────────────────────────────────────┘
Board view:  ● Inbox 0     ● Ready 0     ● In progress 0     ● Done 0
             Capture what  A clear brief One thing at a      Outcomes, not
             comes next.   opens the way. time.               just checkmarks.
List view:   [chip] Title ………………………………  Due YYYY-MM-DD [HH:MM]   (dated first)
Calendar view: month / week / day / agenda layouts (data-testid `calendar-view`).
Toolbar: ‹ Today › + period title + [Month][Week][Day][Agenda] + [Saved views] + [Event types] + [Import];
a day cell opens the Day view, the cell "+" drafts an event at 09:00, chips select events — a deadline
row (the system Deadlines calendar) opens its due editor instead — and create/select open the event
editor below the view.
The active view rides the URL as `?view=board|calendar|list`.
Saved views: the [Saved views] toggle opens the builder panel — the saved list
(apply/delete), name, layout seg, calendar checkboxes, event-type checkboxes,
search, working-hours numbers, linked-only and density segs, "Save as view" and, on an
applied view, "Save changes" + "Version history" (immutable snapshot list with
per-field restore diffs). Applying a view re-filters the renderer; with no
events matching a view's filters a "No events match" line is added above the
(still-rendered) grid.
Event types: the [Event types] toggle opens the manager panel — the seeded
built-ins and custom rows (glyph, duration, built-in mark, two-step delete),
plus a create form (name, glyph, colour, duration). The event editor opens from
create/select below the view: template chips for a fresh event, type selector
(default `meeting`), calendar, start/end with the type's default duration,
all-day toggle, location and notes. Imported events open the same editor
read-only with an explanation (their feed owns the fields), and a new event
can only land in a writable local calendar. The toolbar [Import] button and
the empty-state CTA open the import panel: an .ics file or a feed URL becomes
(or refreshes) a read-only snapshot calendar, listed with an `RO` badge.
```

The Notes rail stays visible beside it — the panel is shell chrome, not part of
the surface. Measured: the board spans the full content width (1058px at
1440×900) in four equal 248px columns, and the toolbar is 36px tall.

| What you see                                    | Position                               | Component (`TaskBoard.tsx` unless noted)  | Selector                                          |
| ----------------------------------------------- | -------------------------------------- | ----------------------------------------- | ------------------------------------------------- |
| View switch `Board / Calendar / List`            | Toolbar, left                          | `kanban/ViewSwitch.tsx:17–33`, mounted `431` | `.kanban-view-switch` (`role="group"`), selected button `.selected` + `aria-pressed` |
| Board-only toolbar controls                      | Toolbar, right of the switch           | `432–449`                                 | `[data-slot="badge"]`, `.muted`, outline + default buttons |
| Error banner                                     | Under the toolbar                      | `451–455`                                 | `.notice.error`                                   |
| Task form card (create **and** edit, board view) | Between toolbar and board              | `456–548`                                 | `.task-form`                                      |
| Eyebrow `CAPTURE AN INTENTION` / `TASK DETAILS` | Top of the form                        | `475–477`                                 | `.eyebrow`                                        |
| Form heading `New task` / `Prepare & move`      | Under the eyebrow                      | `479`                                     | `.task-form h2`                                   |
| Task title input                                | Form, left column                      | `481–488`                                 | `label` + `[data-slot="input"]`                   |
| Brief textarea ("Required before Ready")        | Form, right column                     | `489–496`                                 | `[data-slot="textarea"]`                          |
| Status select (edit only)                       | Form, left                             | `497–521`                                 | `.task-field`, `.task-select-trigger`             |
| Outcome textarea ("Required before Done")       | Form, right (edit only)                | `522–527`                                 | `[data-slot="textarea"]`                          |
| Status-path hint                                | Under the fields                       | `528–531`                                 | `.muted`                                          |
| Create/Save + Cancel                            | Bottom of the form                     | `533–547`                                 | `.button-row`                                     |
| Calendar view (Task 3)                          | Below the toolbar                      | mounted `612–665` → `calendar/CalendarView.tsx` | `[data-testid="calendar-view"]`, `.calendar-view` |
| Calendar branch loading line                    | While the anchor's events fetch (every range change; calendars + events + the event-type vocabulary ride one bundle); the branch is replaced wholesale, so saved-view state lives in the surface, not the leaf | `TaskBoard.tsx` (calendar branch) | `[data-testid="calendar-loading"]` |
| Toolbar (calendar) ‹ Today › + title + layout seg + Saved views + Event types + **New calendar** + Import | Top of the view                        | `calendar/CalendarView.tsx`               | `.calendar-toolbar`, `.calendar-nav`, `.calendar-seg`, `.calendar-views-toggle`, `[data-testid="calendar-views-toggle"]` (`aria-pressed` when open), `[data-testid="calendar-types-toggle"]` (`aria-pressed` when open), **`[data-testid="calendar-new-calendar-toolbar"]`** (the writable-calendar affordance of Task 12 fix round 2: rendered whenever no writable local calendar exists — independent of the event count, so importing first never strands event creation — and hidden once one exists; the empty state keeps `[data-testid="calendar-new-calendar"]`). Persistent import action `[data-testid="calendar-import-toggle"]` (disabled with a `title` reason until the surface wires the panel; opens the import panel beside the view), `.selected` + `aria-pressed` |
| Saved-views panel: builder / version history    | Under the seam notice, above the grids | `calendar/CalendarView.tsx` → `calendar/ViewBuilder.tsx`, `calendar/VersionHistory.tsx` | `[data-testid="view-panel"]`, `.calendar-viewpanel`, builder `[data-testid="view-builder"]`, applied marker `[data-testid="view-builder-current"]` (`unsaved edits` when edited), type checkboxes `[data-testid="view-type-<id>"]` (selected ids the vocabulary no longer knows render as removable checked rows marked "(removed type)" in every load state; a vocabulary-failure note `[data-testid="view-types-error"]` renders additively beside the still-valid controls), history `[data-testid="version-history"]`, recovery notices (`Reload view (discards edits)` / `Reload saved views`, retry-aware) |
| Event types panel: manager                      | Under the toolbar, beside the builder  | `calendar/CalendarView.tsx` → `calendar/EventTypeManager.tsx` | `[data-testid="type-panel"]`, `[data-testid="event-type-manager"]`, rows `[data-testid="event-type-row-<id>"]`, error + Retry `[data-testid="event-types-error"]` / `[data-testid="event-types-retry"]` (a failed vocabulary read keeps the last-good rows; a surface-level retry rides `[data-testid="calendar-types-hint"]` while the panel is closed), delete carries the row's revision token, create clears only after success, create `[data-testid="event-type-new-name"]`, `event-type-new-glyph`, `event-type-new-color`, `event-type-new-duration`, `[data-testid="event-type-create"]`; built-in rows carry a disabled Delete with the builtin reason |
| Event editor (create + edit + recurrence + series) | Below the calendar view (stays mounted across loading and Board switches); opens from create/select | `TaskBoard.tsx` → `calendar/EventEditor.tsx` | `[data-testid="event-editor"]` (`aria-label` names new/edit), template chips `[data-testid="event-template-<id>"]` (new events only), title `[data-testid="event-editor-title"]`, calendar `[data-testid="event-editor-calendar"]` (new only), type `[data-testid="event-editor-type"]`, all-day `[data-testid="event-editor-all-day"]`, start/end `[data-testid="event-editor-start"]` / `event-editor-end` (both, plus the all-day toggle, lock on an "all"-scope projection with a `title` reason), location `event-editor-location`, notes `event-editor-notes`, api error `[data-testid="event-editor-error"]`, invalid-draft error `[data-testid="event-editor-invalid"]`, rrule error `[data-testid="event-editor-rrule-error"]` (the shared validator's failing token), imported/read-only notice `[data-testid="event-editor-readonly-lock"]` (feed-owned rows: no save affordance), swap-discard confirm dialog, save `[data-testid="event-editor-save"]` |
| Recurrence builder (Task 8)                      | In the editor (a NEW event, or a series member's "all"-occurrences scope, seeded from the master's stored rule against the fetched master's anchor — a rule the controls cannot express losslessly falls back to the raw field). An UNTOUCHED "all" save sends no rule at all, so the stored rule survives byte-for-byte; while the master fetch is in flight the area shows the loading note and blocks the save, and a failed fetch degrades it to the raw-original rule (no visual reconstruction) | `calendar/EventEditor.tsx` | group `[data-testid="event-editor-recurrence"]`, pattern select `event-editor-rec-freq` (Does not repeat / Daily / Weekly / Monthly / Yearly / Advanced raw), interval `event-editor-rec-interval` (whole numbers 1–999), weekday chips `event-editor-rec-wd-<MO..SU>` (`aria-pressed`; the anchor's weekday seeds), monthly seg `event-editor-rec-monthly-day` / `event-editor-rec-monthly-weekday` + Nth select `event-editor-rec-monthly-nth` (1–4, Last), end seg `event-editor-rec-end-never` / `event-editor-rec-end-count` / `event-editor-rec-end-until`, count `event-editor-rec-count` (whole numbers ≥ 1), until date `event-editor-rec-until` (required once selected), raw field `event-editor-rec-raw` under Advanced (a `RRULE:` prefix accepted), built rule preview `event-editor-rec-rule` (`—` while a selected constraint is unusable); in-flight note `event-editor-rec-loading`, unresolved note `event-editor-rec-unresolved`; the rule is validated in the event's own context (grammar-only while the master is unresolved) and save stays disabled while it fails |
| Series edits (Task 8)                            | Replaces the plain save for a recurring series member (a master with its rule or scheduled additions); rows already carrying a RECURRENCE-ID but no rule of their own edit like plain rows | `TaskBoard.tsx` → `calendar/EventEditor.tsx` (dispatch via `onSeriesSave`) | dialog `[data-testid="event-editor-series"]`, scope seg `event-editor-series-scope` with `series-scope-this` / `series-scope-future` / `series-scope-all` (`aria-pressed`), hint `event-editor-series-hint`, save `event-editor-series-save` (disabled with a `title` reason when the scope cannot save: "this" without an occurrence, "future" without a rule, empty title, invalid times or rule, or the series master still loading); "this" files the exception route, "future" the split route, "all" the master PATCH (with the edited rule only when the recurrence controls were touched); the unwired seam keeps the read-only notice `[data-testid="event-editor-series-lock"]` with every input disabled and no save affordance |
| Import panel (Task 6)                           | Below the calendar view; opens from the "Import a calendar" CTA (empty state, or any feed-less calendar) | `TaskBoard.tsx` → `calendar/ImportCalendar.tsx` | `[data-testid="import-calendar"]` (`aria-label="Import a calendar"`), name `[data-testid="import-name"]`, file picker `[data-testid="import-file"]` (`.ics`), URL `[data-testid="import-url"]` (disabled while a file is picked), provider help `[data-testid="import-help"]` (Google/Outlook/iCloud), outcome `[data-testid="import-result"]` (imported/updated/skipped), error `[data-testid="import-error"]`, RO list `[data-testid="imported-calendars"]` with rows `imported-calendar-<id>` (read-only rows carry the `RO` badge; empty list `[data-testid="imported-none"]`), submit `[data-testid="import-submit"]` (disabled until a file or URL is present), cancel `[data-testid="import-cancel"]`; a finished import bumps the bundle refetch and the panel stays open |
| Deadline row editor (Task 10)                   | Docked panel inside the calendar view; opens from selecting a chip of the system Deadlines calendar (its rows are the tasks' generated ones; an unresolvable row falls back to the event editor) | `calendar/CalendarView.tsx` → `calendar/DeadlineBadge.tsx` | panel `[data-testid="deadline-badge"]` (`aria-label="Deadline"`), fixed note `[data-testid="deadline-fixed-note"]`, task label `[data-testid="deadline-task-title"]` (fixed text, no title input), all-day toggle `[data-testid="deadline-all-day"]`, due input `[data-testid="deadline-due"]` (`date` / `datetime-local`; its accessible name follows the shape — `Due date` all-day, `Due time` timed, Task 12; a timed due seeds the stored token's own wall clock in the task's offset — one coordinate system, never the browser's rendering), offset line `[data-testid="deadline-offset-note"]` (timed only: the offset the save composes into — the task's stored token, or the browser's offset shown when an all-day due converts to timed), api error `[data-testid="deadline-error"]`, invalid draft `[data-testid="deadline-invalid"]` (save stays disabled), save `[data-testid="deadline-save"]` (writes the task due route only, then the range bundle refreshes without moving the anchor; an untouched save re-dispatches the task's original absolute token), remove `[data-testid="deadline-delete"]` → confirm question `[data-testid="deadline-delete-question"]` with `deadline-delete-confirm` / `deadline-delete-cancel` (confirming clears the task's dueAt; the row is never deleted as an event), cancel `[data-testid="deadline-cancel"]` |
| Month grid (42 cells, chips, `+N more`)         | Below the toolbar (month)              | `calendar/MonthView.tsx`                  | `.calendar-month`, `.calendar-day`, `.calendar-dnum` (name `<number> — open day view, <YYYY-MM-DD>` — the visible number leads the name, Task 12), `.calendar-plus`, `.calendar-chip`, `.calendar-more` |
| Week / Day grid (all-day row, lanes, now line)  | Below the toolbar (week/day)           | `calendar/WeekView.tsx`, `calendar/DayView.tsx` | `.calendar-week-head`, `.calendar-allday`, `.calendar-week-scroll`, `.calendar-hours`, `.calendar-slot`, `.calendar-ev`, `.calendar-nowline` |
| Agenda list (grouped by day)                    | Below the toolbar (agenda)             | `calendar/AgendaView.tsx`                 | `.calendar-agenda`, `.calendar-arow`, `.calendar-type`, glyph `.calendar-type-glyph` (type-row label; the id stays raw when no row resolves) |
| Calendar empty state (import/create/new-calendar CTAs) | Below the toolbar when no events exist | `calendar/CalendarView.tsx:621`           | `.calendar-empty`, actions `.calendar-empty-actions` (the **New calendar** affordance `[data-testid="calendar-new-calendar"]` renders only while no writable local calendar exists — Task 12 fix round 1) |
| Filtered-empty line                             | Under the seam notice when events exist but the applied view's filters hide all of them | `calendar/CalendarView.tsx:513–520` | `[data-testid="calendar-filter-empty"]` |
| Calendar error notice + Retry                   | Below the toolbar on a failed range; loading only while a request is pending, no stale surface renders beside a failed fetch | `TaskBoard.tsx` (calendar branch)         | `[data-testid="calendar-error"]` (`.notice.error`), `Retry calendar` button |
| Unwired-seam notice + disabled controls         | Under the toolbar only while the surface renders without its handlers (a bare renderer); with every seam wired no notice renders and the toolbar's Import button is the always-reachable entry | `calendar/CalendarView.tsx`              | `[data-testid="calendar-seam-hint"]`, disabled import CTA/slots/chips with a `title` reason |
| New-event calendar destinations (read-only guard) | In the editor's calendar select (new events only) | `calendar/EventEditor.tsx` | writable local calendars only — imported/read-only rows are never offered or defaulted; with none writable `[data-testid="event-editor-no-writable-calendar"]` explains and save stays disabled |
| List loading line                               | Below the toolbar while tasks fetch    | `569–574`                                 | `.muted`                                          |
| Board                                           | Below the form, four columns           | `575–641`                                 | `.kanban`                                         |
| Column                                          | Equal-width column                     | `581–641`                                 | `.kanban-column`                                  |
| Column header: dot, name, count                 | Top of each column                     | `583–589`                                 | `.status-dot.inbox/.ready/.doing/.done`, `.count` |
| Task card                                       | Inside a column                        | `594–631`                                 | `.kanban-row`, selected `[data-selected]`         |
| Card title                                      | Top of the card (click opens the form) | `600–612`                                 | `.kanban-row-title`                               |
| Card brief                                      | Under the title                        | `613–617`                                 | `.kanban-row-brief`                               |
| Card outcome (`✓ …`, Done only)                 | Under the brief                        | `618–620`                                 | `.kanban-row-outcome`                             |
| "Edit / move"                                   | Card bottom, revealed on hover/focus   | `621–631`                                 | `.kanban-row-actions`                             |
| "Set due…" (Task 12 fix round 1)                | Card bottom, beside Edit / move; only on a card with NO due date (dated tasks edit their due in the calendar's deadline editor)   | `TaskBoard.tsx` card actions `[data-testid="task-set-due"]` | opens the first-due editor `[data-testid="task-due"]` (docked `.task-form`): task label `task-due-task`, all-day `task-due-all-day` (checked) + native `date` / `datetime-local` input `task-due-input` (name `Due date`/`Due time`), save `task-due-save` (disabled until a value), cancel `task-due-cancel`; while the write is in flight THE WHOLE PANEL is busy-locked — input, all-day and Cancel disable with the submit (Task 12 fix round 2, review N1: nothing edited mid-request can be silently discarded, and `saveFirstDue` refuses re-entry) — then it closes with the saved due, bumps the calendar bundle, and the generated row opens the DeadlineBadge |
| Empty-column copy                               | Middle of an empty column              | `627–637`                                 | `.column-empty`                                   |
| List rows: status chip, title, due text         | Below the toolbar (list view)          | `kanban/TaskList.tsx:73–89`               | `.task-list-rows` (`aria-label="Tasks by due date"`), `.task-list-row`, `.task-list-chip`, `.task-list-title`, `.task-list-due` |
| List empty state                                | In place of the rows when no tasks exist | `kanban/TaskList.tsx:64–71`             | `.task-list-empty`                                |
| "Discard unsaved task changes?"                 | Centered modal                         | `644–657`                                 | `.confirm-dialog`                                 |

Kanban has no side detail pane: **the form is the detail**. Board, Calendar and
List are views of one surface; the active view rides the URL as `view` and is
read/written only for `surface=Kanban` (`src/navigation.ts`). The workspace
selection syncs that follow a surface switch write through the same shared
location seam: one that crosses surfaces pushes instead of replacing, so Back
returns to the departed surface's URL with its `view` token intact. At ≤760px
the board keeps four columns of at least 240px and scrolls horizontally with
scroll-snap (`task-workflows.css:355–360`); the columns do not stack.

Day and Week use elapsed height for appointments that cross a repeated hour and end at an earlier wall time. The `.calendar-ev` label keeps both local times.

When a draft has unsaved changes, **Keep editing** preserves its series master. **Discard draft** opens the selected event and loads its master when needed (`TaskBoard.tsx`, `openCalendarEditor`).

The event editor uses `ui/select.tsx` for calendar, type, repeat pattern and weekday position with `[data-slot="select-trigger"]`.

Calendar filters and the all-day controls in the event, deadline and first due date forms use `ui/checkbox.tsx` inside `.view-builder-check`. The control exposes `[role="checkbox"][aria-checked]`.

**Calendar a11y (Task 12, verified by the calendar a11y suite under tests/
and the axe gates in the calendar e2e spec).** Every control carries a name: the
Kanban switch is a `Kanban view` group of three `aria-pressed` buttons; the
calendar toolbar names ‹ › as `Previous period` / `Next period`, the layout seg
is a `Calendar layout` group with pressed tokens, and Saved views / Event
types / Import are labelled toggles; month cells name their day-number and `+`
buttons (`<number> — open day view, <date>` / `New event on <date>`), and no
button in the rendered surface has an empty name. The event editor labels every
field (Event title / calendar / type / All day / start / end / location /
notes) and its `aria-label` reads `New event` or `Edit event`; the deadline
editor is a `Deadline` region whose identity is fixed text, and the import
panel labels name, file and URL. Keyboard: Tab reaches the switch and every
chip; Space and Enter activate buttons; the deadline input's shape drives
`date` vs `datetime-local`; Escape closes confirm dialogs (the swap-discard on
a dirty draft keeps the draft). The axe run over the calendar state (whole page, desktop and 390px —
the mobile gates cover the Month, Day and List states this pass renders) is
clean of
serious/critical violations after the Task 12 fixes (tablist `+` sibling, dim
day-number contrast, day-number label-in-name). By design after fix round 1:
a deadline editor can only ever MOVE an existing due (save is disabled
without one); the FIRST due arrives through the board card's "Set due…"
editor and a writable calendar through the empty state's "New calendar"
affordance — both UI hand paths the browser acceptance drives. A List-side
due affordance is the one piece still deferred.

---

## 4. Chat surface (`.surface-panel[aria-label="Chat workspace"]`)

```
page strip:  Kanban   Weekly review.md   Chat ×   +
──────────────────────────────────────────────────────────────────────────
New chat
                Ask your agent anything — your first message
                starts a new session.

                    ┌────────────────────────────────────────┐
                    │ (No agent)             Model: no model │
                    │ [ Ask your agent…            ]   Send  │
                    └────────────────────────────────────────┘
```

The composer is a floating rounded card at the bottom center of the thread
column. Thread and composer are a **720px column centred in the pane** (x
519–1239 at 1440×900), so "bottom of Chat" means that column, not the window
edge. There is **no session list inside Chat** — past sessions live in the
Notes rail's `Sessions` view (§2.1).

| What you see                                                 | Position                               | Component (`Chat.tsx`) | Selector                                                     |
| ------------------------------------------------------------ | -------------------------------------- | ---------------------- | ------------------------------------------------------------ |
| Thread title (`New chat` / session title)                    | Top of the surface                     | `606–610`              | `.chat-main-head`, `.chat-thread-title`                      |
| Surface-level alert                                          | Under the title                        | `611–615`              | `.chat-alert`                                                |
| Scroll region                                                | Everything between title and composer  | `616`                  | `.chat-scroll`                                               |
| Conversation log                                             | Inside the scroll region               | `617`                  | `.chat-thread[role="log"]`                                   |
| User message                                                 | Right-aligned bubble                   | `645–647`              | `.chat-msg.chat-msg-user`, `.chat-bubble`                    |
| Assistant answer card                                        | Left block with model label + Markdown | `662–698`              | `.chat-card`, `.chat-card-head`, `.chat-card-model`          |
| Code block (language tag + Copy)                             | Inside an answer                       | `157–168`              | `.chat-code`, `.chat-code-head`, `.chat-code-copy`           |
| Table                                                        | Inside an answer                       | `190–199`              | `.chat-table-wrap`                                           |
| Source chips (opened notes)                                  | Bottom of an answer                    | `680–695`              | `.chat-sources`, `.chat-chip`                                |
| "Working…" card                                              | After the user bubble, while pending   | `705–708`              | `.chat-card.chat-card-pending`                               |
| Error card + Retry / Start new session                       | After the user bubble on failure       | `715–738`              | `.chat-card-error`, `.chat-error-text`                       |
| Outcome-unknown card (`Outcome unknown — start new session`) | After an incomplete turn               | `86`, `648–657`        | `.chat-card`, `.chat-error-text`                             |
| Empty state                                                  | Center of the thread area              | `741–749`              | `.chat-empty`                                                |
| Composer                                                     | Floating card, bottom center           | `753–864`              | `.chat-composer`, `.chat-composer-card` (`chat.css:409–499`) |
| Agent chip (`No agent` / agent name)                         | Composer top-left                      | `762–774`              | `.chat-chip.chat-agent-chip`, aria-label `Agent: …`          |
| Agent picker popover                                         | Opens **upwards** from the chip        | `776–820`              | `.chat-menu.chat-agent-menu`, `.chat-agent-option`           |
| Model chip (`Model: …`)                                      | Composer top-right                     | `822`                  | `.chat-model-chip`                                           |
| Message textarea                                             | Composer bottom row, left              | `824–850`              | `[aria-label="Message"]`                                     |
| Send button                                                  | Composer bottom row, right             | `851–861`              | `.chat-send`                                                 |

Popovers are portalled outside the surface, so `.chat-surface`-scoped CSS never
reaches them — style `.chat-menu` and its children directly (see
`chat.css`).

---

## 5. Overlays, menus and dialogs

| What you see                                                                                                                                                                                                                                                                  | How it opens                                                                | Component                                                       | Selector                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Utilities card — APPEARANCE (`Light appearance`), SESSION, UTILITIES (`Agents`, `Permissions`, `Recovery`, `Providers`, `Routes`, `Import Hermes config`, `Repositories`), CAPABILITIES; no History row (history is in the note ⋯ menu); Sign out only when a password is set | Hamburger at the bottom of the icon strip opens a centered card, 260px wide | `ui/workspace-menu.tsx:59–260`                                  | `.workspace-menu` (`DialogContent`), `.menu-section`                                                                                                           |
| Utility dialog (`DialogTitle` + description, scrollable body, Close footer)                                                                                                                                                                                                   | Any utility row in that menu                                                | `ui/utility-dialog.tsx:44–70`                                   | `.utility-dialog` (max-height 738px, `overflow-y: auto`), `.utility-panel`; long panels such as Permissions put the Close footer below the fold until scrolled |
| Permissions panel                                                                                                                                                                                                                                                             | Utilities → Permissions                                                     | `Permissions.tsx:657`                                           | `.permissions-panel`                                                                                                                                           |
| Note history (`File history`: snapshots containing the open note, Refresh, Save named snapshot)                                                                                                                                                                               | Note `⋯` menu → `History`                                                   | `FileHistory.tsx:589`, mounted `XWorkspace.tsx:3810–3820`       | `.note-history`, `.fhp`                                                                                                                                        |
| Agents dialog (sources and the shared session feed)                                                                                                                                                                                                                           | Utilities → `Agents`                                                        | `ui/workspace-menu.tsx:219–250`                                 | dialog titled `Agents` (`DialogTitle`), no app-specific class                                                                                                  |
| Repository panel (clone/register workspace)                                                                                                                                                                                                                                   | Utilities → Repositories                                                    | `RepositoryDialog.tsx:656`                                      | `.repository-panel`                                                                                                                                            |
| Recovery settings                                                                                                                                                                                                                                                             | Utilities → Recovery                                                        | `RecoverySettings.tsx:305`                                      | `.recovery-settings`                                                                                                                                           |
| Providers panel                                                                                                                                                                                                                                                               | Utilities → Providers                                                       | `Providers.tsx:204`                                             | `.providers-panel`                                                                                                                                             |
| Routes panel                                                                                                                                                                                                                                                                  | Utilities → Routes                                                          | `RoutesScreen.tsx:158`                                          | `.routes-panel`                                                                                                                                                |
| Import panel (Hermes config)                                                                                                                                                                                                                                                  | Utilities → Import                                                          | `Import.tsx:84`                                                 | `.import-panel`                                                                                                                                                |
| Restore preview (paths + changes)                                                                                                                                                                                                                                             | A restore action inside history                                             | `RestorePreview.tsx:126`                                        | `.fhp-changes`, `.fhp-change`                                                                                                                                  |
| Command palette                                                                                                                                                                                                                                                               | `Ctrl/Cmd+K` (commands) or `Ctrl/Cmd+O` (notes)                             | `CommandPalette.tsx:300–370`; shortcut wiring `App.tsx:523–531` | `[role="dialog"][aria-label="Command palette"]`, centered at `top: 12vh`, `max-w-lg`; measured 512×187 at (464,108) on 1440×900                                |
| Keyboard shortcut sheet                                                                                                                                                                                                                                                       | `?`                                                                         | `ShortcutSheet.tsx:42–70`                                       | `.shortcut-sheet`, `.shortcut-group`, `.shortcut-row`                                                                                                          |
| Login gate                                                                                                                                                                                                                                                                    | Startup when the server requires a password                                 | `App.tsx:1060–1070` → `Login.tsx:24–48`                         | `.login-overlay`, `.login-page`, `.login-card`, `.brand-mark`                                                                                                  |
| Confirm dialog (generic)                                                                                                                                                                                                                                                      | Trash note, discard task edits                                              | `ui/confirm-dialog.tsx:70`                                      | `.confirm-dialog`                                                                                                                                              |

Toast/snackbar: none exists. Success and error feedback is inline
(`.notice`, `.chat-alert`, `.permissions-message`, `.wiring-note`).

---

## 6. Phone layout (≤760px)

Files list state (the panel is a sheet; the bar is visible):

```
┌───────────────────────────────┐
│                          ⌕  + │  ← panel header glyphs (no chevron)
│ Notes Archive Sessions        │
│ ▾ Daily                       │
│     Monday.md                 │
│ Weekly review.md              │
│ + New note                    │
├───────────────────────────────┤
│ [Notes] [Kanban] [Chat]   ☰ ● │  ← 58px bottom bar
└───────────────────────────────┘
```

Editor state (the bar is replaced by the note dock while a note is open):

```
┌───────────────────────────────┐
│ Weekly review.md           +  │  ← inline page strip
│ ← Files  Weekly review    ⋯   │
│                               │
│        the page               │
│                               │
│  (◀) (⌕) (+) 5 words (≡)     │  ← note dock, replaces the bar
└───────────────────────────────┘
```

| What changed                                                                                                       | Where                                                                  | Selector / CSS                                                                                      |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Icon strip becomes a fixed bottom bar; utilities + dot move to its right end                                       | `styles.css:1191–1231`                                                 | `.shell-strip` (fixed bottom), `.strip-bottom`                                                      |
| The bar hides while a note is open; the note dock takes over navigation                                            | `XWorkspace.tsx:3491–3493` (comment), phone render verified at 390×844 | `.note-dock`                                                                                        |
| Panel becomes a bottom sheet above the bar (70dvh), closed unless pinned                                           | `styles.css:1232–1246`                                                 | `.shell-panel`                                                                                      |
| Panel header stacks: search + create glyphs on their own row above the view tabs, and the collapse chevron is gone | `ShellPanel.tsx:59–79`, phone render verified at 390×844               | `.panel-header`                                                                                     |
| Notes shows one pane at a time (`files` or `editor`)                                                               | `x-workspace.css:611–626`                                              | `.x-workspace[data-mobile-pane="files"]`, `[data-mobile-pane="editor"]`                             |
| `← Files` replaces the strip as the way back                                                                       | `XWorkspace.tsx:3554`, `3464`, `3661`                                  | `.mobile-back`                                                                                      |
| Note dock appears                                                                                                  | `x-workspace.css:791–846`                                              | `.note-dock`                                                                                        |
| `⋯` opens a bottom sheet instead of a dropdown                                                                     | `XWorkspace.tsx:3573–3603`                                             | `.note-actions-sheet`                                                                               |
| Kanban stays four min-240px columns in one horizontally scrolling row with scroll-snap; no stacking at 390px | `task-workflows.css:355–360`                                           | `.kanban` (`grid-template-columns: repeat(4, minmax(240px, 1fr))`, `scroll-snap-type: x proximity`) |
| Calendar at 390px (Task 12 measured): toolbar wraps into three rows (nav, layout seg + Saved views, Event types + Import), month chips drop their time prefix and ellipsize to the cell — the drill-ins carry the full text; day view's hour grid spans the pane with a full-width all-day strip (deadline rows read at ~315×20px at 390px); agenda rows render full text; no document-level horizontal overflow in any layout | `calendar/calendar.css:641–680` | `.calendar-day` (min-height 84px under 680px), `.calendar-toolbar` (wrapped), `.calendar-allday` |
| Chat composer sits above the bottom bar                                                                            | `chat.css` (phone block), verified at 390×844                          | `.chat-composer`                                                                                    |
| Peek edge and "Show panel" chevron are hidden                                                                      | `styles.css:1253–1256`                                                 | `.panel-peek-edge`, `.panel-expand`                                                                 |

---

## 7. "Where is that?" index

| If the user says…                                        | It is…                | Edit                                       |
| -------------------------------------------------------- | --------------------- | ------------------------------------------ |
| "the icons down the left"                                | Surface strip         | `ShellStrip.tsx`                           |
| "the little hamburger bottom-left"                       | Utilities trigger     | `App.tsx:946–963`, `ui/workspace-menu.tsx` |
| "the yellow dot"                                         | Connection status     | `ShellStrip.tsx:82–87`                     |
| "the tabs above the page"                                | Page strip            | `tabs/PageTabs.tsx`                        |
| "the tabs inside the sidebar" (`Notes/Archive/Sessions`) | Rail view switch      | `XWorkspace.tsx:3938–3966`                 |
| "the search / plus in the sidebar header"                | Rail glyphs           | `XWorkspace.tsx:3973–4001`                 |
| "the file list / tree on the left"                       | Rail tree             | `XWorkspace.tsx:4125+`                     |
| "the grey line at the bottom of the sidebar"             | Rail footer           | `XWorkspace.tsx:4338–4344`                 |
| "the title of the note"                                  | Editor heading        | `XWorkspace.tsx:3552–3567`                 |
| "the three dots next to the title"                       | Note actions menu     | trigger `XWorkspace.tsx:3366`, menu `3604` |
| "the property chips under the title"                     | Frontmatter inspector | `notes/PropertiesInspector.tsx`            |
| "the row of buttons above the board"                     | Kanban toolbar        | `TaskBoard.tsx:349–365`                    |
| "the box with title/brief fields"                        | Task form             | `TaskBoard.tsx:371–463`                    |
| "the four columns"                                       | Kanban board          | `TaskBoard.tsx:467–529`                    |
| "the card row inside a column"                           | Task card             | `TaskBoard.tsx:481–513`                    |
| "the box floating at the bottom of Chat"                 | Composer              | `Chat.tsx:753–864`                         |
| "the '(No agent)' pill"                                  | Agent chip            | `Chat.tsx:762–774`                         |
| "the 'Model:' label"                                     | Model chip            | `Chat.tsx:822`                             |
| "the window that opens when I press ⌘K"                  | Command palette       | `CommandPalette.tsx`                       |
| "the sheet that lists shortcuts"                         | Shortcut sheet        | `ShortcutSheet.tsx`                        |
| "the bar along the bottom on my phone"                   | Phone strip           | `styles.css:1191–1231`                     |
| "the pill dock inside a note on mobile"                  | Note dock             | `XWorkspace.tsx:3494–3534`                 |

---

## 8. Ownership, portals, and keeping this true

**Three portal hosts move markup between files.** If a request names a place on
screen, edit the file that _builds_ it, not the host that shows it:

| Visible in                            | Built in                           | Hosted by                                       |
| ------------------------------------- | ---------------------------------- | ----------------------------------------------- |
| Panel body (file tree)                | `XWorkspace.tsx:4023` (`fileRail`) | `ShellPanel.tsx:81` via `registerNotesRailHost` |
| Panel header (view tabs, search, `+`) | `XWorkspace.tsx:3938–4001`         | `ShellPanel.tsx:64` via `registerNotesTabsHost` |
| Page strip                            | `XWorkspace.tsx:3929`              | `App.tsx:999` via `registerPageStripHost`       |

**CSS owners.** `src/tokens.css` (palette, type, spacing — the only colour
source), `src/styles.css` (shell grid, content, editor, base controls),
`src/shadcn-theme.css` (shadcn variable bridge), then per-surface sheets:
`components/x-workspace.css`, `components/chat.css`,
`components/task-workflows.css`, `components/note-preview.css`,
`components/permissions.css`, `components/providers.css`,
`components/recovery-settings.css`, `components/repository-dialog.css`,
`components/file-history-panels.css`. `styles.css` rules sit inside
`@layer components`, so unlayered surface sheets win ties — an override that
only matches specificity silently loses.

**Breakpoints.** 1600px (wide content), 1100px (panel peeks instead of
persisting), 1000px (kanban density), 760px (phone shell), plus
`prefers-reduced-motion` for the strip pill and surface fade.

**Keeping it true.** Selectors and component names are the durable anchors;
line numbers were read at `277c3ee` (+ working tree) and will drift. When a
surface gains or loses a region, update its table in the same commit — this
file is docs-only and changes no runtime behaviour, so `npm test` does not
cover it. The working rule in `AGENTS.md` (`A visible change updates the UI
map`) makes that part of the definition of done.
