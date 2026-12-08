# Deferred notes features — to be built later

Recorded 2026-12-08 during the notes (Notion + Obsidian) planning session. All three
are approved in principle and intentionally out of scope for the current Notes pass.
Do not silently absorb them into the build.

## 1. Canvas (was A6)

Infinite whiteboard boards over notes — Obsidian Canvas / JSON Canvas model:
`.canvas` files, cards from notes/headings/media, labelled directed edges.

- XL effort, separate mode. Revisit after the connect + structure phases land.

## 2. Embedded notes + split panes (was A7)

- `![[note]]`, `![[note#^id]]` transclusion with live update and a source chip.
- Browser-style tabs with split right/down, per-pane history.

- M–L effort. Depends on the editor architecture decision (live-preview overlays
  vs block objects). Revisit alongside transclusion.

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
