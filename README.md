# Agent OS starter

A continuing-codebase starting point, not a throwaway HTML demo. React + TypeScript + Vite, Express + TypeScript, ordinary Markdown on disk. Dark by default, optional light. No CDN, credentials, real X content, model calls or remote integration.

> **The filesystem/API mode is local development only. There is no authentication. Do not expose these ports or put a public reverse proxy in front of this app.** `NODE_ENV=production npm start` deliberately refuses to start. This is not production security or a backup system.

## Browser-only hosted preview

[Vercel preview configuration and storage boundaries](docs/vercel-preview.md). `vercel.json` builds only Vite with explicit `VITE_DATA_MODE=demo`, output `dist`. The same UI uses disposable browser-persistent samples, never the filesystem/API, with a prominent DEMO/disconnected label. No credentials, real X or agent connection. Normal local development below still uses the real filesystem API.

## Run

Node **24+**, npm **11+** recommended (verified here with Node 26 / npm 12). From this repository:

```sh
npm ci
# Optional: creates disposable sample notes + two local tasks; never runs automatically.
npm run seed
npm run dev
```

Open **http://127.0.0.1:5173**. Vite listens only on `127.0.0.1:5173` (strict port), API only on **127.0.0.1:3001**. Vite proxies `/api` to the API. Both ports must be free. `Ctrl-C` stops both. Never use `--host 0.0.0.0`. This managed Hermes container cannot expose arbitrary app ports publicly. The separate static-only Vercel preview configuration does not expose these ports or deploy this backend.

```sh
npm test            # Vitest: real HTTP integration + React/jsdom, no browser downloads
npm run build      # Type-check all TS, build UI into dist/, compile API into dist-server/
npm start          # Compiled API only, still loopback/dev only; use dev:web separately for UI
npm run dev:web    # Frontend only
npm run dev:api    # API only
npm run format     # Format code/docs
```

Storage defaults to `./data` relative to the repo. `.env.example` documents the one optional variable; `.env` is **not auto-loaded**:

```sh
export AGENT_OS_DATA_DIR="$PWD/data-disposable"
npm run seed
npm run dev
```

Use the **same exported variable for seed and server**. Every data directory is runtime content and should be kept out of Git; use the default ignored `data/`, or add your custom path to `.gitignore` before committing. Do not point this starter at real/private X. Seed refuses nonempty workspace/tasks/trash. Starting without seed creates empty storage directories, **never fixture content**. Tests use OS temporary directories and delete them, never your configured workspace.

## Implemented

- **Today:** actual local task readiness and Markdown file count, navigable to Work/board/X. No fabricated runtime metrics.
- **X:** recursive folder/file listing and path filter; create folders and `.md` notes, exact UTF-8 content, edit/save/read-back, simple safe text preview, note rename/move to a relative `.md` path, recoverable trash and restore. New nested note paths create parent folders. Folder creation requires its parent to exist. Folder rename/delete is not implemented.
- **Conflicts:** SHA-256 content revisions; update, rename and trash require the read revision. Stale changes return **409**. Draft remains in editor; explicit reload requires discard confirmation. Duplicate create/restore/rename never overwrites a target. Filter, theme and preview preserve note drafts; note/surface/tab-close navigation guards unsaved X content.
- **Kanban:** server JSON local fixture board, create/edit tasks, validated transitions, brief required before Ready and outcome required before Done, numeric optimistic revisions. No drag-and-drop claim. Click Edit / move for state changes.
- **Projects:** two-pane workspace with search, status filters and archived toggle. Create/edit projects with `planned`/`active`/`paused`/`completed` status and an outcome required before Completed; quick-add a task (created in Kanban), add or link existing tasks and X notes, open linked notes in X and Ready/Doing tasks in Work. Tasks can gain a brief, move Inbox → Ready → In progress, and be completed with an outcome from the project. Next-action and stale (14 days) hints; reversible archive with undo, permanent delete only after archive. Links are pointers, never copies: no second task board or note store, stale references stay visible, and project deletion never deletes tasks or notes. Numeric optimistic revisions; demo data migrates older browser samples in place.
- **Work:** prepared task selection, editable brief persisted back to source task, **explicit deterministic simulation** carrying task ID/title/brief to output. No agent runs, file changes, auto-completion or Hermes sync. `WorkAdapter` is the replacement seam.
- Keyboard focus, labeled inputs, status text with semantic colors, responsive shell and optional persisted light theme. All unavailable integration controls are disabled/marked coming soon.

