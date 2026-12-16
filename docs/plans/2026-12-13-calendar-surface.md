# Calendar as a Kanban view — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Add a first-class Calendar view to the Kanban surface, backed by a server event store, with ICS import, full RRULE, event types and templates, view versions, generated task deadlines, per-occurrence meeting notes, and read-only agent tools.

**Architecture:** Two records, `Task` and `Event`, composed by a view layer. The Kanban surface gains Board / Calendar / List views behind one URL parameter; no fifth top-level surface. Events live in the existing JSON `Store`; notes stay files. Every mutation is revision-checked. CI is the only test gate.

**Tech Stack:** TypeScript, React 19 + Vite, Express 5, the existing `Store` JSON persistence, Vitest + Playwright on GitHub Actions. One new dependency: `ical.js` for ICS parsing and RRULE expansion.

**Spec:** [2026-12-13-calendar-surface.md](../specs/2026-12-13-calendar-surface.md)

**Branch:** `calendar`, based on `develop`.

## Global Constraints

- **CI is the only test gate.** Do not run Vitest locally, not the full suite and not one file. `npx tsc --noEmit` is the only local check; run it before every push. Push the task branch and gate on the exact-SHA GitHub Actions run (`gh run list --branch calendar --commit <sha>`, then `gh run view <id> --json headSha,conclusion`). No green run for that SHA means the task is not verified.
- **No new dependencies except `ical.js`.** Use it for parsing and recurrence; do not hand-roll RRULE expansion and do not add a second recurrence library.
- **Every write is revision-checked.** Reuse the existing 409 conflict pattern; never add a write path that skips the revision or ETag.
- **Obsidian validity.** Notes created from events use plain YAML properties, never `[[event:…]]` or custom URIs. Frontmatter is `type`, `event_id`, `event_uid`, `occurrence_start`, `start`, `end`, `calendar`.
- **AI parity is a gate.** Every agent tool added here must have a UI equivalent performing the same read through the same API. This build adds read-only agent tools only; no agent write path, no approval queue.
- **No `Project` object and no people.** Events link `task_id` and `note_path` only. Do not reintroduce the deleted Projects surface or its colour/filter.
- **The Kanban label stays.** Do not rename the surface. Calendar is a view inside it.
- **Server store, not a database.** Follow `domain/core/store.ts` JSON conventions. Do not add SQLite or an ORM.
- **Dates:** `dueAt` is `YYYY-MM-DD` with `dueAllDay: true` or an ISO datetime with offset with `dueAllDay: false`. Event times store an IANA timezone and an absolute instant.
- **No reminders, notifications, invites, attendees, sharing, mobile native work, Google/Graph/CalDAV.**
- **Tests live in `tests/`**, one file per contract. Extend the demo double in `src/client/demo.ts`; `api: typeof httpApi` is the compile gate.
- **Commit one task per commit**, message prefix `feat(calendar):` or `test(calendar):`. Push each commit to `origin/calendar`.

## Review Focus

1. **`Task.dueAt` and its generated deadline event drift** — editing the row must call the one task write path; a stale client must not overwrite a newer `dueAt`.
2. **RRULE across DST and series splits** — spring-forward, fall-back, month-end, `BYSETPOS`, `UNTIL`, and `THISANDFUTURE` must agree between import, display and the editor.
3. **ICS re-import** — same `UID` updates instead of duplicating; a partial or malformed feed never deletes local rows.
4. **View versions remain immutable** — updating a view appends; restoring appends; no version edits in place.
5. **Meeting note validity in Obsidian** — no broken links, filename collisions handled, deleting the event keeps the note.
6. **Deadline lifecycle** — date-only vs timed, done tasks hide, deleting the row clears `dueAt`, no manual events in the Deadlines calendar.
7. **Deep links** — `?surface=Kanban&view=calendar` restores the view and the anchor; board back/forward never loses the current view.

---

### Task 1: Event and calendar store, task due dates, API

**Files:**

- Modify: `shared/types.ts`, `domain/core/store.ts`, `domain/tasks/tasks.ts`, `domain/app.ts`, `domain/seed.ts`, `src/client/api.ts`, `src/client/demo.ts`
- Create: `domain/calendar/calendar.ts`
- Test: `tests/calendar/calendar-api.test.ts`, `tests/calendar/tasks-due.test.ts`, `tests/client/demo-parity.test.tsx`

