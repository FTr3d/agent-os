# Calendar journey

Status: **Open item**. No Calendar journey is approved or written yet. This doc
keeps the facts that exist and the questions that block the journey.

## Facts today (v0.0.2)

- Calendar is a view inside the Kanban surface. There is no separate Calendar
  screen (see [Screens/Kanban.md](../../Screens/Kanban.md)).
- Four layouts exist: Month, Week, Day and Agenda over one events API.
- A user can create a local calendar and events, set event types and repeat
  rules, import a read-only `.ics` file or URL, and edit task deadlines from
  generated rows.
- These are implemented in code and tests, and the owner asked for a Calendar
  UX pass.

## Open items

- Does Calendar become its own screen/surface, a view type, or part of Views?
  (OQ-19)
- The scope of the Calendar UX pass is open.
- How deadlines tie to views and tasks is open (OQ-21).
- Live Google Calendar / CalDAV sync is open (OQ-20).
- No Calendar mockup exists.
- Do not write steps here until the owner sets the scope.
