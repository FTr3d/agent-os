# Deferrals

Features parked for later, rejected earlier, or removed by breaking commits.
Do not silently absorb these into a current build.

The broken-out rejected items from section 10 are now in the deferred tables
below. Per-page ACLs left this file because multiuser permissions are a real
planned feature; see [Domains/Permissions/Permissions.md](Domains/Permissions/Permissions.md).

> Note 2026-12-18: the owner set the Notes scope rule: "if i can do it in word,
> notion, obsidian or any other note/file/text editor i want it to be able to do
> it in the app". The old rejected items stay deferred until reviewed, but the
> scope rule reopens all of them for a decision. See OQ-37 in
> [Open-Questions.md](Open-Questions.md) and the scope headings in
> [Domains/Notes/Notes.md](Domains/Notes/Notes.md). Nothing here is approved.

## 1. Canvas (was A6)

Infinite whiteboard boards over notes — Obsidian Canvas / JSON Canvas model:
`.canvas` files, cards from notes/headings/media, labelled directed edges.

- XL effort, separate mode. Revisit after the connect + structure phases land.

> Note 2026-12-19: Canvas stays deferred. It is the visual wiring for the future
> [Workflows](Domains/Workflows/Workflows.md) domain and is accessible throughout the
> workspace once it returns. See [Domains.md](Domains.md). Research: [Canvas
> Feature Research](Domains/Canvas/Feature%20Research.md).

## 2. Raw HTML rendering

Keep raw HTML staying as plain text in rendered notes (current behavior —
raw HTML is disabled in `NotePreview.tsx`). Rendering raw HTML is deferred:
it is an XSS/escaping surface and has no markdown equivalent. Revisit only
with a sanitizer pass.

## 3. Database views (was B5)

Table / board / gallery views over note collections. Constraint set by the user:

- Views must serve **raw markdown as the substrate** — every view must display and
  retrieve all its data from the markdown files (frontmatter properties), never
  force data into a side store.
- Keep it simple: no relations/rollups/formulas until views exist and are used.
- Model to follow: Obsidian Bases — a view is a saved query over properties, not
  a database object.

- L effort. Sequenced last (structure phase), after links/backlinks exist so views
  can use link counts as columns.

> Note 2026-12-18: the new direction says views let users create a view such as
> a Kanban view. That reopens the timing and shape of this item. See
> [Domains/Views/Views.md](Domains/Views/Views.md) and
> [Open-Questions.md](Open-Questions.md).

## 4. Per-folder `+` (create note inside a folder)

A `+` affordance at the top of each folder row in the file tree, creating a
note directly inside that folder. UI only — the affordance is not wired to a
create handler in this pass. Revisit when folder-scoped create lands.

> Note 2026-12-18: the code now has a `createNoteInFolder` handler and a
> `.tree-folder-add` affordance in `XWorkspace.tsx`. This row is kept as the
> earlier record. Treat the current state as **implemented but unverified** in
> [Domains/Notes/Notes.md](Domains/Notes/Notes.md).

## 5. Phone header parity for the panel-header tabs

The desktop panel header now hosts the Notes tab row (Notes | Archive |
Sessions) beside the collapse chevron; the phone layout keeps the tab row
inline in the rail's list header and does not get the header-hosted tabs.
Revisit when the user reviews the phone layout on a device.

## 6. Approving agent proposals from the UI

**Resolved in task 7 of the notes-substrate slice.** The review surface the
four-surface cleanup deleted is re-hosted as the **Approvals** utility in the
workspace menu: the agent-write tier (read-only / propose / auto), the per-agent
and per-scope rules with their widening-grant label, and the proposal queue.
Review loads the server's fresh comparison and shows a line diff plus the exact
proposed Markdown before Approve is enabled; apply/reject/rebase ride the
existing routes. The tier is the hand path that decides what reaches the queue.

## 7. Focused task detail view (Work)

A task row no longer opens a detail view: Work is deleted and the row affordances
(Open Work ↗) were removed from Kanban and Projects. Status changes still
happen in place (Edit / move menu, Ready / Start / Complete…), and
deep-linked `?surface=Kanban` selection still works. Revisit: a focused
brief/outcome editing space for one task (the old Work surface carried the
prepared task, brief editor, simulation and verified-outcome flow). Note that
`task-workflows.css` is still on disk and imported by the surviving surfaces;
a new detail view can reuse those form styles instead of a rewrite.

