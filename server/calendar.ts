import { randomUUID } from "node:crypto";
import type { Calendar, Event, EventType, Task } from "../shared/types.js";
import { BUILTIN_EVENT_TYPES } from "../shared/types.js";
import { ApiError, Store } from "./store.js";
import { expandEventRange } from "../shared/recurrence.js";
import {
  DEFAULT_CALENDAR_COLOR,
  DEFAULT_DEADLINE_SETTINGS,
  EVENT_REMOTE_FIELDS,
  makeCalendarRules,
  makeEventTypeRules,
  sameRemote,
  type Raise,
} from "../shared/calendar-rules.js";

const raise: Raise = (status, message, code) => {
  throw new ApiError(status, message, code);
};
const R = makeCalendarRules(raise);
/** Event-type field rules (calendar plan Task 5), same raise binding. */
const ET = makeEventTypeRules(raise);
const stamp = () => new Date().toISOString();

/**
 * Legacy calendar rows (re-review N1): the exact base shape — a calendar with
 * no `revision` field at all — normalizes to the stable initial revision 1.
 * A stored row whose revision exists but is not a positive safe integer is
 * state corruption: it is rejected with the fixed corrupted-state message,
 * never guessed into a usable number. Normalized rows persist through the
 * next ordinary calendar mutation; ids, events, settings and unrelated rows
 * are untouched.
 */
function normalizeCalendarRow(row: unknown): Calendar {
  if (typeof row !== "object" || row === null)
    throw new ApiError(
      500,
      "Stored state calendars is corrupted",
      "state-corrupted",
    );
  const candidate = row as { revision?: unknown };
  if (candidate.revision === undefined) return { ...(row as Calendar), revision: 1 };
  if (
    typeof candidate.revision !== "number" ||
    !Number.isSafeInteger(candidate.revision) ||
    candidate.revision < 1
  )
    throw new ApiError(
      500,
      "Stored state calendars is corrupted",
      "state-corrupted",
    );
  return row as Calendar;
}

export class Calendars {
  constructor(private store: Store) {}
  async list(): Promise<Calendar[]> {
    const rows = await this.store.json<Calendar[]>("calendars", []);
    return rows.map(normalizeCalendarRow);
  }
  async get(id: string): Promise<Calendar | null> {
    return (await this.list()).find((calendar) => calendar.id === id) ?? null;
  }
  async require(id: string): Promise<Calendar> {
    const calendar = await this.get(id);
    if (!calendar) throw new ApiError(404, "Calendar not found");
    return calendar;
  }
  async create(body: Record<string, unknown>): Promise<Calendar> {
    const name = R.requiredText(body.name, "name");
    const kind = R.kind(body.kind === undefined ? "local" : body.kind);
    // The Deadlines calendar is system-seeded later in the plan; it is never
    // created through this surface (spec: toggleable, never importable).
    if (kind === "deadline")
      throw new ApiError(
        400,
        "The Deadlines calendar is a system calendar and cannot be created",
      );
    const calendar: Calendar = {
      id: randomUUID(),
      name,
      color: R.defaultColor(body.color, "color"),
      kind,
      revision: 1,
      // An imported feed is read-only by definition; a local calendar may be
      // marked read-only explicitly.
      read_only: kind === "imported" ? true : body.read_only === true,
      settings: R.settings(body.settings, DEFAULT_DEADLINE_SETTINGS),
    };
    await this.store.putJson("calendars", [...(await this.list()), calendar]);
    return calendar;
  }
  async update(id: string, body: Record<string, unknown>): Promise<Calendar> {
    const calendar = await this.require(id);
    // Every calendar mutation carries a revision (spec line 74, review fix 1);
    // a stale or absent token answers 409 without touching the stored row.
    if (calendar.revision !== body.revision)
      throw new ApiError(
        409,
        "Calendar changed. Reload before retrying.",
        "calendar-changed",
      );
    // kind and read_only follow the calendar's origin and are never patchable.
    const next: Calendar = {
      ...calendar,
      name:
        body.name === undefined ? calendar.name : R.requiredText(body.name, "name"),
      color:
        body.color === undefined
          ? calendar.color
          : R.hexColor(body.color, "color"),
      settings: R.settings(body.settings, calendar.settings),
      revision: calendar.revision + 1,
    };
    await this.store.putJson(
      "calendars",
      (await this.list()).map((entry) => (entry.id === id ? next : entry)),
    );
    return next;
  }
  async remove(id: string, expected: unknown): Promise<{ id: string }> {
    const calendar = await this.require(id);
    if (calendar.kind === "deadline")
      throw new ApiError(
        409,
        "The Deadlines calendar cannot be removed",
        "deadline-readonly",
      );
    if (calendar.revision !== expected)
      throw new ApiError(
        409,
        "Calendar changed. Reload before retrying.",
        "calendar-changed",
      );
    // Cascade: rows of a removed calendar never linger in the events store.
    const events = await this.store.json<Event[]>("events", []);
    await this.store.putJson(
      "events",
      events.filter((event) => event.calendar_id !== id),
    );
    await this.store.putJson(
      "calendars",
      (await this.list()).filter((entry) => entry.id !== id),
    );
    return { id };
  }
}

