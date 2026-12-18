# API

> Auth and per-workspace agent policy **will change** with multiuser roles. The
> auth and policy paragraphs below are current v0.0.2 implementation facts and
> are **open**, not settled. See [Domains/Permissions/Permissions.md](../Permissions/Permissions.md)
> and [Open-Questions.md](../../Open-Questions.md) (OQ-06, OQ-07).

Base `/api`, JSON requests/results. Errors `{ "error": "message" }`. 400 validation, 401 unauthenticated (when `AGENT_OS_PASSWORD` is set), 403 unsafe Origin/Host or denied write, 404 missing, 409 revision/collision or proposal conflict, 413 payload >1 MiB, 415 non-JSON mutation. No CORS by default. Dates are ISO strings. Shared DTOs live in `shared/types.ts`.

Proposal decisions are live and policy-checked. `apply` is a normal
revision-checked write gated by the agent's grants; `approve` consumes the
single-use review token issued by `review`. A missing grant returns 403
`code:"denied"`, a stale target or changed/replayed token returns 409
`code:"conflict"` or `code:"review"`. The only refusal that is not about policy
is the diagnostic kill switch: with `AGENT_OS_DISABLE_APPROVAL=1`, `apply` and
`approve` return 403 `code:"approval-disabled"` and write nothing.

**Open (current implementation fact).** Agent write authority is a tier —
`read-only`, `propose` (default) or `auto` — set per workspace and narrowed or
(explicitly, logged) widened per agent or per glob/note path. See
`GET/PUT /agent-policy` below. This is set per workspace with one trusted
user in mind. Multiuser roles and per-note permissions will change it; do not
treat the default tier as settled (OQ-07).

**Open (current implementation fact).** Auth is single-user:
`AGENT_OS_PASSWORD` enables `/session`, `/login`, `/logout`; every other `/api`
call needs the signed cookie. `/health`, `/session`, `/login` and `/logout` stay
public. Without the variable the server is loopback-dev only and
`NODE_ENV=production` refuses to start. Multiuser accounts will replace this
(OQ-06).

