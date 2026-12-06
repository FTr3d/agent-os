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

Projects are an outcome layer over work that already exists, not a second task system or note store. Each project is local JSON metadata (`state/projects.json`) with `title`, `outcome`, `status` (`planned`/`active`/`paused`/`completed`), `taskIds`, `notePaths` and a numeric `revision`. Completed requires a nonempty outcome; every other transition is allowed without a state machine, because project phases are the user's judgement rather than an agent-claimed workflow.

Links are deliberately loose references: they are trimmed/deduplicated and length-capped, but not existence-checked, so renaming or trashing a note cannot block a project edit. The UI renders stale references explicitly instead of hiding them. Deleting a project removes only metadata; deleting tasks or notes in their own surfaces leaves project references intact. No provider task IDs, event/calendar links or agent writes are implied. Rollback is editing/deleting the project record; project deletion has no trash yet.

## UI composition

Primary surface: **Operate**, with secondary Command / Inspect for notes. Stable left navigation, explicit work queues and split-pane note editing; no marketing hero, decorative metrics or simulated live agent activity. Black/white neutral surfaces; restrained blue action and purple context accents requested by the product brief. Semantic green/amber/red remain distinct. Segoe UI / Helvetica chosen as local precise sans, monospace reserved for notes and provenance. No remote fonts or CDN.

Design self-audit: 0/10 compositional/decorative tells; blue/purple are explicit brief choices, not default accent drift. Operational hierarchy, no card feature grid, no gradients, blur, rails or oversized metric monuments. Browser visual review remains part of parent review; automated tests verify interaction and semantics, not pixel fidelity.
