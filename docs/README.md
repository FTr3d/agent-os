# Agent OS v1

A private, notes-first workspace for one person. It reads what Hermes and Codex
already recorded, extracts sessions into reviewable proposals, and applies them
to ordinary Obsidian-compatible Markdown after you approve — or immediately,
where the workspace's agent-write tier says `auto`.

> **Release status: approval is live, governed by tiers.** A write by an agent
> meets one of `read-only`, `propose` (the default) or `auto`, resolved per
> workspace default, per agent and per folder. `read-only` refuses by name;
> `propose` files a proposal the Approvals panel shows as a line diff plus the
> exact Markdown before anything lands; `auto` writes through the same
> revision-checked save a hand edit uses and leaves a recovery checkpoint. See
> [docs/status.md](status.md#agent-writes-approval-tiers).

React + TypeScript + Vite UI, Express + TypeScript API, one typed client that
runs against either the HTTP API or browser storage. No CDN, no credentials in
the repository, no raw transcripts in the vault.

## Start here — where everything lives

You do not need to read code to navigate this repository. Each top-level item
has one job:

| Item                                | What it is                                                                                                                                    | Edit it?                       |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `src/`                              | The website you see in the browser (screens, components, styles).                                                                             | Yes — UI changes               |
| `domain/`                           | The local backend: reads/writes workspace files, saves state, runs agent turns, calendar, auth.                                               | Yes — backend changes          |
| `shared/`                           | Rules and types used by both the website and the backend.                                                                                     | Yes — shared rules             |
| `tests/`                            | Automated checks grouped by feature (`notes/`, `calendar/`, `agents/`, `workspace/`, `shell/`, `client/`); `browser/` holds Playwright flows. | Yes — tests                    |
| `docs/`                             | All documentation and history. This file is the front page.                                                                                   | Yes — docs                     |
| `config/`                           | Tool settings (Vite, Vitest, Playwright, Prettier, server TypeScript).                                                                        | Rarely                         |
| `scripts/`                          | Small maintenance checks (policy and typography gates) run by CI.                                                                             | Rarely                         |
| `data/`                             | Disposable local dev data: workspace files and app state. Gitignored.                                                                         | No — runtime data              |
| `dist/`, `dist-server/`             | Build output created by `npm run build`. Gitignored.                                                                                          | No — regenerated               |
| `node_modules/`                     | Installed packages created by `npm ci`. Gitignored.                                                                                           | No — regenerated               |
| `package.json`, `package-lock.json` | App name, commands and dependencies. npm requires them at the root.                                                                           | Only for commands/dependencies |
| `tsconfig.json`                     | TypeScript settings. Editors and builds find it at the root.                                                                                  | Rarely                         |
| `vercel.json`                       | Vercel preview deployment settings. Vercel only reads it at the root.                                                                         | Rarely                         |
| `components.json`                   | Component registry config for the shadcn/Animate UI CLI.                                                                                      | Rarely                         |
| `AGENTS.md`                         | Working rules for AI coding agents.                                                                                                           | Only when rules change         |
| `.github/`                          | CI workflow definitions.                                                                                                                      | Rarely                         |
| `.impeccable/`                      | UI checker suppressions.                                                                                                                      | Rarely                         |

### "Where do I look to change…"

- **A screen or button in the app** → `src/components/` by feature:
  `notes/`, `calendar/`, `kanban/`, `chat/`, `shell/` (top bar, tabs, command
  palette, login), `workspace/` (workspace tree, preview, file history),
  `settings/` (permissions, approvals, providers, recovery, repositories,
  routes, import), `tabs/`, and `ui/` (reusable design-system widgets).
- **What the backend saves or returns** → `domain/` groups:
  `app.ts` (HTTP wiring), `core/` (auth, policy gate, store), `workspace/`
  (files, history, recovery, links), `agents/` (chat drivers, providers,
  sessions, proposals, MCP), `calendar/`, `tasks/`, `repositories/`,
  `ingest/` (read Hermes/Codex sessions), `import/`.
- **A rule used on both sides** (recurrence, due dates, links, templates, DTOs)
  → `shared/`.
- **Look and feel** → `docs/design.md`, then `src/styles/tokens.css` and
  `src/styles/styles.css`.
- **What every visible element is and where its code lives** →
  `docs/ui-map.md`.
- **What works today / what is deferred** → `docs/status.md` and
  `docs/notes-deferred-features.md`.
- **How checks run** → `docs/guides/testing.md` and `docs/guides/verification.md`.
- **Product truth / API / contracts** → `docs/product.md`,
  `docs/reference/api.md`, `docs/reference/ingestion-contract.md`,
  `docs/reference/workspace-contract-freeze.md`.
- **History, not current state** → `docs/specs/` (dated designs),
  `docs/plans/` (dated build plans), `docs/reports/` (acceptance/review
  reports), `docs/research/`, `docs/notes/decisions.md`.

## Run it locally

Node **24+** (verified on Node 26), npm 11+.

```sh
npm ci
npm run dev          # API 127.0.0.1:3001 + Vite 127.0.0.1:5173
```

Open http://127.0.0.1:5173. Data defaults to `./data` (gitignored). To point at
a real vault, name it explicitly — Agent OS never assumes a global root:

```sh
export AGENT_OS_WORKSPACE="$HOME/X-canonical"
npm run dev
```

The workspace record lives in `data/state/workspace.json` (id, display name,
root, exclusions, daily-note pattern). Default daily pattern:
`Daily/YYYY-MM-DD.md`.

## Ingestion

Sources are read-only. Hermes and Codex databases are opened `mode=ro`, never
copied, never written. Raw message text is extracted in memory; only the digest,
references and session metadata are stored.

- **Hermes cloud** — set `HERMES_URL` and `HERMES_TOKEN`.
- **Hermes local** — found at `$HERMES_HOME/state.db`, `~/.hermes`, or
  `~/.config/hermes`.
- **Codex** — `$CODEX_HOME` or `~/.codex/state_5.sqlite` +
  `thread_history_1.sqlite`.

Inspect what is actually present without printing message text:

```sh
npm run probe
```

Then **Review → Sync sources**. Each session becomes one proposal for the daily
note of the day it ended. A turn that ended in an error or quota limit is shown
as such — finished is not succeeded. The contract and cursor rules are in
[docs/reference/ingestion-contract.md](reference/ingestion-contract.md).

## Permissions

Agents start with no write access. A proposal can be applied only when a grant
covers the path and verb:

- principal: `agent:<runtime>:<profile>`
- scope: workspace + globs (`Daily/**`), a note, a session or a task
- verbs: `read`, `propose`, `append`, `write`, `delete`, `rename`
- most specific binding wins; equally specific disagreements deny
- every attempt, allowed or denied, writes an audit entry
- **Grant append + write** in Review creates a grant for that agent and folder

One chokepoint (`domain/core/gate.ts`) performs agent writes, and every agent write
is first resolved against the workspace's approval tier (`read-only`,
`propose`, `auto`). Stale revisions return 409 and a proposal stays reviewable;
an ungranted attempt returns the denial reason, not a silent failure.