---

**Moved into scope this pass (2026-12-08):** embedded notes (`![[...]]`) and
tabs/split panes (was A7). They became tasks in the notes plan, retained in git
history.

---

**Deferred again, 2026-12-12 (tab model):** split panes. `paneState.ts` still holds
the reducer and its tests, but nothing renders the split tree — a tab is one page.
Revisit when multi-pane is actually wanted; the model already carries `reorder`,
and a second visible pane would need a decision about whether the strip is global
(it is, for now) or per visible pane.

> Note 2026-12-18: split panes are now a real requirement to test inside the
> Notes mockup first. See [Domains/Notes/Notes.md](Domains/Notes/Notes.md).

---

# 2026-12-14 — calendar surface deferrals (Tasks 1–8, 10–12; Task 9 v2,

# branch calendar-t12)

The calendar surface ships: four read-only layouts over a single events API,
recurrence (full RFC expansion, this-only/this-and-future/all series edits),
saved views with immutable versions, event types, read-only ICS snapshots,
generated deadline rows with the due editor, and — from Task 12 fix round 1
— the two hand paths that open the surface to a fresh workspace (a
writable "New calendar" affordance and a board-card first-due editor).
Everything below is outside the
plan on purpose — do not silently absorb it into the calendar backlog.

| Feature                                    | What it is                                                                                                                                                                                                                                                                                                                                                                   | Why deferred                                                                                                                                                          | Revisit when                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Google Calendar / CalDAV live sync**     | A bidirectional live feed (OAuth to Google, CalDAV server sync) — today's import is a one-shot read-only snapshot the workspace follows but never answers                                                                                                                                                                                                                    | The plan scoped one import route with one fetch; two-way sync needs stored OAuth credentials, a sync loop and conflict policy (whose row wins) — a product of its own | Someone actually edits from inside this app instead of their primary calendar |
| **Reminders / notifications**              | Bells before an event or a task's due date (in-app banner, OS notification)                                                                                                                                                                                                                                                                                                  | Delivery is an app concern: there is no notification channel and no long-lived scheduler in this single-user server; the deadline badge already edits the due date    | The app gains a notification channel or a resident process                    |
| **Sharing / publish**                      | Public or per-person read links for a calendar (and .ics export for others)                                                                                                                                                                                                                                                                                                  | This instance is inbound-only (no public endpoints beyond the dashboard route); "share" would mean exposing user data from a single-user store                        | A sharing need appears (or external links exist)                              |
| **Native mobile / calendar phone app UX**  | A dedicated small-screen calendar (month → list collapse, tap-to-open sheets, drag-to-schedule). Task 12 only VERIFIED 390px: no overflow, day view usable, deadline rows readable, axe clean on Month/Day/List — month cells at 390px deliberately ellipsize and rely on the drill-ins                                                                                      | Re-shaping four layouts for one hand is a design pass, not a bug; the verified floor is usable, not bespoke                                                           | The user reviews the phone layout on a device                                 |
| **Meeting notes (v2 — controller ruling)** | Creating a meeting note from an event chip / the event editor (the note carries the event's title/time and a link back). The original Task 12 brief listed "create a meeting note" among the acceptance steps; Task 9 is DEFERRED to v2 and its branch (`calendar-t9`) is preserved unmerged                                                                                 | The controller ruled it v2; the note-creation handoff is additive and rides Task 9's work rather than being reimplemented here                                        | v2 of the calendar plan                                                       |
| **First deadline affordance**              | **Resolved in Task 12 fix round 1 (review C1).** The board card's "Set due…" editor gives a task its first due through a native date/datetime input over `POST /api/tasks/:id/due` — the same route the deadline editor saves to; the generated row then opens the DeadlineBadge. Revisit only if a List-side affordance is wanted (the List view stays read-only by design) |                                                                                                                                                                       |                                                                               |
| **New-calendar affordance**                | **Resolved in Task 12 fix round 1 (review C1).** The calendar empty state's "New calendar" creates a writable local calendar through `POST /api/calendars` while none exists; the affordance hides once a writable calendar is present. Revisit only if calendar management (rename, colour, archive) is wanted as a surface                                                 |                                                                                                                                                                       |                                                                               |
| **Task delete route**                      | Server has no `DELETE /api/tasks/:id` — the acceptance's per-run task fixture cannot be removed the way its event can                                                                                                                                                                                                                                                        | No consumer asked for task deletion; trash/restore for tasks is a product decision                                                                                    | The board wants reversible task removal                                       |

---

# 2026-12-12 — pass over official docs and shipped binaries

Sources for everything below: Obsidian's help (46 pages) and developer docs; Notion's help centre
(~40 pages); and static analysis of the shipped clients — Obsidian 1.15.1 (`obsidian.asar`,
sha256 `42bf7f34…`) and Notion desktop 7.46.1 Windows (`app.asar`, sha256 `a1ddc48a…`). The binary
command lists are the strongest evidence in this section: a command that ships is a feature that
exists.

**Rule:** nothing in this section is in the seven-task notes-substrate plan
unless stated. One item — aliases — was folded into task 6 because that task
already opens `shared/notes/links.ts`.

## 8. Deferred from Obsidian

| Feature                               | What it is                                                                                         | Why deferred                                                          | Revisit when                                               |
| ------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------- |
| **Tags**                              | A vault-wide `#tag` index, tag pane, autocomplete, tag search                                      | Needs the index (task 5) and a decision about tags vs `type:`         | The type vocabulary is in use and starts straining         |
| **Block ids and block links**         | `^id` markers; `[[note^id]]` embeds and links; `editor:rename-heading` rewrites heading references | Anchor drift whenever a file is edited outside the app                | Transclusion depth 2 stops being enough                    |
| **Callouts**                          | `> [!note]` renders as an icon box; foldable variant                                               | Renderer-only work, no data change                                    | Reading long notes becomes the bottleneck                  |
| **Heading folding**                   | `editor:fold-all` / `fold-more` / `unfold-all`                                                     | CodeMirror fold state adds editor complexity                          | Notes get routinely long                                   |
| **Search and replace**                | `editor:open-search-replace` — ours is find-only                                                   | Real risk of a bad bulk edit in a byte-exact editor                   | After the save path lands and history is trusted           |
| **Outline panel**                     | `outline:open-for-current` — heading tree for the open note                                        | Cheap, but the rail is already carrying tree + mentions               | Mentions panel (task 4) is in, and the rail feels empty    |
| **In-document backlinks**             | `backlink:toggle-backlinks-in-document` — mentions rendered at the foot of the note                | Duplicates the planned rail panel                                     | If the rail panel proves less useful than reading in place |
| **Unresolved links surface**          | List of links with no target, plus "create this note"                                              | Needs a UI decision (rail vs inline chip menu)                        | First import of a real vault                               |
| **Duplicate note**                    | `file-explorer:duplicate-file`                                                                     | Trivial, no user has asked                                            | Any time; one session                                      |
| **Note composer**                     | `note-composer:merge-file`, `split-file`, `extract-heading`                                        | Splitting needs a selection model the editor does not have            | Editing becomes heavy enough to warrant it                 |
| **Bookmarks**                         | `bookmarks:bookmark-current-heading` / `-search` / `-view` — address more than files               | Needs a durable store and a UI beyond the tree                        | The tab strip stops being enough for navigation            |
| **Math and Mermaid**                  | `insert-mathblock`, `toggle-inline-math`; Mermaid fences                                           | Both need a new renderer dependency; the plan forbids new deps        | The dependency rule is revisited on purpose                |
| **Audio recorder and attachments**    | `audio-recorder:start/stop`, `editor:attach-file`                                                  | Media pipeline, not a notes feature                                   | Attachments are needed for real                            |
| **Export (PDF) and slides**           | `workspace:export-pdf`, `slides:start`, `canvas:export-as-image`                                   | Presentation is a separate product surface                            | Sharing a note as a document is needed                     |
| **Unique note creator**               | Timestamp-named notes for capture                                                                  | The daily note covers most of it                                      | A capture inbox is built                                   |
| **Workspaces (saved layouts)**        | Named pane/tab layouts you can restore                                                             | Depends on split panes, which are deferred                            | Split panes return                                         |
| **Web viewer**                        | In-app browser for external links                                                                  | A browser in a browser; the OS has one                                | Rarely                                                     |
| **Local graph**                       | `graph:open-local` — neighbourhood of one note                                                     | A visualisation, not a reading tool; the global graph is deferred too | The knowledge network is dense enough to navigate          |
| **Property search operators**         | `path:`, `tag:`, `property:` filters in search                                                     | Needs the index and a query grammar                                   | The index exists and search feels blunt                    |
| **Highlights `==` and comments `%%`** | Rendered highlight; hidden comment spans                                                           | Pure renderer, both trivial                                           | Any renderer pass                                          |
| **`app:migrate-frontmatter`**         | Obsidian's own frontmatter→properties migration                                                    | We will do our own migration when types land                          | Task 6                                                     |

## 9. Deferred from Notion

| Feature                                           | What it is                                              | Why deferred                                                                                                      | Revisit when                                                        |
| ------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **Status property with groups**                   | One select bucketed into To-do / In progress / Complete | Fits the type vocabulary work; cheap, no consumer yet                                                             | Views exist to group in                                             |
| **Filters, sorts, groups in the view fence**      | The query grammar behind every view                     | The view primitive is parked                                                                                      | Views are built                                                     |
| **Sub-items (`parent:`)**                         | Parent/child rows with an indented, collapsible tree    | A second hierarchy beside folders                                                                                 | Relations are in use                                                |
| **Database templates with property defaults**     | New item merges template frontmatter                    | Q15 templates cover the file half; defaults are polish                                                            | Templates are used daily                                            |
| **Table of contents block**                       | Derived heading links                                   | Needs a block renderer                                                                                            | Renderer pass                                                       |
| **Archive flag**                                  | `archived: true`, hidden from search and views          | Trash covers safety; archive is convenience                                                                       | Vault grows past easy browsing                                      |
| **Board view**                                    | Cards grouped by a property, drag writes the value      | Parked with Q14 (tasks model)                                                                                     | Tasks model designed                                                |
| **Calendar, gallery, timeline, chart, map, feed** | The other view layouts                                  | Each is a renderer with no data model change                                                                      | Board view exists first                                             |
| **Two-way relations**                             | Materialised inverse property                           | Writing both sides doubles writes and drifts on external edit                                                     | Derive the inverse from backlinks instead                           |
| **Sub-item dependencies**                         | `blocked_by:` with automatic date shifting              | A scheduling engine for one person                                                                                | Never, probably                                                     |
| **Formula language**                              | Expressions over properties                             | Permanent maintenance tail; rollups cover personal use                                                            | Rollups prove insufficient                                          |
| **Verification badge**                            | `verified_until` plus a stale filter                    | Nice metadata, no reader yet                                                                                      | Reviews become a habit                                              |
| **Wiki landing page**                             | Folder home listing its children                        | The folder tree already does this                                                                                 | A folder needs a curated index                                      |
| **Unique ID property**                            | Stable short id per note                                | Path-derived ids break on rename; a counter is a store                                                            | Public links need stable ids                                        |
| **Reminders**                                     | `@remind` date plus notification                        | Delivery is an app concern, not a note                                                                            | The app has a notification channel                                  |
| **AI autofill into empty properties**             | Agent fills blanks from the body, in propose mode       | The approval tiers (task 7) are not built                                                                         | Task 7 lands                                                        |
| **Comments**                                      | Threads anchored to a quote or a heading                | Needs the sidecar anchor policy and a reader; never inline, or byte-exact editing dies (Q18)                      | A second human is real, or you want margin notes on your own drafts |
| **Person mentions and the person property**       | `@name` completing to a person; an `owner:` relation    | Both need accounts to mean anything; a person property without them is a string pretending to be a relation (Q18) | Accounts exist                                                      |
| **Static export / publish**                       | Selected notes rendered as a site                       | This instance is inbound-only; "publish" means writing files out                                                  | A sharing need appears                                              |

## 10. Rejected earlier — now in the deferred list

Section 10 was titled "Rejected outright". Per the owner's earlier instruction,
those items moved here into the deferred list so each stays visible with the
point that would make it worth revisiting. Per-page ACLs moved out of this file
to [Domains/Permissions/Permissions.md](Domains/Permissions/Permissions.md),
because multiuser permissions are now a real planned feature.

**Scope-rule review (2026-12-18, open):** all seven rows below now need a
revisit under the owner's scope rule. They stay deferred and unapproved until
FTr3d decides which ones come back and when (OQ-37).

| Feature                                                  | What it is                                                     | Why it was rejected earlier                                                                                                                   | Revisit when                                                                    |
| -------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Synced blocks (editable)**                             | One block editable in several notes                            | Each copy is an independent file; any outside edit silently forks it. Read-only `![[note#heading]]` is the ceiling.                           | A real need appears; keep the read-only include until then                      |
| **Columns**                                              | Side-by-side layout blocks inside a note                       | No markdown syntax; every container convention is non-portable, and the builder needs an editor rewrite.                                      | Markdown gains a portable column form, or notes become layout-heavy             |
| **Buttons, template buttons, automations**               | Executable config with triggers in a note                      | A single user can run a command or ask the agent; persisting buttons buys nothing.                                                            | Triggers are needed without an agent, or multiuser flows need one-click actions |
| **Forms**                                                | A note that collects answers from people outside the workspace | Needs a public endpoint and respondents outside the vault.                                                                                    | Public links or external respondents are real                                   |
| **Live link previews**                                   | Rich preview cards for URLs in notes                           | Needs per-provider OAuth and polling; a file can hold a URL and nothing more.                                                                 | Notes need to preview external pages often, with a plan for auth and privacy    |
| **Multiple data sources per database**                   | A Notion database backed by several tables or sources          | Notion's container has no markdown analogue — a query already spans the vault.                                                                | A real model needs more than one vault or folder as a source                    |
| **Real-time co-editing** (was paired with per-page ACLs) | Several people editing one note at the same moment             | Needs identities, a server access layer and conflict handling. Per-page ACLs are no longer rejected, so only real-time co-editing stays here. | Multiuser notes exist and two people often edit the same note at once           |

## 10b. Open ideas from the 2026-12-18 direction

| Idea               | What it is                                          | Why it is open                                                                                    | Revisit when                                   |
| ------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **File converter** | Convert a file from any file type to any file type. | Not approved. Conversions lose formatting, and it needs a format list and per-pair rules (OQ-40). | FTr3d sets formats, pairs and acceptable loss. |

## 11. Where Notion's model conflicts with this plan

Kept because each one is a trap a future session could walk into.

1. **Database as container vs database as query.** Adopting the container adds a second hierarchy on
   top of folders and makes linked views expensive. A saved query keeps both free.
2. **Block identity.** Comments, synced blocks and block links key off per-block ids. With byte-exact
   editing and outside edits, any stored id goes stale — derive ids from heading slug plus content
   hash and accept anchor drift.
3. **Auto-generated timestamps.** `created`/`edited` must be derived from git and mtime, never written
   on save, or every save becomes a diff.
4. **Two-way relations.** Materialising the inverse means two writes per edit. Derive it from
   backlinks and keep it read-only.

## 12. Capabilities removed by BREAKING commits (backfilled 2026-12-13)

Three commits declared `BREAKING` before the register rule was enforced, so nothing reached this
file. The `breaking` policy gate now requires a row in the same commit as the declaration. Rows
below are written from each commit's own message, not re-derived.

| Removed                               | What left the app                                                                                                                                                                                                                  | What remains                                                                                                         | Revisit when                                                                                                                                                      |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Today surface** (`27425fe`)         | The page, its stylesheet, the `SURFACES` entry, the palette entry, the per-surface epoch and the shell's render branch. An unknown `?surface=` now falls back to Notes while still refusing a path the user never addressed.       | The daily-note block in Notes, and Notes as the default surface.                                                     | "Today" can be a saved query over notes and tasks — i.e. once the view primitive (§3) exists, a day is a view, not a surface.                                     |
| **Projects surface** (`b09af1e`)      | The project list, task grouping under an outcome, and note→project attachment. The deliberate regression is recorded in the notes-as-a-core-system design (retained in git history); this row is the register's copy for the gate. | Notes, statuses, and the task/outcome model those groupings read.                                                    | The view primitive (§3) lands: a project list becomes a saved query rather than a container.                                                                      |
| **Fail-closed approvals** (`a447b31`) | Agent apply/approve used to refuse unless policy said otherwise. Writes now resolve to one of three tiers — read-only, propose, auto — default propose, and apply/approve no longer refuse by default.                             | Proposal review with a line diff before Approve, and `tests/agents/approval-policy.test.ts` pinning tier resolution. | A second principal exists, or the workspace is reachable beyond one trusted user: the default tier is then the wrong gate and must be re-decided before exposure. |