**Interfaces:**

- Produces: `Calendar`, `Event`, `EventType`, `CalendarKind`, `EventStatus` in `shared/types.ts`.
- Produces: `Tasks.setDue(id, dueAt, dueAllDay, revision)` returning the updated `Task`.
- Produces: `Calendars` service with `list/create/update/remove`, `Events` service with `list(range)/get/create/update/remove`.
- Produces HTTP methods on `httpApi`: `listCalendars`, `createCalendar`, `updateCalendar`, `deleteCalendar`, `listEvents`, `getEvent`, `createEvent`, `updateEvent`, `deleteEvent`, `setTaskDue`.
- Consumes: existing `Store.putJson` and revision conflict helper.

- [ ] Add the types from the spec exactly: `Calendar { id,name,color,kind,revision,read_only,settings }`, `Event { id,calendar_id,uid,title,description,location,starts_at,ends_at,all_day,timezone,rrule,exdates,rdates,recurrence_id,status,source,etag,revision,task_id,note_path,created_at,updated_at }`, `Task.dueAt: string | null`, `Task.dueAllDay: boolean`.
- [ ] Add `domain/calendar/calendar.ts` with a `Calendars` and `Events` service over `Store`, including range filtering (`from`/`to`), calendar/type filters and revision checks. Imported calendars reject remote-field writes with 409.
- [ ] Add `Tasks.setDue` with the same revision gate and validation (`YYYY-MM-DD` or ISO datetime with offset; `dueAllDay` must match the shape).
- [ ] Wire routes in `domain/app.ts`: `GET/POST /api/calendars`, `PATCH/DELETE /api/calendars/:id`, `GET /api/events`, `GET/POST/PATCH/DELETE /api/events/:id`, `POST /api/tasks/:id/due`.
- [ ] Add the client methods to `httpApi` and matching stubs to `src/client/demo.ts`; the demo double must enforce the same 409 and read-only rules.
- [ ] Write the tests: CRUD, range filter, stale revision 409, imported calendar write refusal, `dueAt` date/datetime validation, demo parity.
- [ ] `npx tsc --noEmit`, commit, push, gate on exact-SHA CI.

**Accept:** A task can be created and its `dueAt` set/cleared; events can be created in a local calendar, read back by range, updated and deleted; an imported calendar refuses writes; a stale revision returns 409; the demo double matches every method.

**Breaks:** Existing task tests that construct a `Task` literal must add the two new fields; update fixtures rather than making the fields optional.

**Commit:** `feat(calendar): add event and calendar store with task due dates`

---

### Task 2: Kanban view switch, URL state, List view

**Files:**

- Modify: `src/app/navigation.ts`, `src/components/tabs/tabState.ts`, `src/App.tsx`, `src/components/kanban/TaskBoard.tsx`, `src/components/shell/ShellStrip.tsx`, `src/styles/styles.css`
- Create: `src/components/kanban/ViewSwitch.tsx`, `src/components/kanban/TaskList.tsx`
- Test: `tests/calendar/view-switch.test.tsx`, `tests/shell/navigation.test.tsx`, `tests/shell/keyboard.test.tsx`

**Interfaces:**

- Produces: `KanbanView = "board" | "calendar" | "list"`; `WorkspaceLocation.view?: KanbanView`, read/written only for `surface === "Kanban"`.
- Produces: `ViewSwitch({ value, onChange })` with accessible labels Board / Calendar / List.
- Consumes: `readLocation`/`writeLocation`; default `view = "board"` when absent or unknown.

- [ ] Extend `WorkspaceLocation` with `view` scoped to Kanban; unknown tokens coerce to `board`, and the field is stripped from other surfaces.
- [ ] Add the three-way switch to the Kanban header; keep the existing board untouched when `view === "board"`.
- [ ] Add `TaskList`: tasks sorted by `dueAt` ascending then title, status chip, due-date text, empty state; no events.
- [ ] Make the Calendar branch render a placeholder panel with `data-testid="calendar-placeholder"` until Task 3 lands.
- [ ] Preserve the view on back/forward; opening Kanban from the strip uses the stored view or `board`.
- [ ] Tests: deep link to each view, unknown token, non-Kanban stripping, keyboard `g 2` opens Kanban without resetting the view, Board regression.
- [ ] `npx tsc --noEmit`, commit, push, CI.

