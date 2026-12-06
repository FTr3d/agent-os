# Local API

Base `/api`, JSON requests/results. Errors `{ "error": "message" }`. 400 validation, 403 unsafe Origin/Host, 404 missing, 409 revision/collision, 413 payload >1 MiB, 415 non-JSON mutation. No authentication: local only. No CORS support. Dates are ISO strings. Shared DTOs live in `shared/types.ts`.

| Method | Path                | Body / response                                             |
| ------ | ------------------- | ----------------------------------------------------------- |
| GET    | /health             | local-only, Hermes disconnected                             |
| GET    | /files              | recursive `{path,kind}` entries                             |
| POST   | /folders            | `{path}` relative directory; parent must exist              |
| POST   | /files              | `{path,content}` → note; creates parents                    |
| GET    | /file?path=encoded  | note `{path,content,revision}`                              |
| PUT    | /file               | `{path,content,revision}` → reread note                     |
| POST   | /rename             | `{path,to,revision}` → destination note; refuses collisions |
| GET    | /trash              | recovery records including content                          |
| POST   | /trash              | `{path,revision}` → record with opaque `id`                 |
| POST   | /restore            | `{id,to?}` → note; default original path                    |
| GET    | /tasks              | fixture tasks                                               |
| POST   | /tasks              | `{title,brief?}` → Inbox task                               |
| PATCH  | /tasks/:id          | `{revision,title?,brief?,status?,outcome?}` → task          |
| POST   | /tasks/:id/simulate | `{revision}` → `{taskId,title,brief,output,simulated:true}` |

Task transitions: Inbox ↔ Ready ↔ Doing → Done; Done → Ready for reopening. Same-state edits permitted. Non-Inbox needs nonempty brief; Done needs nonempty outcome. `doing` is the wire name for In progress. Simulation only accepts Ready/Doing. Rejected writes leave state unchanged. Unknown keys are ignored; no real agent execution or arbitrary filesystem endpoint exists.