**Approval is live.** `propose` (the default) files a proposal; the Approvals
panel shows a line diff and the exact proposed Markdown before Approve is
enabled, and applying it is a revision-checked `store.update` bound to a
single-use review token. `auto` performs that same write immediately and leaves
a pre/post recovery checkpoint. `read-only` refuses with a named error. A rule
that widens a folder or agent beyond the workspace default must be filed as an
explicit grant, which is logged with principal, scope and timestamp. The only
remaining refusal is the diagnostic kill switch `AGENT_OS_DISABLE_APPROVAL=1`.
The residual POSIX window between the revision read and the rename publication
is documented in `domain/core/gate.ts` as a limit, not claimed as compare-and-swap.
The browser demo never writes real bytes and keeps its simulated decisions.

## Single user on a tailnet

`AGENT_OS_PASSWORD` turns on a signed, HttpOnly session cookie. With auth on,
the built app serves UI and API from one origin:

```sh
npm run build
NODE_ENV=production \
AGENT_OS_PASSWORD='choose-something-long' \
AGENT_OS_HOST=0.0.0.0 AGENT_OS_PORT=3001 \
AGENT_OS_ALLOWED_HOSTS='s25.your-tailnet.ts.net:3001' \
AGENT_OS_WORKSPACE="$HOME/X-canonical" \
npm start
```

- Without `AGENT_OS_PASSWORD`, `NODE_ENV=production` refuses to start.
- `AGENT_OS_ALLOWED_HOSTS` is the exact `host:port` allowlist for non-loopback
  requests; loopback always works.
- `AGENT_OS_ALLOWED_ORIGINS` is optional for a separate UI origin. Same-host
  origins and loopback dev origins are allowed by default.
- Cookies are signed with `AGENT_OS_SECRET` when set, otherwise derived from the
  password. Changing either invalidates existing cookies. Logout clears the
  browser cookie; the token itself is stateless, so rotate the secret to revoke
  an outstanding copy.
- TLS is the tailnet's job (`tailscale serve`); this app does not terminate TLS
  and never binds port 9119.

HTTPS, tailnet enrolment and phone setup are host-side steps, not something a
test in this repository can prove.

## Browser demo

`VITE_DATA_MODE=demo` (the Vercel preview) uses versioned browser storage and
never calls the API. It is labelled **DEMO** everywhere. Demo proposals,
sessions and grants are samples, never presented as provider truth. See
[docs/reference/vercel-preview.md](reference/vercel-preview.md).

## Verify

```sh
npm test        # API, ingestion adapters, policy, proposals, UI states (41 tests)
npm run build   # type-check, Vite build, server compile
```