**Accept:** Switching Board/Calendar/List updates the URL; a reload restores it; back/forward restores it; List shows tasks by due date; Board is unchanged.

**Breaks:** Tests that assert the Kanban URL has no `view` parameter must accept the new optional field. Keyboard tests that assume two tabs remain.

**Commit:** `feat(calendar): add board, calendar and list views to kanban`

---

### Task 3: Calendar renderers

**Files:**

- Create: `src/components/calendar/CalendarView.tsx`, `MonthView.tsx`, `WeekView.tsx`, `DayView.tsx`, `AgendaView.tsx`, `calendar.css`, `src/components/calendar/date.ts`
- Modify: `src/components/kanban/TaskBoard.tsx`, `src/client/api.ts` (if a read hook is needed)
- Test: `tests/calendar/calendar-render.test.tsx`

**Interfaces:**

- Produces: `CalendarView({ anchor, viewConfig, events, tasks, onSelectEvent, onCreateEvent, onAnchorChange })`.
- Produces: `buildMonthGrid(anchor): Date[]` (42 cells, Monday start), `layoutDay(events): Array<{event, lane, lanes}>`, `expandVisible(events, range)`.
- Consumes: `listEvents` and `Task.dueAt` from Task 1.

- [ ] Implement the four renderers with the prototype’s visual grammar (token colours, calendar colour bar, type glyph in agenda, all-day row, current-time line).
- [ ] Render events returned by the server exactly as they arrive. Generated task deadlines arrive as events from Task 10; never compute a second deadline in the client.
- [ ] Month: 42 cells, max 3 chips, “+N more”, day click opens Day view, empty cell click creates an event at 09:00.
- [ ] Week/Day: hour grid 07:00–22:00, all-day row, overlap lanes, current-time line; 390px keeps a usable day view.
- [ ] Agenda: 30-day grouped list with type glyph, calendar and linked task.
- [ ] Tests: month cell count, event spanning days, overlap lanes, all-day vs timed event, empty state, range smoke.
- [ ] `npx tsc --noEmit`, commit, push, CI.

**Accept:** Month, Week, Day and Agenda render seeded events; empty state offers import/create; no layout overflow at 390px. Deadline rows arrive with Task 10, and recurrence expansion arrives with Task 7 — neither is implemented in the renderer.

**Breaks:** None to existing surfaces; the Kanban placeholder is replaced.

**Commit:** `feat(calendar): add month, week, day and agenda renderers`

---

### Task 4: View builder and immutable versions

**Files:**

- Modify: `domain/app.ts`, `domain/calendar/calendar.ts`, `shared/types.ts`, `src/client/api.ts`, `src/client/demo.ts`, `src/components/calendar/CalendarView.tsx`
- Create: `src/components/calendar/ViewBuilder.tsx`, `src/components/calendar/VersionHistory.tsx`, `domain/calendar/views.ts`
- Test: `tests/calendar/view-builder.test.tsx`, `tests/calendar/view-versions.test.ts`

**Interfaces:**

- Produces: `View { id,surface,name,layout,config,version,created_at,updated_at }`, `ViewConfig { calendars,types,search,hours,linkedOnly,density }`, `ViewVersion`.
- Produces: `listViews`, `createView`, `updateView`, `deleteView`, `listViewVersions`.
- Consumes: `Event`, `Calendar`, `EventType`.

- [ ] Add the `View`/`ViewVersion` store and routes; update appends a version snapshot, never mutates history.
- [ ] Build the Calendar-only builder: calendars, types, search, working hours, linked-only, density, layout.
- [ ] Version history: list versions, per-field diff, restore creates a new version.
- [ ] Apply a saved view to the Calendar renderer; Board and List keep fixed layouts this build.
- [ ] Tests: create/update version count, immutability, diff strings, restore, deleted calendar filtering.
- [ ] `npx tsc --noEmit`, commit, push, CI.

**Accept:** A saved Calendar view restores with its filters; update makes v2; diff shows changed fields; restore makes v3 with the old config.

