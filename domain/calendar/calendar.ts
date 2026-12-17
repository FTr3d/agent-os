import { randomUUID } from "node:crypto";
import type { Calendar, Event, EventType, Task } from "../../shared/types.js";
import {
  BUILTIN_EVENT_TYPES,
  isHiddenDeadlineRow,
} from "../../shared/types.js";
import { ApiError, Store } from "../core/store.js";
import { withLock } from "../workspace/locks.js";
import {
  expandEventRangeDetailed,
  MAX_OCCURRENCES_PER_QUERY,
  storedIdentity,
  validateRRule,
  type ExpansionStatus,
} from "../../shared/calendar/recurrence.js";
import {
  applySeriesSplit,
  exceptionRow,
  findExceptionSibling,
  findOccurrence,
  isSeriesMaster,
  withoutEvent,
  type OccurrenceShape,
  type SeriesEditFields,
} from "../../shared/calendar/series-edit.js";
import type { SeriesSplitResult } from "../../shared/calendar/calendar-types.js";
import {
  DEFAULT_CALENDAR_COLOR,
  DEFAULT_DEADLINE_SETTINGS,
  EVENT_REMOTE_FIELDS,
  makeCalendarRules,
  makeEventTypeRules,
  sameRemote,
  type Raise,
} from "../../shared/calendar/calendar-rules.js";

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
  if (candidate.revision === undefined)
    return { ...(row as Calendar), revision: 1 };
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

/**
 * The listing answer plus honest expansion completeness (Task 11 fix
 * round 1): `complete: false` means the 1,000-occurrence query cap or a
 * per-series slice of it left visible occurrences unlisted, and an
 * availability claim must refuse such a read by name instead of serving it.
 */
export type EventListing = {
  events: Event[];
  expansion: ExpansionStatus;
};

