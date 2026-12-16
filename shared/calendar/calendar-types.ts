/* ------------------------------------------------------------------ *
 * Calendar surface types (calendar-surface plan, Task 1)
 *
 * Re-exported from `shared/types.ts` so every existing import path keeps
 * working; the record field names follow the calendar spec verbatim
 * (snake_case on the wire). Events overlap the visible range in the list
 * filter; RRULE expansion arrives later in the plan. No Project field, no
 * people: events link `task_id` and `note_path` only.
 * ------------------------------------------------------------------ */

export type CalendarKind = "local" | "imported" | "deadline";
export type CalendarSettings = {
  deadlinePosition: "end" | "start";
  deadlineMinutes: 15 | 30 | 60;
};
export type Calendar = {
  id: string;
  name: string;
  color: string;
  kind: CalendarKind;
  /**
   * Bumped on every calendar mutation; `PATCH` and `DELETE /calendars/:id`
   * must carry it and a stale value answers 409 (spec: every mutation carries
   * a revision or ETag).
   */
  revision: number;
  read_only: boolean;
  settings: CalendarSettings;
};
export type EventStatus = "tentative" | "confirmed" | "cancelled";
/**
 * Event type row (Task 5 seeds the built-ins); `Event.type` is its id.
 * `revision` gates the destructive delete (every write is revision-checked —
 * plan Global Constraint 19): DELETE carries the row's current revision and a
 * stale or missing token answers 409 without deleting. There is no update
 * path, so the revision stays at its create/seed value until removal.
 */
export type EventType = {
  id: string;
  name: string;
  glyph: string;
  color: string;
  duration: number;
  revision: number;
  builtin: boolean;
};
export type Event = {
  id: string;
  calendar_id: string;
  uid: string;
  title: string;
  description: string;
  location: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  rrule: string | null;
  exdates: string[];
  rdates: string[];
  recurrence_id: string | null;
  status: EventStatus;
  /** Local/UI-side type id, default "meeting"; the `?type=` filter key. */
  type: string;
  source: string;
  etag: string | null;
  revision: number;
  task_id: string | null;
  note_path: string | null;
  created_at: string;
  updated_at: string;
};
export type CalendarCreateRequest = {
  name: string;
  color?: string;
  kind?: CalendarKind;
  read_only?: boolean;
  settings?: Partial<CalendarSettings>;
};
/** kind and read_only follow the calendar's origin and are never patchable. */
export type CalendarUpdateRequest = {
  name?: string;
  color?: string;
  settings?: Partial<CalendarSettings>;
};
export type EventListOptions = {
  from?: string;
  to?: string;
  calendar?: string;
  type?: string;
  q?: string;
};
export type EventCreateRequest = {
  calendar_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  uid?: string;
  description?: string;
  location?: string;
  all_day?: boolean;
  timezone?: string;
  rrule?: string | null;
  exdates?: string[];
  rdates?: string[];
  recurrence_id?: string | null;
  status?: EventStatus;
  type?: string;
  source?: string;
  etag?: string | null;
  task_id?: string | null;
  note_path?: string | null;
};
/** The remote-feed fields (uid, source, etag) ride create/import, not PATCH. */
export type EventUpdateRequest = {
  title?: string;
  description?: string;
  location?: string;
  starts_at?: string;
  ends_at?: string;
  all_day?: boolean;
  timezone?: string;
  rrule?: string | null;
  exdates?: string[];
  rdates?: string[];
  recurrence_id?: string | null;
  status?: EventStatus;
  type?: string;
  task_id?: string | null;
  note_path?: string | null;
};

/**
 * The fields a scoped series edit ("this event" / "this and future" / "all")
 * may set; recurrence fields are intentionally absent — an exception row is
 * non-recurring, the split's boundary follows the master's rule, and "all"
 * edits the master through the ordinary event update (which accepts rules).
 */
export type EventSeriesEditFields = {
  title?: string;
  description?: string;
  location?: string;
  starts_at?: string;
  ends_at?: string;
  all_day?: boolean;
  timezone?: string;
  status?: EventStatus;
  type?: string;
  task_id?: string | null;
  note_path?: string | null;
};

/** "This event": one occurrence is excepted from the series (Task 8). */
export type EventExceptionRequest = EventSeriesEditFields & {
  /** The occurrence token naming the instance (its `recurrence_id`). */
  occurrence: string;
};

/** "This and future": the series splits at this occurrence (Task 8). */
export type EventSplitRequest = EventSeriesEditFields & {
  /** The occurrence token naming the split instance (or any instant in it). */
  occurrence: string;
};

/** The split answer: the closed master and the new tail series (new UID). */
export type SeriesSplitResult = {
  head: Event;
  tail: Event;
};

/**
 * ICS import (Task 6): an uploaded file's text or a feed URL — exactly one
 * of the two — imported as a read-only snapshot calendar under `name`.
 */
export type ImportCalendarRequest = {
  name: string;
  content?: string;
  url?: string;
};

/** The import answer: the calendar plus what the feed did to its rows. */
export type ImportCalendarResult = {
  calendar: Calendar;
  /** Rows the import created. */
  imported: number;
  /** Existing rows the feed refreshed (an unchanged row counts in neither). */
  updated: number;
  /** Feed rows dropped (unreadable, UID-less, or refused by a write gate). */
  skipped: number;
};