**Breaks:** Calendar state moves from local `useState` to the view config; tests that set local filters directly must use the builder.

**Commit:** `feat(calendar): add saved views and immutable view versions`

---

### Task 5: Event types and templates

**Files:**

- Modify: `shared/types.ts`, `domain/calendar/calendar.ts`, `domain/app.ts`, `src/client/api.ts`, `src/client/demo.ts`
- Create: `src/components/calendar/EventTypeManager.tsx`, `src/components/calendar/templates.ts`, `src/components/calendar/EventEditor.tsx` (type/template section)
- Test: `tests/calendar/event-types.test.ts`, `tests/calendar/event-templates.test.tsx`

**Interfaces:**

- Produces: `EventType { id,name,glyph,color,duration,builtin }`; API `listEventTypes`, `createEventType`, `deleteEventType`.
- Produces: `EVENT_TEMPLATES` with `1:1`, Deep work, Weekly review, School run, Workout.
- Consumes: `Event.type`.

- [ ] Seed the six built-ins; allow custom types with glyph and duration; refuse deleting a type used by an event.
- [ ] Event editor: type selector, template chips for new events, default duration from type.
- [ ] View builder type checkboxes; agenda glyph; calendar colour remains calendar-based.
- [ ] Tests: built-in seed, custom add/delete guard, template prefill, type filter.
- [ ] `npx tsc --noEmit`, commit, push, CI.

**Accept:** A custom type is created and used; a used type cannot be deleted; a template fills title, type, notes and duration.

**Breaks:** Event forms without a type default to `meeting`.

**Commit:** `feat(calendar): add event types and templates`

---

### Task 6: ICS import

**Files:**

- Create: `domain/calendar/ics.ts`, `src/components/calendar/ImportCalendar.tsx`
- Modify: `domain/app.ts`, `shared/types.ts`, `src/client/api.ts`, `src/client/demo.ts`
- Test: `tests/calendar/ics-import.test.ts`, `tests/calendar/import-ui.test.tsx`

**Interfaces:**

- Produces: `POST /api/calendars/import` accepting `{ name, content }` or `{ name, url }`; returns `{ calendar, imported, updated, skipped }`.
- Produces: `parseICS(text)` using `ical.js`; maps `VTIMEZONE` to IANA when possible, falls back to fixed offset.
- Consumes: `Calendar`, `Event`, `Events.create/update`.

- [ ] Server parses file content or fetches a URL (no CORS in server context); rejects > 5 MB and malformed feeds with a named error.
- [ ] Create an imported read-only calendar; dedupe by `UID`; re-import updates matching events and never deletes absent rows on a partial parse.
- [ ] Preserve `RRULE`, `EXDATE`, `RDATE`, all-day and timezone.
- [ ] UI: file picker, URL field, provider help; imported calendar shows `RO`.
- [ ] Tests: basic event, all-day, Z time, TZID, RRULE, duplicate UID, re-import, malformed refusal, read-only.
- [ ] `npx tsc --noEmit`, commit, push, CI.

**Accept:** A Google/Outlook/iCloud `.ics` imports; re-import updates; editing an imported event is refused; the feed never writes back.

**Breaks:** None.

**Commit:** `feat(calendar): import ICS calendars as read-only snapshots`

---

### Task 7: RRULE engine and expansion

**Files:**

- Create: `shared/calendar/recurrence.ts`
- Modify: `domain/calendar/calendar.ts`, `shared/types.ts`
- Test: `tests/calendar/recurrence.test.ts`

**Interfaces:**

- Produces: `expandEvent(event, rangeStart, rangeEnd): Occurrence[]`; `validateRRule(rule): {ok, error?}`; `splitSeries(event, occurrenceStart): {head, tail}`.
- Consumes: `ical.js` recurrence iterator.

- [ ] Wrap `ical.js` with the event timezone; return occurrences with `starts_at`, `ends_at`, `recurrence_id`.
- [ ] Support `FREQ`, `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` (ordinals), `BYMONTHDAY`, `BYMONTH`, `BYSETPOS`, `WKST`, `EXDATE`, `RDATE`.
- [ ] Expand in the event timezone so wall-clock time survives DST; all-day events stay date-based.
- [ ] `splitSeries` sets `UNTIL` on the head, new `UID` on the tail, preserves duration and exceptions.
- [ ] Validation rejects invalid rules with the failing token; cap expansion at 1,000 occurrences per query.
- [ ] Tests: daily/weekly/monthly/yearly, interval, count/until, BYDAY ordinal, BYSETPOS, DST spring/fall, month-end, EXDATE, split.
- [ ] `npx tsc --noEmit`, commit, push, CI.