export class Events {
  constructor(
    private store: Store,
    private calendars: Calendars,
  ) {}

  /**
   * Range filtering keeps every event overlapping [from, to] — the view asks
   * for what it can see. Instants compare numerically, so date-only all-day
   * rows and offset datetimes measure the same timeline. Rows carrying an
   * RRULE (or additions with none) expand into their occurrences through the
   * shared pipeline (`expandEventRange`, Task 7): the event's own timezone
   * drives the expansion, exception rows suppress the master occurrence they
   * replace, and the plan's 1,000-per-query expansion budget applies across
   * series. Without a range the stored rows return unexpanded — an unbounded
   * rule has no total to list.
   */
  async list(options: Record<string, unknown> = {}): Promise<Event[]> {
    const all = await this.store.json<Event[]>("events", []);
    const matchesFilters = (event: Event): boolean =>
      (typeof options.calendar !== "string" ||
        event.calendar_id === options.calendar) &&
      (typeof options.type !== "string" || event.type === options.type) &&
      (typeof options.q !== "string" ||
        !options.q.trim() ||
        (() => {
          const q = options.q.toLowerCase();
          return (
            event.title.toLowerCase().includes(q) ||
            event.description.toLowerCase().includes(q) ||
            event.location.toLowerCase().includes(q)
          );
        })());
    const from = this.bound(options.from, "from");
    const to = this.bound(options.to, "to");
    if (from !== null || to !== null)
      return expandEventRange(
        all,
        { from, to },
        matchesFilters,
        // A stored row the recurrence library refuses expands to nothing;
        // the refusal is logged, not thrown over the whole listing.
        (event, message) =>
          console.warn(
            `calendar: skipping unreadable recurring event ${event.id}: ${message}`,
          ),
      );
    return all
      .filter(matchesFilters)
      .sort(
        (a, b) =>
          Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
          a.title.localeCompare(b.title),
      );
  }
  async get(id: string): Promise<Event> {
    const event = (await this.store.json<Event[]>("events", [])).find(
      (entry) => entry.id === id,
    );
    if (!event) throw new ApiError(404, "Event not found");
    return event;
  }
  async create(
    body: Record<string, unknown>,
    options: { allowRemote?: boolean } = {},
  ): Promise<Event> {
    const calendar = await this.calendars.require(
      R.requiredText(body.calendar_id, "calendar_id"),
    );
    if (calendar.kind === "deadline")
      throw new ApiError(
        409,
        "The Deadlines calendar accepts no manual events",
        "deadline-readonly",
      );
    // `options.allowRemote` mirrors the update seam: the server-side ICS
    // importer (Task 6) is the only caller, so a read-only imported calendar
    // accepts exactly the rows its feed carries and nothing else.
    if (calendar.read_only && !options.allowRemote)
      throw new ApiError(
        409,
        "This calendar is read-only",
        "calendar-readonly",
      );
    const allDay = body.all_day === true;
    const startsAt = R.eventTime(body.starts_at, "starts_at", allDay);
    const endsAt = R.eventTime(body.ends_at, "ends_at", allDay);
    R.assertEventOrder(startsAt, endsAt);
    const taskId = await this.assertTask(body.task_id);
    const now = stamp();
    const event: Event = {
      id: randomUUID(),
      calendar_id: calendar.id,
      uid: R.optionalText(body.uid, "uid") ?? randomUUID(),
      title: R.requiredText(body.title, "title"),
      description: typeof body.description === "string" ? body.description : "",
      location: typeof body.location === "string" ? body.location : "",
      starts_at: startsAt,
      ends_at: endsAt,
      all_day: allDay,
      timezone: R.timeZoneOf(body.timezone),
      rrule: R.rule(body.rrule),
      exdates: R.textList(body.exdates, "exdates"),
      rdates: R.textList(body.rdates, "rdates"),
      recurrence_id: R.optionalText(body.recurrence_id, "recurrence_id"),
      status: R.statusOf(body.status),
      type: R.typeOf(body.type),
      source: R.sourceOf(body.source),
      etag: R.optionalText(body.etag, "etag"),
      revision: 1,
      task_id: taskId,
      note_path: R.optionalText(body.note_path, "note_path"),
      created_at: now,
      updated_at: now,
    };
    await this.store.putJson("events", [
      ...(await this.store.json<Event[]>("events", [])),
      event,
    ]);
    return event;
  }
  /**
   * Revision-checked patch. Imported calendars reject remote-field writes
   * with 409 (same-value writes pass: a client resending the row it holds is
   * not a feed write-back); `options.allowRemote` is the feed re-import seam
   * (Task 6) and is reachable only from the server side.
   */
  async update(
    id: string,
    body: Record<string, unknown>,
    options: { allowRemote?: boolean } = {},
  ): Promise<Event> {
    const events = await this.store.json<Event[]>("events", []);
    const event = events.find((entry) => entry.id === id);
    if (!event) throw new ApiError(404, "Event not found");
    const calendar = await this.calendars.require(event.calendar_id);
    const imported = calendar.kind === "imported";
    if (imported && !options.allowRemote)
      for (const field of EVENT_REMOTE_FIELDS)
        if (field in body && !sameRemote(body[field], event[field]))
          throw new ApiError(
            409,
            "Remote fields of an imported event are read-only",
            "imported-readonly",
          );
    if (calendar.kind === "deadline")
      throw new ApiError(
        409,
        "The Deadlines calendar accepts no manual events",
        "deadline-readonly",
      );
    // An imported calendar's writes are governed by the remote-field rule
    // above; only its kind is exempt from the blanket read-only gate.
    if (calendar.read_only && !imported)
      throw new ApiError(
        409,
        "This calendar is read-only",
        "calendar-readonly",
      );
    if (event.revision !== body.revision)
      throw new ApiError(
        409,
        "Event changed. Reload before retrying.",
        "event-changed",
      );
    // The all_day merge happens BEFORE time validation: flipping the shape
    // revalidates the (possibly unchanged) stored times against it (fix 3).
    let allDay = event.all_day;
    if (body.all_day !== undefined) {
      if (typeof body.all_day !== "boolean")
        throw new ApiError(400, "all_day must be a boolean");
      allDay = body.all_day;
    }
    const next: Event = {
      ...event,
      all_day: allDay,
      revision: event.revision + 1,
      updated_at: stamp(),
    };
    if (body.title !== undefined) next.title = R.requiredText(body.title, "title");
    if (body.description !== undefined)
      next.description = R.text(body.description, "description");
    if (body.location !== undefined)
      next.location = R.text(body.location, "location");
    if (body.timezone !== undefined) next.timezone = R.timeZoneOf(body.timezone);
    if (body.rrule !== undefined) next.rrule = R.rule(body.rrule);
    if (body.exdates !== undefined)
      next.exdates = R.textList(body.exdates, "exdates");
    if (body.rdates !== undefined) next.rdates = R.textList(body.rdates, "rdates");
    if (body.recurrence_id !== undefined)
      next.recurrence_id = R.optionalText(body.recurrence_id, "recurrence_id");
    if (body.status !== undefined) next.status = R.statusOf(body.status);
    if (body.type !== undefined) next.type = R.typeOf(body.type);
    if (body.task_id !== undefined)
      next.task_id = await this.assertTask(body.task_id);
    if (body.note_path !== undefined)
      next.note_path = R.optionalText(body.note_path, "note_path");
    next.starts_at = R.eventTime(
      body.starts_at === undefined ? event.starts_at : body.starts_at,
      "starts_at",
      allDay,
    );
    next.ends_at = R.eventTime(
      body.ends_at === undefined ? event.ends_at : body.ends_at,
      "ends_at",
      allDay,
    );
    R.assertEventOrder(next.starts_at, next.ends_at);
    if (options.allowRemote) {
      if (body.uid !== undefined) next.uid = R.requiredText(body.uid, "uid");
      if (body.source !== undefined) next.source = R.sourceOf(body.source);
      if (body.etag !== undefined) next.etag = R.optionalText(body.etag, "etag");
    }
    await this.store.putJson(
      "events",
      events.map((entry) => (entry.id === id ? next : entry)),
    );
    return next;
  }
  async remove(id: string, expected: unknown): Promise<{ id: string }> {
    const events = await this.store.json<Event[]>("events", []);
    const event = events.find((entry) => entry.id === id);
    if (!event) throw new ApiError(404, "Event not found");
    const calendar = await this.calendars.require(event.calendar_id);
    if (calendar.kind === "deadline")
      throw new ApiError(
        409,
        "Deadline rows clear through the task's due date",
        "deadline-readonly",
      );
    // An imported row is read-only, deletion included (review fix 4): the
    // only permitted imported-calendar writes are the local link fields on
    // update. Local hiding is not inferred from the absence of write-back.
    if (calendar.kind === "imported")
      throw new ApiError(
        409,
        "Imported events are read-only and cannot be deleted",
        "imported-readonly",
      );
    if (calendar.read_only)
      throw new ApiError(
        409,
        "This calendar is read-only",
        "calendar-readonly",
      );
    if (event.revision !== expected)
      throw new ApiError(
        409,
        "Event changed. Reload before retrying.",
        "event-changed",
      );
    await this.store.putJson(
      "events",
      events.filter((entry) => entry.id !== id),
    );
    return { id };
  }
  private bound(value: unknown, name: string): number | null {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
      throw new ApiError(400, `${name} must be a parseable date or datetime`);
    return Date.parse(value);
  }
  private async assertTask(value: unknown): Promise<string | null> {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string") throw new ApiError(400, "task_id must be text");
    const tasks = await this.store.json<Task[]>("tasks", []);
    if (!tasks.some((task) => task.id === value))
      throw new ApiError(400, "task_id does not match an existing task");
    return value;
  }
}