Tests use disposable fixture vaults and synthetic SQLite transcripts. No private
notes, credentials or real transcripts.

## Implemented

- **Notes:** recursive tree with exclusions, path filter and content search,
  read/edit/preview, conflict-safe save, create/rename/trash/restore, and a
  one-click daily note (an ordinary note at the configured pattern).
- **Review:** recorded sessions by source, outcome badge, extracted summary,
  decisions, next actions, note references and tool activity; proposed Markdown
  with target + base revision; apply/reject/rebase; permission-denied state with
  an explicit grant action; source states and sync results.
- **Ingestion:** canonical Session → Turn → Item normaliser; Hermes REST,
  Hermes SQLite and Codex SQLite readers; incremental per-session cursor;
  dedupe by `source:session:lastItem`; tool rows summarised, never dumped.
- **References:** links follow `.obsidian/app.json` (`newLinkFormat`,
  `useMarkdownLinks`) and path-qualify duplicate basenames; non-file objects are
  plain stable ids (`session:…`) plus a `refs:` frontmatter entry on new notes.
- **Auth:** single-user signed cookie, password gate, host/origin allowlists.
- **Projects / Kanban / Work:** retained from the starter. Kanban tasks remain
  app-local fixtures, explicitly not Hermes Kanban.

## Deferred, seams kept

Runtime adapters (Hermes/Codex/Claude Code execution), in-app chat, Calendar,
Agents/Jobs screens, Kanban as primary, Projects expansion, attachments,
backlink graph, multi-tenancy, VPS host. Adapter seams remain
model/runtime/channel/ingestion; only ingestion ships.

## Limits

- Hermes cloud REST parameters are assumed from the inspected contract
  (`/api/sessions`, `/api/sessions/:id/messages`); the UI says unconfigured
  until credentials exist.
- Hermes turns without an explicit status are `unknown` unless assistant output
  exists. Codex status comes from `thread_turns`.
- No Markdown browser or attachment handling; preview is escaped text.
- Trash lives in app JSON — recovery convenience, not backup.
- Attachments, history/diffs, full Obsidian rendering, multi-writer locking and
  off-host backup are not implemented.
- Source stores are never modified. Do not point tests at real data.

## Architecture / continue coding

```text
src/components/notes/      Note editor, properties, tabs, preview, slash menu
src/components/calendar/   Month/week/day/agenda views, event editor, imports
src/components/kanban/     Task board and view switch
src/components/chat/       Agent chat and session list
src/components/shell/      Top bar, tab strip, command palette, login, shortcuts
src/components/workspace/  Workspace tree, note preview, file history, restore
src/components/settings/   Permissions, proposals, providers, recovery, repos, routes, import
src/components/tabs/       Page tab state and chooser
src/components/ui/         Reusable design-system widgets (registry inventory in docs/ui-component-audit.md)
src/client/api.ts                 Typed client; explicit demo selection, HTTP by default
src/client/demo.ts                Storage-injected browser samples (no fetch), schema v4
shared/types.ts            Shared DTOs incl. canonical ingestion and permissions
domain/app.ts              HTTP transport, auth/host/origin guards, one queue
domain/index.ts            Server entry point (starts HTTP server, history, clone jobs)
domain/core/store.ts       Sandboxed filesystem, search, daily note, recovery
domain/core/auth.ts        Single-user password and signed cookie
domain/core/policy.ts      Grants, effective permission, audit
domain/core/gate.ts        The single agent write chokepoint
domain/workspace/          Workspace record, files, links, history, recovery
domain/agents/             Agents, drivers, providers, credentials, sessions, proposals, MCP
domain/calendar/           Calendars, events, deadlines, ICS import, saved views
domain/tasks/              Tasks and work adapters
domain/repositories/       Repository clones and jobs
domain/ingest/             Normaliser, readers, extraction, cursors, source status
domain/import/             Hermes config import
domain/probe.ts            Read-only source probe (no message text)
domain/seed.ts             Development seed script
```

All UI and HTTP operations share the `Store` rules. Relative paths reject
traversal, hidden segments, backslashes, controls, absolute paths and non-`.md`
notes. Workspace symlinks are rejected and skipped; storage root symlinks are
checked on each request. JSON writes replace a temporary file; API operations
serialize in one server process. Origin/Host checks plus optional auth are not a
substitute for TLS or a hardened host.

Filesystem owner/admin must be trusted. A malicious local process can race
symlink checks or alter ancestor directories; this is not OS-level isolation. Do
not run multiple API instances against one directory. External edits are detected
at revision reads, but edits racing between check and replacement are not
coordinated. No fsync guarantee.

### Contributor rules

Keep changes in this repository, use test-first vertical slices, run tests/build
before handoff, preserve raw Markdown, and route future agents through the same
service layer. Never import private X or credentials, claim simulated
integrations are live, or present fixtures as provider truth.