**Accept:** Every RRULE fixture expands to the expected dates; invalid rules are rejected; split produces a clean boundary.

**Breaks:** None; the prototype expander is not ported.

**Commit:** `feat(calendar): expand recurring events with ical.js`

---

### Task 8: Recurrence editor and series edits

**Files:**

- Modify: `src/components/calendar/EventEditor.tsx`, `domain/app.ts`, `domain/calendar/calendar.ts`, `src/client/api.ts`, `src/client/demo.ts`
- Test: `tests/calendar/recurrence-editor.test.tsx`, `tests/calendar/series-edit.test.ts`

**Interfaces:**

- Produces: `POST /api/events/:id/exception` and `POST /api/events/:id/split`; client methods `createException`, `splitSeries`.
- Consumes: Task 7 `validateRRule`, `splitSeries`.

- [ ] Visual builder: daily/weekly/monthly/yearly, interval, weekdays, count/until; Advanced raw RRULE field.
- [ ] On save, validate server-side; show the failing token inline.
- [ ] Series edit dialog: this event / this and future / all; “this” creates an exception, “future” splits.
- [ ] Tests: visual rule → RRULE string, raw rule, invalid token, this/all/future outcomes, UID/UNTIL boundary.
- [ ] `npx tsc --noEmit`, commit, push, CI.

**Accept:** A weekly series is created, one occurrence is excepted, and “this and future” splits with a new UID.

**Breaks:** Event save now validates recurrence; tests that save an invalid rule must expect 400.

**Commit:** `feat(calendar): edit recurring events and split series`

---

### Task 9: Meeting notes

**Files:**

- Create: `domain/meeting-notes.ts`, `src/components/calendar/MeetingNoteAction.tsx`
- Modify: `domain/app.ts`, `shared/types.ts`, `src/client/api.ts`, `src/client/demo.ts`, `src/components/calendar/EventEditor.tsx`
- Test: `tests/meeting-notes.test.ts`

**Interfaces:**

- Produces: `POST /api/events/:id/note` creating `Meetings/YYYY-MM-DD Title.md` and linking `note_path`; `note_path` is cleared when the file is missing.
- Consumes: workspace file API, `Event.note_path`, `Event.recurrence_id`.

- [ ] Create the note with the exact frontmatter from the spec; sanitise filename characters; ` 2` on collision.
- [ ] One note per occurrence; recurring events link the occurrence, not the master.
- [ ] Delete event keeps the note and clears `event_id`; missing note clears `note_path` on open.
- [ ] Imported events may carry a local note link; remote fields stay read-only.
- [ ] Tests: path, frontmatter, collision, recurrence occurrence, delete, missing note, Obsidian-valid link settings.
- [ ] `npx tsc --noEmit`, commit, push, CI.

**Accept:** Creating a note from an event produces a valid Obsidian file; deleting the event leaves the note readable.

**Breaks:** None.

**Commit:** `feat(calendar): create meeting notes from events`

---

### Task 10: Generated deadline rows

**Files:**

- Create: `domain/calendar/deadlines.ts`, `src/components/calendar/DeadlineBadge.tsx`
- Modify: `domain/tasks/tasks.ts`, `domain/app.ts`, `shared/types.ts`, `src/client/api.ts`, `src/client/demo.ts`, `src/components/calendar/CalendarView.tsx`
- Test: `tests/calendar/deadline-rows.test.ts`, `tests/calendar/deadline-ui.test.tsx`

**Interfaces:**

- Produces: system calendar `deadlines` with `kind: "deadline"`, `settings.deadlinePosition`, `settings.deadlineMinutes`.
- Produces: `POST /api/tasks/:id/due` upserts one generated event; `DELETE` clears `dueAt`.
- Consumes: Task 1 `Task.dueAt`, `Events` service.

