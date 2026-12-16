/**
 * The demo double's calendar/event operations (calendar plan Task 1, review
 * fix 7). One focused module over the shared rule engine in
 * `shared/calendar/calendar-rules.ts`, bound to the demo's own thin adapters: state
 * read/write, the ApiError-shaped `failure` raiser, and the id/stamp
 * generators. Every rule lives in `shared/` beside the server's copy, so
 * this module can only drift by skipping the shared rules — never by
 * re-declaring them. No `domain/` imports, no DOM APIs beyond `Intl`.
 */
import {
  DEFAULT_DEADLINE_SETTINGS,
  EVENT_REMOTE_FIELDS,
  makeCalendarRules,
  sameRemote,
} from "../../shared/calendar/calendar-rules";
import { syncDeadlineRow, type Task } from "../../shared/types";
import {
  expandEventRange,
  storedIdentity,
  validateRRule,
} from "../../shared/calendar/recurrence";
import {
  applySeriesSplit,
  exceptionRow,
  findExceptionSibling,
  findOccurrence,
  isSeriesMaster,
  type OccurrenceShape,
  type SeriesEditFields,
} from "../../shared/calendar/series-edit";
import {
  assertFetchableUrl,
  assertImportableRow,
  ICS_MAX_BYTES,
  ICSFormatError,
  ICSUrlError,
  parseICS,
  redactUrl,
} from "../../shared/calendar/ics";
import type {
  Calendar,
  CalendarCreateRequest,
  CalendarUpdateRequest,
  Event,
  EventCreateRequest,
  EventExceptionRequest,
  EventListOptions,
  EventSplitRequest,
  EventUpdateRequest,
  ImportCalendarRequest,
  ImportCalendarResult,
  SeriesSplitResult,
} from "../../shared/calendar/calendar-types";

/** The slice of demo state these operations see (older files may omit keys). */
export type DemoCalendarState = {
  calendars?: Calendar[];
  events?: Event[];
  /** Full task rows: the generated deadline rows derive from them (Task 10). */
  tasks?: Task[];
};