export class Calendars {
  constructor(
    private store: Store,
    /**
     * Generated deadline rows (calendar plan Task 10). When wired, a
     * successful deadline-mapping change re-derives this calendar's stored
     * rows immediately (finding 3): generated rows never grandfather a
     * mapping.
     */
    private deadlines?: import("./deadlines.js").Deadlines,
  ) {}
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
        body.name === undefined
          ? calendar.name
          : R.requiredText(body.name, "name"),
      color:
        body.color === undefined
          ? calendar.color
          : R.hexColor(body.color, "color"),
      settings: R.settings(body.settings, calendar.settings),
      revision: calendar.revision + 1,
    };
    const mappingChanged =
      next.settings.deadlinePosition !== calendar.settings.deadlinePosition ||
      next.settings.deadlineMinutes !== calendar.settings.deadlineMinutes;
    await this.store.putJson(
      "calendars",
      (await this.list()).map((entry) => (entry.id === id ? next : entry)),
    );
    // Generated deadline rows (Task 10 fix round 1): a deadline-mapping
    // change re-derives THIS calendar's stored rows now — the rows never
    // grandfather a mapping (identity kept; date-only rows stand).
    if (this.deadlines && mappingChanged)
      await this.deadlines.resyncCalendarRows(next);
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
    return (await this.listDetailed(options)).events;
  }

  /**
   * The same listing with honest expansion completeness (Task 11 fix
   * round 1). `list()` keeps the exact API/UI semantics; only callers that
   * make an availability claim — the agent's free/busy read — need to know
   * whether the 1,000-occurrence query cap (or a per-series slice of it)
   * left visible occurrences unlisted, and must refuse such a read rather
   * than present it as whole.
   */
  async listDetailed(
    options: Record<string, unknown> = {},
  ): Promise<EventListing> {
    const all = await this.store.json<Event[]>("events", []);
    // Generated deadline rows (Task 10) hide while their task is done (or
    // when its link is missing): the row is the task's due date, and a done
    // task keeps its due date without showing a row. Reopening the task
    // restores the stored row with its identity untouched.
    const calendarKinds = new Map(
      (await this.calendars.list()).map((calendar) => [
        calendar.id,
        calendar.kind,
      ]),
    );
    const taskRows = await this.store.json<Task[]>("tasks", []);
    const listed = all.filter(
      (row) =>
        !isHiddenDeadlineRow(
          calendarKinds.get(row.calendar_id),
          row.task_id,
          taskRows,
        ),
    );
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
    if (from !== null || to !== null) {
      const detailed = expandEventRangeDetailed(
        listed,
        { from, to },
        matchesFilters,
        // A stored row the recurrence library refuses expands to nothing;
        // the refusal is logged, not thrown over the whole listing.
        (event, message) =>
          console.warn(
            `calendar: skipping unreadable recurring event ${event.id}: ${message}`,
          ),
      );
      return { events: detailed.rows, expansion: detailed.expansion };
    }
    const rows = listed
      .filter(matchesFilters)
      .sort(
        (a, b) =>
          Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
          a.title.localeCompare(b.title),
      );
    // No range, no expansion: nothing the budget could have cut, so the
    // stored-row listing is exactly complete.
    return {
      events: rows,
      expansion: {
        budget: MAX_OCCURRENCES_PER_QUERY,
        accepted: rows.length,
        skippedSeries: 0,
        complete: true,
      },
    };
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
    return withLock(this.store.root, () => this.createLocked(body, options));
  }
  private async createLocked(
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
    // Event saves validate recurrence (calendar plan Task 8): the rule is
    // checked in the event's own context (zone, day kind, anchor) and a
    // failing check names the token, which the editor shows inline. The ICS
    // importer (allowRemote, Task 6) is exempt: feed rows stay wire-verbatim
    // and a rule the expansion library cannot iterate is the read policy's
    // explicit domain (the row expands to nothing and is logged, not refused
    // feed-wide).
    const rule = R.rule(body.rrule);
    if (rule !== null && !options.allowRemote) {
      const verdict = validateRRule(rule, {
        starts_at: startsAt,
        ends_at: endsAt,
        all_day: allDay,
        timezone: R.timeZoneOf(body.timezone),
      });
      if (!verdict.ok)
        throw new ApiError(400, verdict.error ?? "invalid recurrence rule");
    }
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
      rrule: rule,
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
    return withLock(this.store.root, () =>
      this.updateLocked(id, body, options),
    );
  }
  private async updateLocked(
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
    if (body.title !== undefined)
      next.title = R.requiredText(body.title, "title");
    if (body.description !== undefined)
      next.description = R.text(body.description, "description");
    if (body.location !== undefined)
      next.location = R.text(body.location, "location");
    if (body.timezone !== undefined)
      next.timezone = R.timeZoneOf(body.timezone);
    if (body.rrule !== undefined) next.rrule = R.rule(body.rrule);
    if (body.exdates !== undefined)
      next.exdates = R.textList(body.exdates, "exdates");
    if (body.rdates !== undefined)
      next.rdates = R.textList(body.rdates, "rdates");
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
    // Save-time recurrence validation (Task 8) runs on the fully merged row
    // whenever the write SETS the rule or moves its recurrence context —
    // all_day, timezone or the anchor times. A rule valid in its old context
    // need not survive a context move (a sub-daily rule turned all-day is
    // explicitly invalid), so a context-only PATCH refuses with 400 and the
    // stored row stays untouched. Same-value context writes and unrelated
    // local-link patches (title, notes, links) never re-litigate a legacy
    // rule, and the importer's allowRemote writes stay wire-verbatim: feed
    // rows are the read policy's domain, matching the create seam.
    const contextBefore = {
      starts_at: event.starts_at,
      ends_at: event.ends_at,
      all_day: event.all_day,
      timezone: event.timezone,
    };
    const contextChanged =
      next.starts_at !== contextBefore.starts_at ||
      next.ends_at !== contextBefore.ends_at ||
      next.all_day !== contextBefore.all_day ||
      next.timezone !== contextBefore.timezone;
    if (
      next.rrule !== null &&
      (body.rrule !== undefined || contextChanged) &&
      !options.allowRemote
    ) {
      const verdict = validateRRule(next.rrule, next);
      if (!verdict.ok)
        throw new ApiError(400, verdict.error ?? "invalid recurrence rule");
    }
    if (options.allowRemote) {
      if (body.uid !== undefined) next.uid = R.requiredText(body.uid, "uid");
      if (body.source !== undefined) next.source = R.sourceOf(body.source);
      if (body.etag !== undefined)
        next.etag = R.optionalText(body.etag, "etag");
    }
    await this.store.putJson(
      "events",
      events.map((entry) => (entry.id === id ? next : entry)),
    );
    return next;
  }
  async remove(id: string, expected: unknown): Promise<{ id: string }> {
    return withLock(this.store.root, () => this.removeLocked(id, expected));
  }
  private async removeLocked(
    id: string,
    expected: unknown,
  ): Promise<{ id: string }> {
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
    await this.store.putJson("events", withoutEvent(events, event));
    return { id };
  }
  /* ---------------------------------------------------------------- *
   * Series edits (calendar plan Task 8). The row algebra lives in
   * `shared/calendar/series-edit.ts` so the demo double (Task 8) runs the exact
   * same operations; these routes add the store, gates and validation.
   * ---------------------------------------------------------------- */

  /**
   * "This event": one occurrence is excepted. The route verifies the token
   * against the series' own expansion (a token no instance carries is not
   * an exception), so the replacement row files its RECURRENCE-ID in the
   * engine's exact stored shape. The master's recurrence data is never
   * mutated; the series' revision still rolls, because the series itself
   * has changed and any stale client's next write must answer 409.
   */
  async createException(
    id: string,
    body: Record<string, unknown>,
  ): Promise<Event> {
    return withLock(this.store.root, () =>
      this.createExceptionLocked(id, body),
    );
  }
  private async createExceptionLocked(
    id: string,
    body: Record<string, unknown>,
  ): Promise<Event> {
    const events = await this.store.json<Event[]>("events", []);
    const event = events.find((entry) => entry.id === id);
    if (!event) throw new ApiError(404, "Event not found");
    await this.assertSeriesWritable(event);
    if (event.revision !== body.revision)
      throw new ApiError(
        409,
        "Event changed. Reload before retrying.",
        "event-changed",
      );
    if (!isSeriesMaster(event))
      throw new ApiError(400, "This event is not part of a recurring series");
    const occurrence = this.requireOccurrence(event, body.occurrence);
    // One identity on one UID carries exactly one replacement: an
    // already-filed sibling (equivalent serializations included) refuses
    // the write, and its row stays editable through its own revision.
    const sibling = findExceptionSibling(
      events,
      event,
      occurrence.recurrence_id,
    );
    if (sibling)
      throw new ApiError(
        409,
        "This occurrence already has a replacement; edit that entry instead.",
        "occurrence-replaced",
      );
    const fields = await this.seriesFields(body, event);
    const finalStarts = fields.starts_at ?? occurrence.starts_at;
    const finalEnds = fields.ends_at ?? occurrence.ends_at;
    const finalAllDay = fields.all_day ?? event.all_day;
    // Merged-shape validation, like ordinary updates: an inherited or
    // supplied pair must satisfy the FINAL day kind before persistence.
    R.eventTime(finalStarts, "starts_at", finalAllDay);
    R.eventTime(finalEnds, "ends_at", finalAllDay);
    R.assertEventOrder(finalStarts, finalEnds);
    const exception = exceptionRow({
      master: event,
      occurrence,
      fields,
      id: randomUUID,
      now: stamp(),
    });
    const now = stamp();
    await this.store.putJson(
      "events",
      events.flatMap((entry) =>
        entry.id === id
          ? [
              {
                ...entry,
                revision: entry.revision + 1,
                updated_at: now,
              },
              exception,
            ]
          : [entry],
      ),
    );
    return exception;
  }

  /**
   * "This and future": the series splits at an occurrence. The boundary is
   * `splitSeries`'s — the head closes with an `UNTIL` (UTC for timed rows, a
   * date for all-day rows) one step before the anchor, the tail carries the
   * remaining COUNT on a fresh UID — and existing exception rows ride the
   * side that still holds the occurrences they replace. The edited fields
   * shape the NEW series (the tail); the head keeps its stored shape.
   */
  async splitEvent(
    id: string,
    body: Record<string, unknown>,
  ): Promise<SeriesSplitResult> {
    return withLock(this.store.root, () => this.splitEventLocked(id, body));
  }
  private async splitEventLocked(
    id: string,
    body: Record<string, unknown>,
  ): Promise<SeriesSplitResult> {
    const events = await this.store.json<Event[]>("events", []);
    const event = events.find((entry) => entry.id === id);
    if (!event) throw new ApiError(404, "Event not found");
    await this.assertSeriesWritable(event);
    if (event.revision !== body.revision)
      throw new ApiError(
        409,
        "Event changed. Reload before retrying.",
        "event-changed",
      );
    // An additions-only series has no rule to carry the rest of the
    // schedule, so there is nothing to split: the boundary would drop
    // every rule-generated remainder. "This event" still works on it.
    if (typeof event.rrule !== "string" || !event.rrule.trim())
      throw new ApiError(
        400,
        "This series has no recurrence rule to split (additions-only series cannot split)",
      );
    if (
      typeof body.occurrence !== "string" ||
      Number.isNaN(Date.parse(body.occurrence))
    )
      throw new ApiError(
        400,
        "occurrence must name the split instance (a parseable date or datetime)",
      );
    const fields = await this.seriesFields(body, event);
    // The engine's boundary errors (a split point no occurrence can honor,
    // an unreadable series) are the client's answer: 400 with the message.
    let split: ReturnType<typeof applySeriesSplit>;
    try {
      split = applySeriesSplit({
        master: event,
        rows: events,
        occurrence: body.occurrence,
        fields,
        id: randomUUID,
        uid: randomUUID,
        now: stamp(),
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "This series cannot split at that occurrence";
      // A moved tail start that would strand its boundary occurrences is a
      // refused operation, not a broken series: answer with its own code so
      // callers can shape the message instead of a generic engine error.
      throw new ApiError(
        400,
        message.replace(/^series-split-move-unsupported: /, ""),
        message.startsWith("series-split-move-unsupported")
          ? "split-move-unsupported"
          : undefined,
      );
    }
    // Merged-shape validation on the FINAL tail row (the head's shape is
    // the validated master's, untouched by the edit).
    R.eventTime(split.tail.starts_at, "starts_at", split.tail.all_day);
    R.eventTime(split.tail.ends_at, "ends_at", split.tail.all_day);
    R.assertEventOrder(split.tail.starts_at, split.tail.ends_at);
    // Both produced rules validate in their own row context; a failure is
    // an engine/caller inconsistency, surfaced loudly rather than stored.
    for (const row of [split.head, split.tail]) {
      if (row.rrule !== null) {
        const verdict = validateRRule(row.rrule, row);
        if (!verdict.ok)
          throw new ApiError(
            500,
            `the split produced an invalid rule: ${verdict.error}`,
          );
      }
    }
    await this.store.putJson(
      "events",
      events.flatMap((entry) => {
        if (entry.id === id) return [split.head, split.tail];
        const next = split.repointed.find((row) => row.id === entry.id);
        return next ? [next] : [entry];
      }),
    );
    return { head: split.head, tail: split.tail };
  }

  /** Delete gates shared by the two series-edit routes (Task 8). */
  private async assertSeriesWritable(event: Event): Promise<Calendar> {
    const calendar = await this.calendars.require(event.calendar_id);
    if (calendar.kind === "deadline")
      throw new ApiError(
        409,
        "The Deadlines calendar accepts no manual events",
        "deadline-readonly",
      );
    if (calendar.kind === "imported")
      throw new ApiError(
        409,
        "Imported events are read-only and cannot be edited",
        "imported-readonly",
      );
    if (calendar.read_only)
      throw new ApiError(
        409,
        "This calendar is read-only",
        "calendar-readonly",
      );
    return calendar;
  }

  /** The occurrence named by a series-edit token, verified by expansion. */
  private requireOccurrence(
    event: Event,
    occurrence: unknown,
  ): OccurrenceShape {
    if (typeof occurrence !== "string" || !occurrence.trim())
      throw new ApiError(
        400,
        "occurrence is required: the token naming the instance",
      );
    const found = findOccurrence(event, occurrence);
    if (!found)
      throw new ApiError(
        400,
        "occurrence is not part of this series (or the series is not readable)",
      );
    return found;
  }

  /**
   * Validated override fields for a scoped series edit — the same field
   * rules the ordinary update path applies, minus everything recurrence
   * shaped (an exception is non-recurring; the split's boundary follows
   * the master's rule). Unknown body keys are simply not mapped, matching
   * the update method.
   */
  private async seriesFields(
    body: Record<string, unknown>,
    event: Event,
  ): Promise<SeriesEditFields> {
    const fields: SeriesEditFields = {};
    if (body.title !== undefined)
      fields.title = R.requiredText(body.title, "title");
    if (body.description !== undefined)
      fields.description = R.text(body.description, "description");
    if (body.location !== undefined)
      fields.location = R.text(body.location, "location");
    let allDay = event.all_day;
    if (body.all_day !== undefined) {
      if (typeof body.all_day !== "boolean")
        throw new ApiError(400, "all_day must be a boolean");
      allDay = body.all_day;
      fields.all_day = allDay;
    }
    if (body.starts_at !== undefined)
      fields.starts_at = R.eventTime(body.starts_at, "starts_at", allDay);
    if (body.ends_at !== undefined)
      fields.ends_at = R.eventTime(body.ends_at, "ends_at", allDay);
    if (body.timezone !== undefined)
      fields.timezone = R.timeZoneOf(body.timezone);
    if (body.status !== undefined) fields.status = R.statusOf(body.status);
    if (body.type !== undefined) fields.type = R.typeOf(body.type);
    if (body.task_id !== undefined)
      fields.task_id = await this.assertTask(body.task_id);
    if (body.note_path !== undefined)
      fields.note_path = R.optionalText(body.note_path, "note_path");
    return fields;
  }

  private bound(value: unknown, name: string): number | null {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
      throw new ApiError(400, `${name} must be a parseable date or datetime`);
    return Date.parse(value);
  }
  private async assertTask(value: unknown): Promise<string | null> {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string")
      throw new ApiError(400, "task_id must be text");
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
  if (candidate.revision === undefined)
    return { ...(row as EventType), revision: 1 };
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