/**
 * The event-type store (calendar plan Task 5). Rows live under the
 * `event_types` key; the six built-ins seed on first list so a store that
 * predates Task 5 — or a fresh one — answers with the full vocabulary
 * without a migration. `Event.type` stays an opaque string: no referential
 * check joins events to rows, so a stale or imported id keeps its row value
 * even when the store has never seen it. Delete guards: the mandatory
 * revision token first applies to removable rows (spec: every mutation
 * carries a revision — a stale or absent one answers 409 and deletes
 * nothing), a built-in row is never removable at all (it is the system
 * vocabulary, and `meeting` is the documented form default), and a row any
 * event still uses is refused — same messages, same codes, as the demo
 * double.
 */
/**
 * Legacy event-type rows (fix 3): the exact base shape — a type with no
 * `revision` field at all — normalizes to the stable initial revision 1, so
 * rows stored before the deletion gate keep working. A stored row whose
 * revision exists but is not a positive safe integer is state corruption:
 * it is rejected with the fixed corrupted-state message, never guessed into
 * a usable number. Normalized rows persist through ordinary mutations; ids,
 * vocabulary values and unrelated rows are untouched.
 */
function normalizeEventTypeRow(row: unknown): EventType {
  if (typeof row !== "object" || row === null)
    throw new ApiError(
      500,
      "Stored state event_types is corrupted",
      "state-corrupted",
    );
  const candidate = row as { revision?: unknown };
  if (candidate.revision === undefined) return { ...(row as EventType), revision: 1 };
  if (
    typeof candidate.revision !== "number" ||
    !Number.isSafeInteger(candidate.revision) ||
    candidate.revision < 1
  )
    throw new ApiError(
      500,
      "Stored state event_types is corrupted",
      "state-corrupted",
    );
  return row as EventType;
}

