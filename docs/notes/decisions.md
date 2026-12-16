# Decisions

## Product continuity

This is the first working vertical slice of a continuing Git-ready application. UI + shared services + tests replace the earlier standalone visual-only approach. No monolithic reference HTML is shipped.

## Storage and future authority

Canonical X is eventually hosted alongside the app on the user's future VPS. No laptop dependency is introduced. Today's `data/workspace` is disposable development storage, **not imported X**. Plain files remain authoritative; tasks/trash are local JSON metadata. All future authorized agent API/MCP and UI operations must share these service rules. `/api` is unversioned during starter development; version it before external agents rely on it.

## Runtime

Hermes remains sole remote agent runtime. `WorkAdapter` is an explicit boundary; only `SimulatedWorkAdapter` is installed. It never starts execution or marks completion. Real Hermes task identity/sync needs a separate integration decision; fixture IDs are not provider IDs.

## Concurrency / recovery

One-process serialization + content-hash revisions protect sequential/concurrent API operations, not hostile local filesystem writers or multiple processes. Replacement writes are atomic but not a journal or fsync guarantee. Rename/trash/restore have documented crash windows. Add journaling, audit actors/scopes, operation IDs and real locks before enabling external writers. Backups are a separate deployment gate.

## Projects surface

Projects are an outcome layer over work that already exists, not a second task system or note store. Each project is local JSON metadata (`state/projects.json`) with `title`, `outcome`, `status` (`planned`/`active`/`paused`/`completed`), `taskIds`, `notePaths`, `revision`, `createdAt`, `updatedAt` and `archivedAt`. Completed requires a nonempty outcome; other transitions stay open because phases are the user's judgement.

The workspace is a list + detail pane, not a card grid: search and status filters stay in the rail, while the detail owns status, outcome, next action, task rows and note links. Quick-add creates the Kanban task and the reference in one serialized request (`POST /projects/:id/tasks`); notes can be created and linked in one request and open directly in X. This keeps Kanban and X authoritative — the project never owns a private copy.

Links remain loose references (trimmed, deduplicated, capped, not existence-checked). A renamed/trashed note or task shows as stale instead of blocking an edit. Archive is the default removal: it is reversible and hides the project; permanent DELETE returns 400 until archived and never cascades into tasks, notes or trash. `updatedAt` drives the 14-day stale hint on Active projects and the "next action" is derived from linked Ready/Doing tasks, not stored twice.

## UI composition

Primary surface: **Operate**, with secondary Command / Inspect for notes. Stable left navigation, explicit work queues and split-pane note editing; no marketing hero, decorative metrics or simulated live agent activity. Black/white neutral surfaces; restrained blue action and purple context accents requested by the product brief. Semantic green/amber/red remain distinct. Segoe UI / Helvetica chosen as local precise sans, monospace reserved for notes and provenance. No remote fonts or CDN.

Design self-audit: 0/10 compositional/decorative tells; blue/purple are explicit brief choices, not default accent drift. Operational hierarchy, no card feature grid, no gradients, blur, rails or oversized metric monuments. Browser visual review remains part of parent review; automated tests verify interaction and semantics, not pixel fidelity.
