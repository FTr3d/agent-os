# Workspace

Status: current utilities exist; multiuser workspace scope is **open** under
[Permissions](../Permissions/Permissions.md).

## Scope

A workspace is the user's place in Agent OS:

- A **folder** on disk (or later, a folder the hosted service can reach) with
  plain Markdown notes and other files.
- **Files**: tree, search, create, rename, trash and restore, history.
- **Utilities** in the workspace menu: Approvals, Permissions, Recovery,
  Repositories, Providers, Routes, Import Hermes config, and sessions.
- **App API and session ingestion** are documented here.
- Agent policy and auth are documented here today; both are flagged **open**
  because multiuser roles will change them.

## What exists today (v0.0.2)

| Area                       | What exists                                                                                                                                                                 | State                                                                                               |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Workspace record and files | `/api/workspace`, `/api/files`, `/api/file`, `/api/folders`, `/api/rename`, `/api/trash`, `/api/restore`, `/api/search`, `/api/daily`. Plain `.md` files are authoritative. | Implemented in code and tests.                                                                      |
| File history               | Snapshots, diffs, restore preview.                                                                                                                                          | Implemented; tests exist.                                                                           |
| Auth                       | Single-user password gate.                                                                                                                                                  | Current implementation fact. Marked **open** in [API.md](API.md).                                   |
| Agent policy               | Per-workspace write tiers and rules.                                                                                                                                        | Current implementation fact. Marked **open** in [API.md](API.md).                                   |
| Repositories               | Clone or register a workspace folder from the Repositories utility.                                                                                                         | Implemented in code; tests exist.                                                                   |
| Providers                  | Provider panel in the workspace menu.                                                                                                                                       | Implemented in code.                                                                                |
| Routes                     | Routes panel in the workspace menu.                                                                                                                                         | Implemented in code.                                                                                |
| Recovery                   | Recovery settings panel; trash and restore.                                                                                                                                 | Implemented in code and tests.                                                                      |
| Import Hermes config       | Imports Hermes configuration into providers and MCP connections.                                                                                                            | Implemented in code and tests (`import-hermes.test.ts`).                                            |
| Sessions ingestion         | Read-only session sources and proposals.                                                                                                                                    | Implemented in code and tests; open confirmations in [Ingestion Contract](Ingestion%20Contract.md). |
| Workspace folder allowlist | New workspace registrations, import sources and export destinations must sit inside the data directory or `AGENT_OS_ALLOWED_ROOTS`.                                         | Implemented; described in [Guides/Verification.md](../../Guides/Verification.md).                   |
| Multiuser workspaces       | None.                                                                                                                                                                       | Idea (see [Permissions](../Permissions/Permissions.md))                                             |

## Docs in this folder

- [API.md](API.md) — factual `/api` table. Auth and per-workspace agent policy
  are flagged open and link to Permissions.
- [Ingestion Contract.md](Ingestion%20Contract.md) — session history contract
  and its open confirmations.

## Open questions

- **OQ-06** What replaces the single password gate?
- **OQ-07** Agent tiers and grants under multiuser roles.
- **OQ-28** What is the workspace/folder ownership model on hosted SaaS?
- **OQ-32** Which architecture and tooling choices from earlier agents stay?

## Later decision for this domain

Reuse or replace the file store, utilities and allowlist rules. Not decided.

## Flows

Recurring flows will live here. Current flow facts are in the API table.
