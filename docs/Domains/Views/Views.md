# Views

Status: direction is set, model is **open**.

## Scope

- A **view** shows workspace data in a chosen layout. Example: a Kanban view.
- Views grow into the main stage. Content from any connected tool becomes a
  surface the user shapes. The user should never need to switch to the source
  app. See [Domains/Connections/Connections.md](../Connections/Connections.md).
- There is **no hardcoded Task Board**. Views let users create one, such as a
  Kanban view, or a list, table or gallery view.
- Views and Calendar both need UX passes.
- Views must sit on the workspace files and notes. The old deferred database
  views constraint still applies as a seed: views serve **raw Markdown as the
  substrate** — data comes from frontmatter properties, not a side store.
- The view primitive and its data model are open (OQ-16, OQ-17). See
  [Open-Questions](../../Open-Questions.md).

## What exists today (v0.0.2)

v0.0.2 is the opposite of the direction: it has one hardcoded surface called
Kanban.

| Area                      | What exists                                                                                                                 | State                                                                           |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Kanban surface            | A hardcoded board with a view switch: Board, Calendar, List. The active view is in the URL as `view=board\|calendar\|list`. | Implemented; UI-only skeleton per the brief. Board and List read fixture tasks. |
| Tasks API                 | `/api/tasks` fixture tasks with Inbox → Ready → Doing → Done. No real agent execution. No task delete route.                | Implemented in code and tests.                                                  |
| Board view                | Four status columns, cards, task form as the detail pane.                                                                   | Implemented in code; tests exist. Needs a UX pass.                              |
| List view                 | Rows sorted by due date.                                                                                                    | Implemented, read-only; needs a UX pass.                                        |
| Calendar view             | Lives inside this surface in v0.0.2. See [Domains/Calendar/Calendar.md](../Calendar/Calendar.md).                           | Implemented in code and tests. Needs a UX pass.                                 |
| User-created views        | None.                                                                                                                       | Idea                                                                            |
| Database views over notes | None. Deferred in [Deferrals](../../Deferrals.md) §3.                                                                       | Idea (reopened by this direction)                                               |

## Open questions

- **OQ-16** What is a view? Saved query, saved layout, or workspace object?
- **OQ-17** What can views be built over?
- **OQ-18** Do tasks survive as a separate model, or become notes with
  properties?
- **OQ-19** Where does Calendar sit relative to Views?

## Later decision for this domain

Reuse or replace `TaskBoard.tsx`, `TaskList.tsx` and the tasks API. Not decided.

## Flows

No flows are written yet. They wait for the view model.

## Links

- [Feature Research](Feature%20Research.md) — researched feature catalogue.
- [Screens/Kanban.md](../../Screens/Kanban.md) — the v0.0.2 screen map.
- [Deferrals](../../Deferrals.md) §3 and §9 — database and board views.
- [Domains/Workspace/API.md](../Workspace/API.md) — task routes.
