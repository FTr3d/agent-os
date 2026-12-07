# Local API

Base `/api`, JSON requests/results. Errors `{ "error": "message" }`. 400 validation, 403 unsafe Origin/Host, 404 missing, 409 revision/collision, 413 payload >1 MiB, 415 non-JSON mutation. No authentication: local only. No CORS support. Dates are ISO strings. Shared DTOs live in `shared/types.ts`.

| Method | Path                  | Body / response                                             |
| ------ | --------------------- | ----------------------------------------------------------- |
| GET    | /health               | local-only, Hermes disconnected                             |
| GET    | /files                | recursive `{path,kind}` entries                             |
| POST   | /folders              | `{path}` relative directory; parent must exist              |
| POST   | /files                | `{path,content}` → note; creates parents                    |
| GET    | /file?path=encoded    | note `{path,content,revision}`                              |
| PUT    | /file                 | `{path,content,revision}` → reread note                     |
| POST   | /rename               | `{path,to,revision}` → destination note; refuses collisions |
| GET    | /trash                | recovery records including content                          |
| POST   | /trash                | `{path,revision}` → record with opaque `id`                 |
| POST   | /restore              | `{id,to?}` → note; default original path                    |
| GET    | /tasks                | fixture tasks                                               |
| POST   | /tasks                | `{title,brief?}` → Inbox task                               |
| PATCH  | /tasks/:id            | `{revision,title?,brief?,status?,outcome?}` → task          |
| POST   | /tasks/:id/simulate   | `{revision}` → `{taskId,title,brief,output,simulated:true}` |
| GET    | /projects             | projects with links, timestamps and archive state           |
| POST   | /projects             | `{title,outcome?,status?,taskIds?,notePaths?}` → project    |
| PUT    | /projects/:id         | `{revision,title?,outcome?,status?,taskIds?,notePaths?}`    |
| POST   | /projects/:id/tasks   | `{title,brief?,revision}` → `{project,task}`; links task    |
| POST   | /projects/:id/notes   | `{path,content?,revision}` → `{project,note}`; links note   |
| POST   | /projects/:id/archive | `{revision}` → project with `archivedAt`                    |
| POST   | /projects/:id/restore | `{revision}` → project with `archivedAt: null`              |
| DELETE | /projects/:id         | `{id}`; only after archive; tasks and notes untouched       |

Task transitions: Inbox ↔ Ready ↔ Doing → Done; Done → Ready for reopening. Same-state edits permitted. Non-Inbox needs nonempty brief; Done needs nonempty outcome. `doing` is the wire name for In progress. Simulation only accepts Ready/Doing. Rejected writes leave state unchanged. Unknown keys are ignored; no real agent execution or arbitrary filesystem endpoint exists.

Projects: statuses `planned` → `active` ↔ `paused` → `completed`; any transition is permitted, but Completed requires a nonempty outcome. `taskIds`/`notePaths` are trimmed, deduplicated references (max 200 each) and are deliberately not existence-checked, so renamed/trashed targets surface as stale references. Every write bumps a numeric `revision` and `updatedAt`; stale writes return 409. `POST .../tasks` creates an Inbox task and appends it in one request (the task keeps its own revision); `POST .../notes` creates an empty Markdown note and links it. Archive is reversible and hides the project from the default UI; permanent DELETE is rejected with 400 until the project is archived. Never cascades into tasks or notes. Projects created before timestamps existed are normalized on read.