## Not implemented / not production ready

Hosted authentication, authorization/scopes, backend HTTPS deployment, real Hermes remote gateway, MCP, Google OAuth/Calendar, Chat/Agents/Jobs, uploads/attachments/download UI, link-aware moves, history/diffs, full Markdown renderer, multi-writer filesystem coordination, durable operation journals, audit/idempotency keys, backups and off-host restore testing. Trash stores content in app JSON; it is recovery convenience, **not backup**. Restore API supports an alternate path (`to`) for collisions; UI currently restores only to the original path and displays collision errors.

Preview supports headings and plain paragraphs only, via React escaped text. HTML, URLs, images, embeds, plugin syntax and wiki links never execute or fetch anything. Raw note bytes are not rewritten by preview. Kanban is explicitly an app-local fixture, not Hermes's authoritative board. No auth bypass is being proposed for eventual agent control.

## Security & durability boundary

All UI and HTTP operations share the `Store` and `Tasks` service rules. Relative paths reject traversal, hidden segments, backslashes, controls, absolute paths and non-`.md` notes. Workspace symlinks are rejected for reads/writes and skipped in listings; storage root symlinks are checked on each request. JSON writes replace a temporary file; API operations serialize in one server process, so concurrent API stale writes produce a single winner. Origin/Host checks and JSON-only writes reduce casual browser attacks but **are not authentication**.

Filesystem owner/admin must be trusted. A malicious local process can race symlink checks or alter ancestor directories; this is not an OS-level isolation boundary. Do not run multiple API instances against one directory. External edits are detected at revision reads but edits racing between check and replacement are not coordinated. Rename is create-then-unlink; trash writes recovery content before unlink; restore creates before removing trash metadata. Crashes can leave duplicate recovery records/files, not a fully journaled transaction. No fsync guarantee. Planned VPS canonical X needs exclusive service writes or real cross-process locking + journaling and tested backups first.

## Architecture / continue coding

```text
src/components/       Modular Today / Projects / TaskBoard / Work / XWorkspace / Sidebar
src/api.ts            Typed client; explicit demo selection, HTTP by default
src/demo.ts           Storage-injected browser sample service (no fetch)
vercel.json           Static browser demo build only
shared/types.ts       Shared DTOs
server/app.ts         HTTP transport, local request guards, single-process queue
server/store.ts       Sandboxed filesystem and recovery service
server/tasks.ts       Persistent fixture task rules + WorkAdapter interface
server/seed.ts        Explicit disposable fixture only
```

Eventual shape: browser + authorized agent API/MCP → same versioned services → VPS-hosted canonical X; Hermes remains the **sole remote agent runtime**, not a runtime reimplemented in this app. Development can continue cloud/local before any VPS move. See [decisions](docs/decisions.md), [status](docs/status.md), [API](docs/api.md), [TDD evidence](docs/testing.md) and contributor rules below.

### Contributor rules

Keep changes in this repository, use test-first vertical slices, run tests/build before handoff, preserve raw Markdown, and route future agents through the same service layer. Never import private X or credentials, claim simulated integrations are live, or expose this unauthenticated starter. `AGENTS.md` creation was blocked by the environment’s protected-instruction-file policy; it was not retried. These rules are informational documentation, not a replacement hidden instruction file.

This repository includes a lockfile and CI. Review/test changes before staging or pushing; a connected Vercel Git integration may automatically deploy pushes. Keep all runtime content and credentials excluded.
