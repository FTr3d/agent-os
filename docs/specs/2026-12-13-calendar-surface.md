# Calendar as a Kanban view — design

Status: **specified, not implemented.** Branch `calendar` (off `develop`), 2026-12-13.

## What it is

A Calendar view inside the existing **Kanban** surface. No fifth top-level tab, and the surface label stays Kanban. Board, Calendar and List are views of the same surface. Events are first-class records; tasks stay tasks; the view composes both. Tasks with `dueAt` appear as generated deadline rows; events appear as blocks.

## Settled decisions

| Decision        | Choice                                                                                                                                    |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Data shape      | Separate `Task` and `Event` records. No single `items` table.                                                                             |
| Navigation      | Board / Calendar / List switch inside Kanban. Deep link `?surface=Kanban&view=calendar`. No fifth tab.                                    |
| View primitive  | Built for the Kanban surface only; registry seam for other surfaces later.                                                                |
| Sync            | ICS file/link import only. Google, Microsoft Graph and CalDAV are deferred.                                                               |
| Recurrence      | Full RRULE with exceptions; visual builder plus raw RRULE; series edits: this / this and future / all.                                    |
| Projects        | None. The newest branch deleted Projects; events link tasks and notes only.                                                               |
| Task scheduling | `dueAt` only. Planned work blocks are linked events, not a second schedule.                                                               |
| Deadline rows   | Real events in a system **Deadlines** calendar, generated from `dueAt`; mapping configurable, default end + 30 min; done tasks hide rows. |
| Meeting notes   | Created from an event, one note per occurrence.                                                                                           |
| Agent           | Read-only calendar tools; no writes this build.                                                                                           |
| Reminders       | None. No delivery channel.                                                                                                                |
| First run       | Empty calendar with an import CTA; no demo seed.                                                                                          |

## Data model

Existing `Task` gains:

- `due_at: string | null` — `YYYY-MM-DD` when all-day, or ISO datetime with offset.
- `due_all_day: boolean`.

New records, stored through the existing server `Store` JSON pattern:

```
Calendar {
  id, name, color, kind: "local" | "imported" | "deadline",
  revision,
  read_only: boolean,
  settings: { deadlinePosition: "end" | "start", deadlineMinutes: 15 | 30 | 60 }
}

Event {
  id, calendar_id, uid,
  title, description, location,
  starts_at, ends_at, all_day, timezone,
  rrule, exdates[], rdates[], recurrence_id,
  status, source, etag, revision,
  task_id | null, note_path | null,
  created_at, updated_at
}

View {
  id, surface: "Kanban", name,
  layout: "month" | "week" | "day" | "agenda",
  config: { calendars[], types[], search, hours, linkedOnly, density },
  version, created_at, updated_at
}

ViewVersion { view_id, version, config, created_at }
```

`View.layout` names the Calendar renderer layout. Saved views are Calendar-only in v1, so the surface-level Board / Calendar / List choice is not a View field. Version snapshots include the view's `name`, `layout` and `config`.

`Event` links to at most one task and one note. No `project_id`, no people. The prototype's project filter and project colour are dropped.

## API

- `GET/POST /api/calendars`, `PATCH/DELETE /api/calendars/:id`
- `GET /api/events?from&to&calendar&type&q`, `POST/PATCH/DELETE /api/events/:id`
- `POST /api/events/:id/exception` — this occurrence
- `POST /api/events/:id/split` — this and future
- `POST /api/tasks/:id/due` — one write path for `dueAt` and the deadline row
- `POST /api/calendars/import` — file or URL; returns a read-only calendar
- `GET/POST /api/views`, `PATCH /api/views/:id`, `GET /api/views/:id/versions`

Every mutation carries a revision or ETag; a stale write returns 409. Imported calendars reject remote-field writes and event deletion — the only writes they accept are the local task/note link fields on update. Deadline rows accept only the date/time write path.

## UI

- Kanban header gets a three-way view switch: **Board**, **Calendar**, **List**.
- **Board**: unchanged task columns.
- **Calendar**: Month, Week, Day, Agenda. Shows events plus generated deadline rows. Task plan blocks are ordinary events linked to tasks.
- **List**: tasks sorted by `dueAt`, with status chips; no events.
- **View builder** (Calendar only this build): calendars, event types, search, working hours, linked-only, density, layout.
- **View versions**: immutable config snapshots, per-field diff, restore creates a new version.
- **Event types**: six built-ins plus custom types with glyph and default duration; types are filter values.
- **Templates**: 1:1, Deep work, Weekly review, School run, Workout.
- **ICS import**: file or URL; provider help text stays; imported events are read-only — remote fields and deletion are refused — and de-duplicated by `UID`.
- **Empty state**: “Import a calendar” plus “Create an event”; no seeded events.

