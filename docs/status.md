# Delivery status

Implemented: modular React shell, dark/light tokens, local filesystem X note lifecycle and folder creation/listing, revision conflicts, path/symlink checks, safe text preview, persistent fixture Kanban readiness/outcomes, a Projects workspace that adds/links tasks and notes, opens them in X/Work, gates completion on outcomes and archives reversibly, context-carrying explicitly simulated Work, typed API client, HTTP and frontend integration tests, CI and build.

Static browser preview: explicit `VITE_DATA_MODE=demo` selects validated, versioned localStorage samples for all current client methods, with no HTTP API calls. Prominent DEMO labels distinguish it from real filesystem mode. See [Vercel configuration](vercel-preview.md). Demo storage is now version 3 (project timestamps/archive and a richer sample set); earlier browser data is migrated in place rather than discarded.

Starter only: no hosted auth, Google/Calendar, real Hermes, MCP, provider task sync, full X CRUD+ (attachments, history, bulk review, link impacts, folder mutations), production backend deployment, backups, cross-process locking/journaling. Disconnected surfaces are disabled rather than fake functional implementations. Frontend is served by Vite in development; compiled API does not serve static assets.

Next coherent slices, in order:

1. Review UI and code; preserve red/green tests while iterating. Add task/brief unsaved draft guards, folder CRUD and alternate-path restore UI.
2. Extend Projects with Work-session/event links and reviewed agent proposals; keep links as references until provider task identity is verified.
3. Harden storage recovery and audit/idempotency, then design authentication + agent scopes before network exposure.
4. Verify remote Hermes API contract; replace WorkAdapter without introducing a second runtime or confusing fixture tasks with provider authority.
5. Google OAuth separately, then future VPS deployment, persistent volume, backup and tested restore.

`AGENTS.md` could not be created: the environment rejected that protected instruction-file write. No bypass was attempted. Contributor guidance is in README.

This change supplies static preview configuration only; it does not initiate deployment, commit, push or private-data migration. It does not claim the larger product or research/design package is complete.