| Method | Path                           | Body / response                                                                           |
| ------ | ------------------------------ | ----------------------------------------------------------------------------------------- |
| GET    | /health                        | status, mode, Hermes state, whether auth is on                                            |
| GET    | /session                       | `{required,authenticated,user}`                                                           |
| POST   | /login                         | `{password}` → session cookie; 401 on wrong password                                      |
| POST   | /logout                        | clears the cookie                                                                         |
| GET    | /workspace                     | workspace record + today's `dailyPath`                                                    |
| GET    | /search?q=                     | content matches `{path,line,snippet}` (max 40)                                            |
| POST   | /daily                         | opens or creates the daily note; ordinary `.md`                                           |
| GET    | /files                         | recursive `{path,kind}` entries                                                           |
| POST   | /folders                       | `{path}` relative directory; parent must exist                                            |
| POST   | /files                         | `{path,content}` → note; creates parents                                                  |
| GET    | /file?path=encoded             | note `{path,content,revision}`                                                            |
| PUT    | /file                          | `{path,content,revision}` → reread note                                                   |
| POST   | /rename                        | `{path,to,revision}` → destination note; refuses collisions                               |
| GET    | /trash                         | recovery records including content                                                        |
| POST   | /trash                         | `{path,revision}` → record with opaque `id`                                               |
| POST   | /restore                       | `{id,to?}` → note; default original path                                                  |
| GET    | /tasks                         | fixture tasks                                                                             |
| POST   | /tasks                         | `{title,brief?}` → Inbox task                                                             |
| PATCH  | /tasks/:id                     | `{revision,title?,brief?,status?,outcome?}` → task                                        |
| POST   | /tasks/:id/simulate            | `{revision}` → `{taskId,title,brief,output,simulated:true}`                               |
| GET    | /projects                      | projects with links, timestamps and archive state                                         |
| POST   | /projects                      | `{title,outcome?,status?,taskIds?,notePaths?}` → project                                  |
| PUT    | /projects/:id                  | `{revision,title?,outcome?,status?,taskIds?,notePaths?}`                                  |
| POST   | /projects/:id/tasks            | `{title,brief?,revision}` → `{project,task}`; links task                                  |
| POST   | /projects/:id/notes            | `{path,content?,revision}` → `{project,note}`; links note                                 |
| POST   | /projects/:id/archive          | `{revision}` → project with `archivedAt`                                                  |
| POST   | /projects/:id/restore          | `{revision}` → project with `archivedAt: null`                                            |
| DELETE | /projects/:id                  | `{id}`; only after archive; tasks and notes untouched                                     |
| GET    | /agents                        | agent configs (name, driver, model, endpoint, prompt, tools)                              |
| POST   | /agents                        | `{name,driver,model,baseUrl,systemPrompt,playbook,tools}` → agent                         |
| PATCH  | /agents/:id                    | partial agent fields → agent; id/timestamps not patchable                                 |
| DELETE | /agents/:id?force=1            | `{id}`; 409 `agent-in-use` while sessions reference it                                    |
| GET    | /agents/keys                   | `[{driver,env,set}]`; set/unset booleans only, never values                               |
| GET    | /chat/sessions                 | chat sessions, most recently active first                                                 |
| POST   | /chat/sessions                 | `{agentId}` → session bound to the agent's current driver                                 |
| GET    | /chat/sessions/:id             | `{session,messages}` with the full transcript                                             |
| PATCH  | /chat/sessions/:id             | `{title}` → renamed session                                                               |
| DELETE | /chat/sessions/:id             | `{id}`; session and transcript move to trash                                              |
| POST   | /chat/sessions/:id/turns       | `{message,clientTurnId}` → `{messages:[userMsg,assistantMsg]}`                            |
| GET    | /sources                       | per-source state, detail, last sync, counts                                               |
| POST   | /sync                          | `{source}` → `[SyncResult]`; `all` syncs every source                                     |
| GET    | /sessions?source=              | session metadata only (no items or text)                                                  |
| GET    | /sessions/:id                  | `{session,proposal}`; 404 before any sync                                                 |
| GET    | /proposals?status=             | proposals with digest and proposed Markdown                                               |
| POST   | /proposals/:id/review          | fresh comparison + short-lived single-use `reviewToken`                                   |
| POST   | /proposals/:id/apply           | policy-checked write; 403 `denied` / 409 `conflict`                                       |
| POST   | /proposals/:id/approve         | consumes the reviewed token; 409 on replay/stale target                                   |
| POST   | /proposals/:id/reject          | marks rejected; applied proposals cannot be rejected                                      |
| POST   | /proposals/:id/rebase          | re-reads the target revision and returns to pending                                       |
| GET    | /agent-policy                  | `{workspaceId,defaultTier,rules}` for this workspace                                      |
| PUT    | /agent-policy                  | `{defaultTier}` → policy; 409 `tier-default-blocked` if it would widen an unlabelled rule |
| POST   | /agent-policy/rules            | `{principal?,scope?,tier,grant?,note?}` → rule; 400 `tier-widen-requires-grant`           |
| POST   | /agent-policy/rules/:id/revoke | sets `revokedAt`; history kept                                                            |
| GET    | /grants                        | grants including revoked ones                                                             |
| POST   | /grants                        | `{principal,scope,verbs,note?}` → grant                                                   |
| POST   | /grants/:id/revoke             | sets `revokedAt`; history kept                                                            |
| GET    | /audit?limit=                  | newest-first write and decision audit entries                                             |
| GET    | /permissions                   | `?principal&path&verb&sessionId` → effective permission                                   |

Task transitions: Inbox ↔ Ready ↔ Doing → Done; Done → Ready for reopening. Same-state edits permitted. Non-Inbox needs nonempty brief; Done needs nonempty outcome. `doing` is the wire name for In progress. Simulation only accepts Ready/Doing. Rejected writes leave state unchanged. Unknown keys are ignored; no real agent execution or arbitrary filesystem endpoint exists.

Projects: statuses `planned` → `active` ↔ `paused` → `completed`; any transition is permitted, but Completed requires a nonempty outcome. `taskIds`/`notePaths` are trimmed, deduplicated references (max 200 each) and are deliberately not existence-checked, so renamed/trashed targets surface as stale references. Every write bumps a numeric `revision` and `updatedAt`; stale writes return 409. `POST .../tasks` creates an Inbox task and appends it in one request (the task keeps its own revision); `POST .../notes` creates an empty Markdown note and links it. Archive is reversible and hides the project from the default UI; permanent DELETE is rejected with 400 until the project is archived. Never cascades into tasks or notes. Projects created before timestamps existed are normalized on read.

Agents and chat: drivers are `openai-compatible`, `hermes-cloud`, `hermes-local`; credentials (`OPENAI_API_KEY`, `HERMES_TOKEN`) come from the environment only and `/agents/keys` reports set/unset booleans. Each chat session is driver-bound: a turn whose session and agent drivers disagree returns 409 `code:"driver-drift"`. `clientTurnId` is required (400 without it) and idempotent — a duplicate returns the stored user/assistant pair without running the driver again. `DELETE /agents/:id` refuses with 409 `code:"agent-in-use"` while chat sessions reference the agent; `?force=1` trashes those sessions first, then removes the agent. Removed chat sessions (including forced agent deletes) enter the trash as `chat-session` records, never hard-deleted.
