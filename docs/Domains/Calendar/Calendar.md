# Calendar

Status: exists inside the v0.0.2 Kanban surface; its place in the new product
is **open**. It needs a UX pass.

## Scope

- Show events in month, week, day and agenda layouts.
- Let users create events in a writable local calendar, with event types and
  repeat rules.
- Import a read-only `.ics` file or feed URL as a snapshot calendar.
- Show task deadlines as generated rows.
- Open questions: OQ-19 (place in the product), OQ-20 (live sync), OQ-21
  (deadlines). See [Open-Questions](../../Open-Questions.md).

Do not invent features beyond these. The owner has not set a new Calendar
scope beyond "Calendar needs a UX pass".

## What exists today (v0.0.2)

The Calendar is a view inside the Kanban surface (`TaskBoard.tsx`). There is no
separate Calendar surface or screen yet. See
[Screens/Calendar/Calendar.md](../../Screens/Calendar/Calendar.md).

| Area                               | What exists                                                                                                 | State                                                               |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Layouts                            | Month, Week, Day, Agenda over one events API.                                                               | Implemented in code and tests (`tests/calendar/`). Needs a UX pass. |
| Recurrence                         | Full RFC expansion; edits for this / this and future / all series.                                          | Implemented in code and tests.                                      |
| Saved calendar views               | Saved view builder with immutable versions and history.                                                     | Implemented in code and tests.                                      |
| Event types                        | Built-in and custom event types with glyph, colour and duration.                                            | Implemented in code and tests.                                      |
| ICS import                         | `.ics` file or URL becomes a read-only snapshot calendar (`RO` badge).                                      | Implemented in code and tests.                                      |
| Deadlines                          | Task due dates appear as generated Deadline rows with a due editor; first due can be set from a board card. | Implemented in code and tests.                                      |
| Live Google Calendar / CalDAV sync | None.                                                                                                       | Idea (deferred, [Deferrals](../../Deferrals.md))                    |
| Reminders / notifications          | None.                                                                                                       | Idea (deferred)                                                     |
| Sharing / publish                  | None.                                                                                                       | Idea (deferred)                                                     |
| Meeting notes from an event        | None.                                                                                                       | Idea (deferred)                                                     |

## Later decision for this domain

Reuse or replace the calendar components and events API. Not decided.

## Flows

Recurring flows for Calendar will live here once the UX pass is planned.

## Links

- [Feature Research](Feature%20Research.md) — researched feature catalogue.
- [Screens/Kanban.md](../../Screens/Kanban.md) — current calendar rows and
  selectors.
- [Deferrals](../../Deferrals.md) — calendar deferrals table.
- [Domains/Workspace/API.md](../Workspace/API.md) — API table.
