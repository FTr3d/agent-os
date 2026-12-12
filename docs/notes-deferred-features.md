# Deferred notes features — to be built later

Recorded 2026-12-08 during the notes (Notion + Obsidian) planning session.
Do not silently absorb these into the current Notes build.

## 1. Canvas (was A6)

Infinite whiteboard boards over notes — Obsidian Canvas / JSON Canvas model:
`.canvas` files, cards from notes/headings/media, labelled directed edges.

- XL effort, separate mode. Revisit after the connect + structure phases land.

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

## 4. Per-folder `+` (create note inside a folder)

A `+` affordance at the top of each folder row in the file tree, creating a
note directly inside that folder. UI only — the affordance is not wired to a
create handler in this pass. Revisit when folder-scoped create lands.

## 5. Phone header parity for the panel-header tabs

The desktop panel header now hosts the Notes tab row (Notes | Archive |
Sessions) beside the collapse chevron; the phone layout keeps the tab row
inline in the rail's list header and does not get the header-hosted tabs.
Revisit when the user reviews the phone layout on a device.

## 6. Approving agent proposals from the UI

The Review surface (proposal rail, digest, exact proposed Markdown,
apply/reject/rebase) was deleted in the four-surface shell cleanup, together
with the Agents tab. No UI approves agent proposals any more; the server
write path, permission gate and audit were untouched. Revisit: re-host a
proposal approval view when agent proposals are next worked on — the API seam
(`api.reject`/`api.apply` equivalents and the approval authority rules) still
exists, so a new surface or a panel in the utilities dialog is additive.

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
tabs/split panes (was A7). They are now tasks in
`docs/superpowers/plans/2026-12-08-notes-notion-ux.md`.

---

**Deferred again, 2026-12-12 (tab model):** split panes. `paneState.ts` still holds
the reducer and its tests, but nothing renders the split tree — a tab is one page.
Revisit when multi-pane is actually wanted; the model already carries `reorder`,
and a second visible pane would need a decision about whether the strip is global
(it is, for now) or per visible pane.