export class EventTypes {
  constructor(private store: Store) {}
  /**
   * The current rows; an empty (or absent) store seeds the built-ins once.
   * Built-ins cannot be removed or renamed into absence, so an empty stored
   * list can only mean "never seeded" — there is no re-seed churn after a
   * user deletes their last custom row.
   */
  async list(): Promise<EventType[]> {
    const rows = await this.store.json<unknown[]>("event_types", []);
    if (rows.length === 0) {
      const seeded = BUILTIN_EVENT_TYPES.map((row) => ({ ...row }));
      await this.store.putJson("event_types", seeded);
      return seeded;
    }
    return rows.map(normalizeEventTypeRow);
  }
  async create(body: Record<string, unknown>): Promise<EventType> {
    const row: EventType = {
      id: randomUUID(),
      name: ET.nameOf(body.name),
      glyph: ET.glyphOf(body.glyph),
      color: ET.colorOf(body.color),
      duration: ET.durationOf(body.duration),
      revision: 1,
      builtin: false,
    };
    const rows = await this.list(); // ensure the built-ins exist first
    await this.store.putJson("event_types", [...rows, row]);
    return row;
  }
  async remove(id: string, expected: unknown): Promise<{ id: string }> {
    const rows = await this.list();
    const row = rows.find((entry) => entry.id === id);
    if (!row) throw new ApiError(404, "Event type not found");
    if (row.builtin)
      throw new ApiError(
        409,
        "Builtin event types cannot be removed",
        "type-builtin",
      );
    // Every mutation carries a revision or ETag (plan Global Constraint 19):
    // a stale or absent token answers 409 and keeps the stored row verbatim.
    if (row.revision !== expected)
      throw new ApiError(
        409,
        "Event type changed. Reload before retrying.",
        "event-type-changed",
      );
    const events = await this.store.json<Event[]>("events", []);
    if (events.some((event) => event.type === id))
      throw new ApiError(
        409,
        "This event type is in use and cannot be removed",
        "type-in-use",
      );
    await this.store.putJson(
      "event_types",
      rows.filter((entry) => entry.id !== id),
    );
    return { id };
  }
}
