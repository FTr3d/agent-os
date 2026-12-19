# Agents

Status: direction is set; a deeper talk on agents and terminals comes later
(OQ-25).

## Scope

- **Bring your own harness.** A user can connect any agent they choose. Hermes
  is one optional connectable agent, not the backend.
- **Bring your own model and credentials.** Model choice belongs to the user.
  Credentials stay out of notes and out of the repo.
- **User-defined agent roles.** Users define what each agent role is for
  (OQ-24).
- **Shared workspace abilities within permissions.** Agents can use the user's
  workspace abilities only as far as [Permissions](../Permissions/Permissions.md)
  allow.
- **Chat and sessions.** Chat is where users talk to agents. Session history is
  part of this domain; the `Sessions` tab stays in the app code. The old
  ingestion contract is a current implementation fact with open confirmations.
- **Terminals.** The Chat empty-state chooser already shows
  "Terminal — not yet". The owner wants a deeper talk on agents and terminals
  later.

## Research references

- [Agent Runtime Landscape](Agent%20Runtime%20Landscape.md) — what a backend can
  call to run an agent turn, and who owns the transcript.
- [Chat UI UX Patterns](Chat%20UI%20UX%20Patterns.md) — layout, composer,
  history and configuration patterns in current chat products.

These are research briefs, moved as is. They are not decisions.

## What exists today (v0.0.2)

| Area                             | What exists                                                                                                                                                            | State                                                                                                             |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Chat surface                     | Thread area, composer with agent chip and model chip, send button, error and "working" cards.                                                                          | Implemented in code and tests (`tests/agents/chat-ui.test.tsx`). Per the brief, Chat is an idea-holding skeleton. |
| Agent configs                    | `GET/POST/PATCH/DELETE /agents`; drivers are `openai-compatible`, `hermes-cloud`, `hermes-local`; keys come from the environment only; `/agents/keys` shows set/unset. | Implemented in code and tests.                                                                                    |
| Chat sessions                    | `/chat/sessions` with turns; a session is bound to one driver; deleted sessions go to trash. Stored in `data/state/`.                                                  | Implemented in code and tests.                                                                                    |
| Harness support                  | Three drivers today; Hermes is wired as the remote runtime in the old code.                                                                                            | Current implementation fact. Conflicts with "Hermes is optional"; Open (OQ-22).                                   |
| User-defined agent roles         | None.                                                                                                                                                                  | Idea (OQ-24)                                                                                                      |
| Terminals                        | The chooser shows "Terminal — not yet".                                                                                                                                | Idea (OQ-25)                                                                                                      |
| MCP client                       | `domain/agents/mcp-client.ts` and `mcp-connections.ts` probe MCP servers over HTTP/SSE and list tools. API routes exist (`/mcp-connections`). No UI uses it.           | Backend implemented, tests exist (`tests/agents/mcp-client.test.ts`); UI-only gap: no UI.                         |
| Approvals utility                | Agent-write tiers, rules, proposal review with a line diff, apply/reject/rebase.                                                                                       | Implemented in code and tests.                                                                                    |
| Agent permissions and grants     | Grants and agent policy per workspace.                                                                                                                                 | Implemented in code and tests. Model will change with multiuser roles (OQ-07).                                    |
| Session history ingestion        | Read-only sources `hermes-cloud`, `hermes-local`, `codex`; proposals from session digests.                                                                             | Implemented in code and tests; open confirmations in [Ingestion Contract](../Workspace/Ingestion%20Contract.md).  |
| `Sessions` tab in the Notes rail | `src/components/chat/SessionsList.tsx`.                                                                                                                                | Implemented; stays in app code.                                                                                   |

## Open questions

- **OQ-07** Agent tiers and grants under multiuser roles.
- **OQ-22** Which harnesses first, and how does a user connect one?
- **OQ-23** How do users bring models and credentials?
- **OQ-24** What is a user-defined agent role?
- **OQ-25** What are terminals, and how deep is the agents/terminal talk?
- **OQ-26** How does MCP fit?
- **OQ-27** Is session history app-owned, imported, or both?

## Later decision for this domain

Reuse or replace the current Chat surface, drivers, session store and approval
policy. Not decided.

## Flows

Recurring flows will live here after the deeper agents and terminals talk.

## Links

- [Feature Research](Feature%20Research.md) — researched feature catalogue.