export function createDemoCalendarSurface<S extends DemoCalendarState>(deps: {
  readState: () => S;
  writeState: (state: S) => void;
  fail: (status: number, message: string, code?: string) => never;
  newId: () => string;
  stamp: () => string;
}) {
  const { readState, writeState, newId, stamp } = deps;
  const fail: (status: number, message: string, code?: string) => never = (
    status,
    message,
    code,
  ) => deps.fail(status, message, code);
  const R = makeCalendarRules((status, message, code) =>
    fail(status, message, code),
  );
  /** Server `assertTask` parity: a task link must name an existing task. */
  const taskRef = (s: DemoCalendarState, value: unknown): string | null => {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string") fail(400, "task_id must be text");
    if (!(s.tasks ?? []).some((task) => task.id === value))
      fail(400, "task_id does not match an existing task");
    return value;
  };
  /** Server `requireOccurrence` parity (same message, same 400). */
  const requireOccurrence = (
    event: Event,
    occurrence: unknown,
  ): OccurrenceShape => {
    if (typeof occurrence !== "string" || !occurrence.trim())
      fail(400, "occurrence is required: the token naming the instance");
    const found = findOccurrence(event, occurrence);
    if (!found)
      fail(
        400,
        "occurrence is not part of this series (or the series is not readable)",
      );
    return found;
  };
  /** Demo twin of the server's `seriesFields` field validation. */
  const demoSeriesFields = (
    s: DemoCalendarState,
    input: EventExceptionRequest | EventSplitRequest | undefined,
    event: Event,
  ): SeriesEditFields => {
    const fields: SeriesEditFields = {};
    if (input?.title !== undefined)
      fields.title = R.requiredText(input.title, "title");
    if (input?.description !== undefined)
      fields.description = R.text(input.description, "description");
    if (input?.location !== undefined)
      fields.location = R.text(input.location, "location");
    let allDay = event.all_day;
    if (input?.all_day !== undefined) {
      if (typeof input.all_day !== "boolean")
        fail(400, "all_day must be a boolean");
      allDay = input.all_day;
      fields.all_day = allDay;
    }
    if (input?.starts_at !== undefined)
      fields.starts_at = R.eventTime(input.starts_at, "starts_at", allDay);
    if (input?.ends_at !== undefined)
      fields.ends_at = R.eventTime(input.ends_at, "ends_at", allDay);
    if (input?.timezone !== undefined)
      fields.timezone = R.timeZoneOf(input.timezone);
    if (input?.status !== undefined) fields.status = R.statusOf(input.status);
    if (input?.type !== undefined) fields.type = R.typeOf(input.type);
    if (input?.task_id !== undefined)
      fields.task_id = taskRef(s, input.task_id);
    if (input?.note_path !== undefined)
      fields.note_path = R.optionalText(input.note_path, "note_path");
    return fields;
  };

  return {
    async listCalendars(): Promise<Calendar[]> {
      return (readState().calendars ?? []).map((calendar) => ({
        ...calendar,
        settings: { ...calendar.settings },
      }));
    },
    async createCalendar(input: CalendarCreateRequest): Promise<Calendar> {
      const name = R.requiredText(input?.name, "name");
      const kind = R.kind(input?.kind === undefined ? "local" : input?.kind);
      if (kind === "deadline")
        fail(
          400,
          "The Deadlines calendar is a system calendar and cannot be created",
        );
      const calendar: Calendar = {
        id: newId(),
        name,
        color: R.defaultColor(input?.color, "color"),
        kind,
        revision: 1,
        read_only: kind === "imported" ? true : input?.read_only === true,
        settings: R.settings(input?.settings, DEFAULT_DEADLINE_SETTINGS),
      };
      const s = readState();
      s.calendars = [...(s.calendars ?? []), calendar];
      writeState(s);
      return { ...calendar, settings: { ...calendar.settings } };
    },
    async updateCalendar(
      calendar: Calendar,
      changes: CalendarUpdateRequest,
    ): Promise<Calendar> {
      const s = readState();
      const current =
        (s.calendars ?? []).find((entry) => entry.id === calendar.id) ??
        fail(404, "Calendar not found");
      if (current.revision !== calendar.revision)
        fail(
          409,
          "Calendar changed. Reload before retrying.",
          "calendar-changed",
        );
      // kind and read_only follow the origin; name/color/settings patch.
      const mappingBefore = {
        deadlinePosition: current.settings.deadlinePosition,
        deadlineMinutes: current.settings.deadlineMinutes,
      };
      if (changes.name !== undefined)
        current.name = R.requiredText(changes.name, "name");
      if (changes.color !== undefined)
        current.color = R.hexColor(changes.color, "color");
      if (changes.settings !== undefined)
        current.settings = R.settings(changes.settings, current.settings);
      current.revision = current.revision + 1;
      // Generated deadline rows (Task 10 fix round 1): a deadline-mapping
      // change re-derives THIS calendar's stored rows now — the rows never
      // grandfather a mapping (identity kept; date-only rows stand), the
      // same shared algebra and gate the server's Calendars.update runs.
      const mappingChanged =
        current.kind === "deadline" &&
        (current.settings.deadlinePosition !== mappingBefore.deadlinePosition ||
          current.settings.deadlineMinutes !== mappingBefore.deadlineMinutes);
      if (mappingChanged) {
        let rows = s.events ?? [];
        let derived = false;
        const now = stamp();
        for (const task of s.tasks ?? []) {
          const result = syncDeadlineRow(rows, current, task, now, newId);
          if (result.changed) {
            rows = result.rows;
            derived = true;
          }
        }
        if (derived) s.events = rows;
      }
      writeState(s);
      return { ...current, settings: { ...current.settings } };
    },
    async deleteCalendar(calendar: Calendar): Promise<{ id: string }> {
      const s = readState();
      const current =
        (s.calendars ?? []).find((entry) => entry.id === calendar.id) ??
        fail(404, "Calendar not found");
      if (current.kind === "deadline")
        fail(
          409,
          "The Deadlines calendar cannot be removed",
          "deadline-readonly",
        );
      if (current.revision !== calendar.revision)
        fail(
          409,
          "Calendar changed. Reload before retrying.",
          "calendar-changed",
        );
      // Cascade, exactly like the server: no orphaned event rows.
      s.events = (s.events ?? []).filter(
        (event) => event.calendar_id !== calendar.id,
      );
      s.calendars = (s.calendars ?? []).filter(
        (entry) => entry.id !== calendar.id,
      );
      writeState(s);
      return { id: calendar.id };
    },
    /**
     * Ranged reads run through the shared listing pipeline, exactly like the
     * server's `Events.list`: series expand into occurrences in the event's
     * own timezone, exception rows suppress the master occurrence they
     * replace, and the plan's per-query expansion budget applies. Without a
     * range the stored rows return unexpanded, matching the server.
     */
    async listEvents(options: EventListOptions = {}): Promise<Event[]> {
      const all = [...(readState().events ?? [])];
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
      const parseBound = (
        value: string | undefined,
        name: string,
      ): number | null => {
        if (value === undefined || value === null || value === "") return null;
        if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
          fail(400, `${name} must be a parseable date or datetime`);
        return Date.parse(value);
      };
      const from = parseBound(options.from, "from");
      const to = parseBound(options.to, "to");
      if (from !== null || to !== null)
        return expandEventRange(
          all,
          { from, to },
          matchesFilters,
          // Same read policy as the server: a stored row the recurrence
          // library refuses expands to nothing; the refusal is logged, not
          // thrown over the whole listing.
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
        )
        .map((event) => ({ ...event }));
    },
    async getEvent(id: string): Promise<Event> {
      const event = (readState().events ?? []).find((entry) => entry.id === id);
      if (!event) fail(404, "Event not found");
      return { ...event };
    },
    async createEvent(input: EventCreateRequest): Promise<Event> {
      const s = readState();
      const calendarId = R.requiredText(input?.calendar_id, "calendar_id");
      const calendar =
        (s.calendars ?? []).find((entry) => entry.id === calendarId) ??
        fail(404, "Calendar not found");
      if (calendar.kind === "deadline")
        fail(
          409,
          "The Deadlines calendar accepts no manual events",
          "deadline-readonly",
        );
      if (calendar.read_only)
        fail(409, "This calendar is read-only", "calendar-readonly");
      const allDay = input?.all_day === true;
      const startsAt = R.eventTime(input?.starts_at, "starts_at", allDay);
      const endsAt = R.eventTime(input?.ends_at, "ends_at", allDay);
      R.assertEventOrder(startsAt, endsAt);
      // Save-time recurrence validation (Task 8), server parity.
      const rule = R.rule(input?.rrule);
      if (rule !== null) {
        const verdict = validateRRule(rule, {
          starts_at: startsAt,
          ends_at: endsAt,
          all_day: allDay,
          timezone: R.timeZoneOf(input?.timezone),
        });
        if (!verdict.ok) fail(400, verdict.error ?? "invalid recurrence rule");
      }
      const taskId = taskRef(s, input?.task_id);
      const now = stamp();
      const event: Event = {
        id: newId(),
        calendar_id: calendar.id,
        uid: R.optionalText(input?.uid, "uid") ?? newId(),
        title: R.requiredText(input?.title, "title"),
        description:
          typeof input?.description === "string" ? input.description : "",
        location: typeof input?.location === "string" ? input.location : "",
        starts_at: startsAt,
        ends_at: endsAt,
        all_day: allDay,
        timezone: R.timeZoneOf(input?.timezone),
        rrule: rule,
        exdates: R.textList(input?.exdates, "exdates"),
        rdates: R.textList(input?.rdates, "rdates"),
        recurrence_id: R.optionalText(input?.recurrence_id, "recurrence_id"),
        status: R.statusOf(input?.status),
        type: R.typeOf(input?.type),
        source: R.sourceOf(input?.source),
        etag: R.optionalText(input?.etag, "etag"),
        revision: 1,
        task_id: taskId,
        note_path: R.optionalText(input?.note_path, "note_path"),
        created_at: now,
        updated_at: now,
      };
      s.events = [...(s.events ?? []), event];
      writeState(s);
      return { ...event };
    },
    async updateEvent(
      event: Event,
      changes: EventUpdateRequest,
    ): Promise<Event> {
      const s = readState();
      const current = (s.events ?? []).find((entry) => entry.id === event.id);
      if (!current) fail(404, "Event not found");
      const calendar =
        (s.calendars ?? []).find((entry) => entry.id === current.calendar_id) ??
        fail(404, "Calendar not found");
      if (calendar.kind === "imported") {
        // Remote fields stay read-only; a same-value resend is not a write.
        for (const field of EVENT_REMOTE_FIELDS)
          if (
            field in changes &&
            !sameRemote(
              (changes as Record<string, unknown>)[field],
              current[field],
            )
          )
            fail(
              409,
              "Remote fields of an imported event are read-only",
              "imported-readonly",
            );
        if (current.revision !== event.revision)
          fail(409, "Event changed. Reload before retrying.", "event-changed");
        if (changes.task_id !== undefined)
          current.task_id = taskRef(s, changes.task_id);
        if (changes.note_path !== undefined)
          current.note_path = R.optionalText(changes.note_path, "note_path");
        current.revision = current.revision + 1;
        current.updated_at = stamp();
        writeState(s);
        return { ...current };
      }
      if (calendar.kind === "deadline")
        fail(
          409,
          "The Deadlines calendar accepts no manual events",
          "deadline-readonly",
        );
      if (calendar.read_only)
        fail(409, "This calendar is read-only", "calendar-readonly");
      if (current.revision !== event.revision)
        fail(409, "Event changed. Reload before retrying.", "event-changed");
      // Snapshot before the in-place merge so the context gate compares
      // the stored row against the fully merged one (server parity).
      const contextBefore = {
        starts_at: current.starts_at,
        ends_at: current.ends_at,
        all_day: current.all_day,
        timezone: current.timezone,
      };
      let allDay = current.all_day;
      if (changes.all_day !== undefined) {
        if (typeof changes.all_day !== "boolean")
          fail(400, "all_day must be a boolean");
        allDay = changes.all_day;
      }
      if (changes.title !== undefined)
        current.title = R.requiredText(changes.title, "title");
      if (changes.description !== undefined)
        current.description = R.text(changes.description, "description");
      if (changes.location !== undefined)
        current.location = R.text(changes.location, "location");
      if (changes.timezone !== undefined)
        current.timezone = R.timeZoneOf(changes.timezone);
      if (changes.rrule !== undefined) current.rrule = R.rule(changes.rrule);
      if (changes.exdates !== undefined)
        current.exdates = R.textList(changes.exdates, "exdates");
      if (changes.rdates !== undefined)
        current.rdates = R.textList(changes.rdates, "rdates");
      if (changes.recurrence_id !== undefined)
        current.recurrence_id = R.optionalText(
          changes.recurrence_id,
          "recurrence_id",
        );
      if (changes.status !== undefined)
        current.status = R.statusOf(changes.status);
      if (changes.type !== undefined) current.type = R.typeOf(changes.type);
      if (changes.task_id !== undefined)
        current.task_id = taskRef(s, changes.task_id);
      if (changes.note_path !== undefined)
        current.note_path = R.optionalText(changes.note_path, "note_path");
      current.all_day = allDay;
      current.starts_at = R.eventTime(
        changes.starts_at === undefined ? current.starts_at : changes.starts_at,
        "starts_at",
        allDay,
      );
      current.ends_at = R.eventTime(
        changes.ends_at === undefined ? current.ends_at : changes.ends_at,
        "ends_at",
        allDay,
      );
      R.assertEventOrder(current.starts_at, current.ends_at);
      // Save-time recurrence validation (Task 8): a write that sets the rule
      // or moves its recurrence context re-checks the merged row; unrelated
      // local-link patches never re-litigate a legacy rule. The demo has no
      // allowRemote seam (its importer writes rows directly), so there is no
      // exemption to mirror here.
      const contextChanged =
        current.starts_at !== contextBefore.starts_at ||
        current.ends_at !== contextBefore.ends_at ||
        current.all_day !== contextBefore.all_day ||
        current.timezone !== contextBefore.timezone;
      if (
        current.rrule !== null &&
        (changes.rrule !== undefined || contextChanged)
      ) {
        const verdict = validateRRule(current.rrule, current);
        if (!verdict.ok) fail(400, verdict.error ?? "invalid recurrence rule");
      }
      current.revision = current.revision + 1;
      current.updated_at = stamp();
      writeState(s);
      return { ...current };
    },
    async deleteEvent(event: Event): Promise<{ id: string }> {
      const s = readState();
      const current = (s.events ?? []).find((entry) => entry.id === event.id);
      if (!current) fail(404, "Event not found");
      const calendar =
        (s.calendars ?? []).find((entry) => entry.id === current.calendar_id) ??
        fail(404, "Calendar not found");
      if (calendar.kind === "deadline")
        fail(
          409,
          "Deadline rows clear through the task's due date",
          "deadline-readonly",
        );
      if (calendar.kind === "imported")
        fail(
          409,
          "Imported events are read-only and cannot be deleted",
          "imported-readonly",
        );
      if (calendar.read_only)
        fail(409, "This calendar is read-only", "calendar-readonly");
      if (current.revision !== event.revision)
        fail(409, "Event changed. Reload before retrying.", "event-changed");
      s.events = (s.events ?? []).filter((entry) => entry.id !== current.id);
      writeState(s);
      return { id: current.id };
    },

    /* ------------------------------------------------------------ *
     * Series edits (calendar plan Task 8). The row algebra lives in
     * `shared/calendar/series-edit.ts`, so the demo double and the server share
     * the exact operations; only the gates and validation ride here,
     * with the demo's failing raiser over the server's ApiError.
     * ------------------------------------------------------------ */

    /** "This event": one occurrence is excepted (server parity). */
    async createException(
      event: Event,
      input: EventExceptionRequest,
    ): Promise<Event> {
      const s = readState();
      const current = (s.events ?? []).find((entry) => entry.id === event.id);
      if (!current) fail(404, "Event not found");
      const calendar =
        (s.calendars ?? []).find((entry) => entry.id === current.calendar_id) ??
        fail(404, "Calendar not found");
      if (calendar.kind === "deadline")
        fail(
          409,
          "The Deadlines calendar accepts no manual events",
          "deadline-readonly",
        );
      if (calendar.kind === "imported")
        fail(
          409,
          "Imported events are read-only and cannot be edited",
          "imported-readonly",
        );
      if (calendar.read_only)
        fail(409, "This calendar is read-only", "calendar-readonly");
      if (current.revision !== event.revision)
        fail(409, "Event changed. Reload before retrying.", "event-changed");
      if (!isSeriesMaster(current))
        fail(400, "This event is not part of a recurring series");
      const occurrence = requireOccurrence(current, input?.occurrence);
      // One identity carries exactly one replacement (server parity).
      const sibling = findExceptionSibling(
        s.events ?? [],
        current,
        occurrence.recurrence_id,
      );
      if (sibling)
        fail(
          409,
          "This occurrence already has a replacement; edit that entry instead.",
          "occurrence-replaced",
        );
      const fields = demoSeriesFields(s, input, current);
      const finalStarts = fields.starts_at ?? occurrence.starts_at;
      const finalEnds = fields.ends_at ?? occurrence.ends_at;
      const finalAllDay = fields.all_day ?? current.all_day;
      // Merged-shape validation on the final kind (server parity).
      R.eventTime(finalStarts, "starts_at", finalAllDay);
      R.eventTime(finalEnds, "ends_at", finalAllDay);
      R.assertEventOrder(finalStarts, finalEnds);
      const now = stamp();
      const exception = exceptionRow({
        master: current,
        occurrence,
        fields,
        id: newId,
        now,
      });
      // Same series-revision parity as the server: the series changed, so a
      // stale client's next write answers 409.
      s.events = (s.events ?? []).flatMap((entry) =>
        entry.id === current.id
          ? [
              { ...entry, revision: entry.revision + 1, updated_at: now },
              exception,
            ]
          : [entry],
      );
      writeState(s);
      return { ...exception };
    },

    /** "This and future": the series splits at this occurrence. */
    async splitSeries(
      event: Event,
      input: EventSplitRequest,
    ): Promise<SeriesSplitResult> {
      const s = readState();
      const current = (s.events ?? []).find((entry) => entry.id === event.id);
      if (!current) fail(404, "Event not found");
      const calendar =
        (s.calendars ?? []).find((entry) => entry.id === current.calendar_id) ??
        fail(404, "Calendar not found");
      if (calendar.kind === "deadline")
        fail(
          409,
          "The Deadlines calendar accepts no manual events",
          "deadline-readonly",
        );
      if (calendar.kind === "imported")
        fail(
          409,
          "Imported events are read-only and cannot be edited",
          "imported-readonly",
        );
      if (calendar.read_only)
        fail(409, "This calendar is read-only", "calendar-readonly");
      if (current.revision !== event.revision)
        fail(409, "Event changed. Reload before retrying.", "event-changed");
      if (typeof current.rrule !== "string" || !current.rrule.trim())
        fail(
          400,
          "This series has no recurrence rule to split (additions-only series cannot split)",
        );
      const occurrence =
        typeof input?.occurrence === "string" &&
        !Number.isNaN(Date.parse(input.occurrence))
          ? input.occurrence
          : fail(
              400,
              "occurrence must name the split instance (a parseable date or datetime)",
            );
      const fields = demoSeriesFields(s, input, current);
      // The engine's boundary errors are the client's answer: 400 with the
      // message, server parity.
      const split = (() => {
        try {
          return applySeriesSplit({
            master: current,
            rows: s.events ?? [],
            occurrence,
            fields,
            id: newId,
            uid: newId,
            now: stamp(),
          });
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "This series cannot split at that occurrence";
          // Server parity: a moved tail start that would strand its boundary
          // occurrences answers with its own code, not a generic engine error.
          return fail(
            400,
            message.replace(/^series-split-move-unsupported: /, ""),
            message.startsWith("series-split-move-unsupported")
              ? "split-move-unsupported"
              : undefined,
          );
        }
      })();
      // Merged-shape validation on the FINAL tail row (server parity).
      R.eventTime(split.tail.starts_at, "starts_at", split.tail.all_day);
      R.eventTime(split.tail.ends_at, "ends_at", split.tail.all_day);
      R.assertEventOrder(split.tail.starts_at, split.tail.ends_at);
      for (const row of [split.head, split.tail]) {
        if (row.rrule !== null) {
          const verdict = validateRRule(row.rrule, row);
          if (!verdict.ok)
            fail(500, `the split produced an invalid rule: ${verdict.error}`);
        }
      }
      s.events = (s.events ?? []).flatMap((entry) => {
        if (entry.id === current.id) return [split.head, split.tail];
        const next = split.repointed.find((row) => row.id === entry.id);
        return next ? [next] : [entry];
      });
      writeState(s);
      return { head: { ...split.head }, tail: { ...split.tail } };
    },

    /**
     * ICS import (calendar plan Task 6), the demo double of the server's
     * `POST /api/calendars/import`. The same shared parser and URL guard
     * run here; the snapshot rows land directly in state (the read-only
     * gate the ordinary create/delete paths enforce cannot accept them —
     * exactly the server's `allowRemote` seam, mirrored). Re-import finds
     * the calendar by name among the imported rows, dedupes on UID +
     * RECURRENCE-ID, and never removes rows the feed stopped listing.
     */
    async importCalendar(
      input: ImportCalendarRequest,
    ): Promise<ImportCalendarResult> {
      const name = R.requiredText(input?.name, "name");
      const hasContent = input?.content !== undefined && input.content !== null;
      const hasUrl = input?.url !== undefined && input.url !== null;
      if (hasContent === hasUrl)
        fail(
          400,
          "Provide exactly one of content (an .ics file) or url (a feed link)",
        );

      let text: string;
      let source: string;
      if (hasContent) {
        if (typeof input.content !== "string")
          fail(400, "content must be text");
        if (new TextEncoder().encode(input.content).length > ICS_MAX_BYTES)
          fail(413, "The calendar file is larger than 5 MB", "ics-too-large");
        text = input.content;
        source = "ics";
      } else {
        if (typeof input.url !== "string") fail(400, "url must be text");
        let url: URL;
        try {
          url = assertFetchableUrl(input.url);
        } catch (error) {
          if (error instanceof ICSUrlError)
            fail(400, error.message, "ics-url-not-allowed");
          throw error;
        }
        // The browser follows redirects on its own (CORS applies; the
        // server route is where private targets are enforced per hop).
        let response: Response;
        try {
          response = await fetch(input.url, {
            headers: { Accept: "text/calendar, text/plain, */*" },
          });
        } catch {
          fail(
            502,
            `The feed at ${redactUrl(url)} could not be fetched`,
            "ics-fetch-failed",
          );
        }
        if (!response.ok)
          fail(
            502,
            `The feed at ${redactUrl(url)} answered ${response.status}`,
            "ics-fetch-failed",
          );
        text = await response.text();
        if (new TextEncoder().encode(text).length > ICS_MAX_BYTES)
          fail(413, "The calendar feed is larger than 5 MB", "ics-too-large");
        source = redactUrl(url);
      }

      let feed: ReturnType<typeof parseICS>;
      try {
        feed = parseICS(text);
      } catch (error) {
        if (error instanceof ICSFormatError)
          fail(400, error.message, "ics-malformed");
        throw error;
      }

      const s = readState();
      let calendar = (s.calendars ?? []).find(
        (entry) => entry.kind === "imported" && entry.name === name,
      );
      let created = false;
      if (!calendar) {
        calendar = {
          id: newId(),
          name,
          color: R.defaultColor(undefined, "color"),
          kind: "imported",
          revision: 1,
          read_only: true,
          settings: R.settings(undefined, DEFAULT_DEADLINE_SETTINGS),
        };
        s.calendars = [...(s.calendars ?? []), calendar];
        created = true;
      }
      const target = calendar;

      let imported = 0;
      let updated = 0;
      let skipped = feed.skipped;
      const rows = [...(s.events ?? [])];
      for (const row of feed.events) {
        const key = `${row.uid}\u0000${row.recurrence_id ?? ""}`;
        const current = rows.find(
          (entry) =>
            entry.calendar_id === target.id &&
            `${entry.uid}\u0000${entry.recurrence_id ?? ""}` === key,
        );
        try {
          // The same normalized-row gates the server's Events.create/update
          // apply, run before the write so a refused row never touches the
          // stored state (review fix 8: demo parity with the HTTP import).
          assertImportableRow(row, R);
          if (current) {
            const candidate: Record<string, unknown> = {
              title: row.title,
              description: row.description,
              location: row.location,
              starts_at: row.starts_at,
              ends_at: row.ends_at,
              all_day: row.all_day,
              timezone: row.timezone,
              rrule: row.rrule,
              exdates: row.exdates,
              rdates: row.rdates,
              recurrence_id: row.recurrence_id,
              status: row.status,
            };
            const changed = Object.entries(candidate).some(
              ([field, value]) =>
                !sameRemote(value, (current as Record<string, unknown>)[field]),
            );
            if (!changed) continue;
            Object.assign(current, candidate);
            current.revision = current.revision + 1;
            current.updated_at = stamp();
            updated += 1;
          } else {
            const now = stamp();
            rows.push({
              id: newId(),
              calendar_id: target.id,
              uid: row.uid,
              title: row.title,
              description: row.description,
              location: row.location,
              starts_at: row.starts_at,
              ends_at: row.ends_at,
              all_day: row.all_day,
              timezone: row.timezone,
              rrule: row.rrule,
              exdates: row.exdates,
              rdates: row.rdates,
              recurrence_id: row.recurrence_id,
              status: row.status,
              type: "meeting",
              source,
              etag: null,
              revision: 1,
              task_id: null,
              note_path: null,
              created_at: now,
              updated_at: now,
            });
            imported += 1;
          }
        } catch {
          skipped += 1;
        }
      }
      if (created || imported > 0 || updated > 0) {
        s.events = rows;
        writeState(s);
      }
      return {
        calendar: { ...target, settings: { ...target.settings } },
        imported,
        updated,
        skipped,
      };
    },
  };
}
