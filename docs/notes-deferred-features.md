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

---

**Moved into scope this pass (2026-12-08):** embedded notes (`![[...]]`) and
tabs/split panes (was A7). They are now tasks in
`docs/superpowers/plans/2026-12-08-notes-notion-ux.md`.