Board and List keep their fixed layouts and are not View-backed in v1; filters and versions are Calendar-only until the registry is generalised.

## Deadline contract

- One generated event per task with `dueAt`, in the system **Deadlines** calendar.
- `dueAt` maps to the **end** of the block by default; the Deadlines calendar can switch to start and choose 15/30/60 minutes.
- Date-only `dueAt` renders as an all-day row; a set time renders as a timed row.
- Editing the row's date/time calls `POST /api/tasks/:id/due`; title and calendar are fixed. There is no second write path.
- Deleting the row asks, then clears `dueAt`.
- A task moved to `done` hides its deadline row; `dueAt` is kept.
- The Deadlines calendar is toggleable, never importable, and accepts no manual events.

## Recurrence

- Store the RRULE string plus `EXDATE`/`RDATE` arrays and `RECURRENCE-ID` exceptions.
- Expand in the event's IANA timezone; preserve wall-clock time across DST.
- Editor: visual daily/weekly/monthly/yearly, interval, weekdays, count/until; raw RRULE in an “Advanced” field for `BYSETPOS`, `BYMONTHDAY`, `BYMONTH`, `RDATE`.
- Series edits:
  - **This event** — exception with `RECURRENCE-ID`; original occurrence excluded.
  - **This and future** — split at the occurrence; new UID for the tail; original series gets `UNTIL` before the split.
  - **All** — edit the master.
- Server validates the RRULE before saving; invalid rules are rejected with the failing token.
- A vetted RRULE library is added for expansion. The prototype's hand-rolled expander is not the production engine.

## Meeting notes

- Explicit **Create meeting note** action in the event editor.
- Path: `Meetings/YYYY-MM-DD Title.md`; illegal filename characters sanitised; collisions get ` 2`.
- Frontmatter: `type: meeting`, `event_id`, `event_uid`, `occurrence_start`, `start`, `end`, `calendar`.
- `event_id` is a plain property, never a `[[wikilink]]`; Obsidian never renders a broken link.
- The event stores `note_path`.
- One note per occurrence. A recurring event links each occurrence separately.
- Deleting an event keeps the note and clears `event_id`; a missing note clears `note_path` on next open and is never recreated automatically.
- Imported events may carry a local note link; remote event fields stay read-only.

## Agent parity

Read-only tools: `calendar.list_events(range)`, `calendar.get_event(id)`, `calendar.free_busy(range)`. No create, update or delete. The UI equivalents are the Calendar views, the event editor and the agenda. Write tools and the approval queue land with the agent-rules slice.

## Out of scope

Google/Microsoft/CalDAV live sync, invitations and attendees, sharing, reminders and notifications, native mobile, Projects, people, plan scenarios, per-type custom fields, CalDAV server, write-back into imported feeds.

## Build order

| Slice                                           | Estimate   |
| ----------------------------------------------- | ---------- |
| 1. Schema, store and API                        | 3 days     |
| 2. View primitive and Kanban switch             | 2-3 days   |
| 3. Calendar renderers: month, week, day, agenda | 4-5 days   |
| 4. View builder and versions                    | 3-4 days   |
| 5. Event types and templates                    | 2-3 days   |
| 6. ICS file/URL import                          | 2-3 days   |
| 7. RRULE engine, editor and series edits        | 10-15 days |
| 8. Meeting notes                                | 2-3 days   |
| 9. Deadline rows and `dueAt`                    | 2-3 days   |
| 10. Agent read tools                            | 2 days     |
| 11. Tests, a11y, e2e                            | 4-5 days   |

Total: 36-49 dev days. RRULE is the longest pole; it ships first inside the slice so the renderers can rely on it.

## Acceptance

- Board and List behave as before; Calendar opens from the view switch and restores from a deep link.
- ICS file and URL import create read-only calendars; re-import updates by `UID`; no write-back.
- Full RRULE displays, creates, splits and restores; DST spring/fall, month-end and `BYSETPOS` fixtures pass.
- Deadline rows track `dueAt` in both directions through the one write path; done tasks hide; delete clears.
- Meeting notes open in Obsidian with valid frontmatter and no broken links; deleting the event keeps the note.
- View versions diff and restore; types and templates apply.
- Agent read tools return the same data the UI shows; no write tools exist.
- No console errors; keyboard and screen-reader pass; no demo seed.

Nothing is implemented yet. This document is the build baseline.