- [ ] Seed the system Deadlines calendar; no manual events or imports into it.
- [ ] Upsert one event per task: `dueAt` at end by default, start configurable, 15/30/60 minutes.
- [ ] Date-only → all-day row; datetime → timed row.
- [ ] Editing the row’s date/time calls `setDue` only; title and calendar fixed; delete confirms and clears `dueAt`.
- [ ] Done tasks hide rows; reopening them restores.
- [ ] Tests: create/update/clear, mapping both positions, durations, all-day/timed, done hide, delete confirm, no manual events.
- [ ] `npx tsc --noEmit`, commit, push, CI.

**Accept:** Changing `dueAt` moves the row; moving the row changes `dueAt`; done tasks show no row; delete clears the task date.

**Breaks:** Task creation with `dueAt` now also creates an event; fixtures without calendars need the system calendar seeded.

**Commit:** `feat(calendar): generate deadline rows from task due dates`

---

### Task 11: Read-only agent tools and parity map

**Files:**

- Modify: `shared/types.ts`, `shared/agents/parity.ts`, `domain/agents/agent-tools.ts`, `tests/agents/agent-tools.test.ts`, `tests/agents/parity.test.ts`
- Create: none

**Interfaces:**

- Produces: `AgentToolId` additions `calendar.list_events`, `calendar.get_event`, `calendar.free_busy`.
- Produces: parity rows naming the Calendar view/filter each read uses.
- Consumes: `Events.list`, `Events.get`.

- [ ] Register the three read tools with range, calendar and type filters; no mutation.
- [ ] Add parity rows; the closed union + `Record` fails `tsc` if a tool lacks a UI equivalent.
- [ ] Tests: tool results match API, range validation, parity completeness, no write tools.
- [ ] `npx tsc --noEmit`, commit, push, CI.

**Accept:** The agent can list events and free/busy; the UI shows the same data through the same API; no write tool exists.

**Breaks:** The `AgentToolId` union and parity map are compile gates; every consumer must update.

**Commit:** `feat(calendar): add read-only agent calendar tools`

---

### Task 12: Integration, accessibility, docs

**Files:**

- Modify: `docs/ui-map.md`, `docs/status.md`, `docs/notes-deferred-features.md`, `tests/tests/browser/*`, `src/styles/styles.css` (only if needed)
- Test: `tests/calendar-e2e.spec.ts`, `tests/calendar/calendar-a11y.test.tsx`

- [ ] Run the real-browser acceptance pass on the dev server: import an ICS, create an event, create a task due date, move it, create a meeting note, switch views, reload, deep link.
- [ ] 390px check: no horizontal overflow; calendar day view usable; deadline rows readable.
- [ ] Keyboard: view switch, event open, Escape, search; screen-reader labels for all controls.
- [ ] Update the UI map and status; add deferral rows for Google/CalDAV, reminders, sharing, mobile.
- [ ] No console errors; CI green on the branch tip; one PR to `develop`.

**Accept:** The full flow works through the real app; CI green; docs updated; PR open.

**Breaks:** None.

**Commit:** `feat(calendar): integration, accessibility and docs`

---

## Parallelism

- Task 1 is the foundation; nothing else starts before it is reviewed.
- After Task 1, Task 2 (shell/URL) and Task 7 (recurrence engine) are file-disjoint and may run concurrently.
- Task 3 depends on 2; Task 4 and 5 depend on 1 and 2; Task 6 and 9 depend on 1; Task 8 depends on 3, 5 and 7; Task 10 depends on 3; Task 11 depends on 2; Task 12 last.
- Shared files (`shared/types.ts`, `domain/app.ts`, `src/client/api.ts`, `src/client/demo.ts`, `src/components/kanban/TaskBoard.tsx`) have one owner per batch. Never run two implementers on a shared file.

## Estimates

| Task | Days |
| ---- | ---- |
| 1    | 3    |
| 2    | 2–3  |
| 3    | 4–5  |
| 4    | 3–4  |
| 5    | 2–3  |
| 6    | 2–3  |
| 7    | 6–8  |
| 8    | 4–6  |
| 9    | 2–3  |
| 10   | 2–3  |
| 11   | 2    |
| 12   | 3–4  |

Total: 35–48 dev days. RRULE is the longest pole; it starts in parallel with the shell so the renderers can rely on it.
