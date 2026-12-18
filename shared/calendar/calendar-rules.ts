/**
 * Calendar-surface field rules: kinds, statuses, remote-field ownership,
 * settings, colours, zones and event times (calendar plan Task 1, review
 * fixes 3/5/7).
 *
 * Browser-safe: no node imports, no server imports. `makeCalendarRules`
 * binds every throwing validator to the caller's error raiser — the server
 * raises `ApiError`s, the demo double raises its own identical-shape
 * failures — so both enforce the same contract and cannot drift.
 */
import type {
  CalendarKind,
  CalendarSettings,
  EventStatus,
} from "./calendar-types.js";
import { DEFAULT_EVENT_GLYPH, DEFAULT_EVENT_TYPE_DURATION } from "../types.js";
import { isCalendarDate, isOffsetInstant, type Raise } from "./due-date.js";

export type { Raise };

export const CALENDAR_KINDS: CalendarKind[] = ["local", "imported", "deadline"];
/** ICS vocabulary; locally created events default to "confirmed". */
export const EVENT_STATUSES: EventStatus[] = [
  "tentative",
  "confirmed",
  "cancelled",
];
/** Spec default mapping: the due date ends the row, a 30-minute block. */
export const DEFAULT_DEADLINE_SETTINGS: CalendarSettings = {
  deadlinePosition: "end",
  deadlineMinutes: 30,
};
export const DEFAULT_CALENDAR_COLOR = "#6b7280";
/**
 * Fields the remote feed owns. Writes to these against an imported
 * calendar's event are refused with 409; the local link fields
 * (`task_id`, `note_path`) stay writable. Deletion is refused too — an
 * imported row is read-only, not hideable (review fix 4).
 */
export const EVENT_REMOTE_FIELDS = [
  "uid",
  "title",
  "description",
  "location",
  "starts_at",
  "ends_at",
  "all_day",
  "timezone",
  "rrule",
  "exdates",
  "rdates",
  "recurrence_id",
  "status",
  "type",
  "source",
  "etag",
] as const;

/** `Intl` zone probe; an environment without ICU data falls back to a text check. */
const zonesSupported = (() => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: "UTC" });
    return true;
  } catch {
    return false;
  }
})();

/** Feed rows compare structurally: a same-value write is never a refusal. */
export function sameRemote(provided: unknown, current: unknown): boolean {
  return (
    provided === current ||
    (Array.isArray(provided) &&
      Array.isArray(current) &&
      provided.length === current.length &&
      provided.every((v, i) => v === current[i]))
  );
}

/** Date tokens denote the whole final UTC date in an inclusive millisecond range. */
export const inclusiveDayEnd = (midnight: number): number =>
  midnight + 86_400_000 - 1;

/** Range filtering keeps every event overlapping [from, to] (instant bounds). */
export function eventsOverlap(
  event: { starts_at: string; ends_at: string; all_day: boolean },
  from: number | null,
  to: number | null,
): boolean {
  const start = Date.parse(
    event.all_day ? event.starts_at.slice(0, 10) : event.starts_at,
  );
  const end = event.all_day
    ? inclusiveDayEnd(Date.parse(event.ends_at.slice(0, 10)))
    : Date.parse(event.ends_at);
  if (Number.isNaN(start) || Number.isNaN(end)) return false;
  // A reversed window (both bounds present, end before start) admits
  // nothing: the overlap arithmetic alone would still admit an event long
  // enough to span both sides (Task 11 fix round 1).
  if (from !== null && to !== null && from > to) return false;
  if (from !== null && end < from) return false;
  if (to !== null && start > to) return false;
  return true;
}

export function makeCalendarRules(raise: Raise) {
  const requiredText = (value: unknown, name: string): string => {
    if (typeof value !== "string" || !value.trim())
      raise(400, `${name} is required`);
    return value;
  };
  const text = (value: unknown, name: string): string => {
    if (typeof value !== "string") raise(400, `${name} must be text`);
    return value;
  };
  const optionalText = (value: unknown, name: string): string | null => {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string") raise(400, `${name} must be text`);
    return value.trim() ? value : null;
  };
  const textList = (value: unknown, name: string): string[] => {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.some((v) => typeof v !== "string"))
      raise(400, `${name} must be a list of strings`);
    return value;
  };
  const hexColor = (value: unknown, name: string): string => {
    if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value.trim()))
      raise(400, `${name} must be a #rrggbb hex colour`);
    return value.trim();
  };
  const defaultColor = (value: unknown, name: string): string =>
    value === undefined || value === null
      ? DEFAULT_CALENDAR_COLOR
      : hexColor(value, name);
  const kind = (value: unknown): CalendarKind => {
    if (
      typeof value !== "string" ||
      !CALENDAR_KINDS.includes(value as CalendarKind)
    )
      raise(400, "kind must be local, imported or deadline");
    return value as CalendarKind;
  };
  const settings = (
    value: unknown,
    base: CalendarSettings,
  ): CalendarSettings => {
    if (value === undefined || value === null) return { ...base };
    if (typeof value !== "object" || Array.isArray(value))
      raise(400, "settings must be an object");
    const body = value as Record<string, unknown>;
    const position =
      body.deadlinePosition === undefined
        ? base.deadlinePosition
        : body.deadlinePosition;
    if (position !== "end" && position !== "start")
      raise(400, "deadlinePosition must be end or start");
    const minutes =
      body.deadlineMinutes === undefined
        ? base.deadlineMinutes
        : body.deadlineMinutes;
    if (minutes !== 15 && minutes !== 30 && minutes !== 60)
      raise(400, "deadlineMinutes must be 15, 30 or 60");
    return { deadlinePosition: position, deadlineMinutes: minutes };
  };
  const rule = (value: unknown): string | null => {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string") raise(400, "rrule must be text");
    return value;
  };
  const statusOf = (value: unknown): EventStatus => {
    if (value === undefined || value === null) return "confirmed";
    if (
      typeof value !== "string" ||
      !EVENT_STATUSES.includes(value as EventStatus)
    )
      raise(400, `status must be one of ${EVENT_STATUSES.join(", ")}`);
    return value as EventStatus;
  };
  const typeOf = (value: unknown): string => {
    if (value === undefined || value === null) return "meeting";
    if (typeof value !== "string" || !value.trim())
      raise(400, "type must be text");
    return value.trim();
  };
  const sourceOf = (value: unknown): string => {
    if (value === undefined || value === null) return "local";
    if (typeof value !== "string" || !value.trim())
      raise(400, "source must be text");
    return value;
  };
  const timeZoneOf = (value: unknown): string => {
    const tz = typeof value === "string" && value.trim() ? value.trim() : "UTC";
    if (zonesSupported) {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
      } catch {
        raise(400, `timezone must be an IANA zone name, received ${tz}`);
      }
    }
    return tz;
  };
  /**
   * Event times store an absolute instant next to the IANA zone (spec, and
   * review fix 3): a timed event requires an explicit-offset datetime — a
   * floating local timestamp or a date-only value is refused; an all-day
   * event may hold date-only values or offset instants.
   */
  const eventTime = (value: unknown, name: string, allDay: boolean): string => {
    if (typeof value !== "string" || !value.trim())
      raise(400, `${name} is required`);
    if (allDay) {
      if (isCalendarDate(value) || isOffsetInstant(value)) return value;
      raise(
        400,
        `${name} must be a YYYY-MM-DD date or an ISO datetime with an offset for an all-day event`,
      );
    }
    if (!isOffsetInstant(value))
      raise(
        400,
        `${name} must be an ISO datetime with an offset; a timed event stores an absolute instant, not a floating local time or a bare date`,
      );
    return value;
  };
  const assertEventOrder = (startsAt: string, endsAt: string): void => {
    if (Date.parse(endsAt) < Date.parse(startsAt))
      raise(400, "ends_at must not start before starts_at");
  };
  return {
    requiredText,
    text,
    optionalText,
    textList,
    hexColor,
    defaultColor,
    kind,
    settings,
    rule,
    statusOf,
    typeOf,
    sourceOf,
    timeZoneOf,
    eventTime,
    assertEventOrder,
  };
}

/**
 * Event-type field rules (calendar-surface plan, Task 5). Browser-safe like
 * the calendar rules: the server's `EventTypes` store and the demo double
 * (`src/client/demo.ts`) bind the same validators, so neither can drift. Only the
 * create-request fields are validated — `id` (generated by the store) and
 * `builtin` (always false on create; a client can never mint a built-in row)
 * are store decisions, and the delete guards (built-in, in-use) live with
 * the rows they guard in `domain/calendar/calendar.ts` / `src/client/demo.ts` with
 * word-for-word identical messages.
 */
export function makeEventTypeRules(raise: Raise) {
  const nameOf = (value: unknown): string => {
    if (typeof value !== "string" || !value.trim())
      raise(400, "name is required");
    return value;
  };
  /** Absent glyph keeps the documented default; a blank one is refused. */
  const glyphOf = (value: unknown): string => {
    if (value === undefined || value === null || value === "")
      return DEFAULT_EVENT_GLYPH;
    if (typeof value !== "string" || !value.trim())
      raise(400, "glyph must be text");
    return value;
  };
  const colorOf = (value: unknown): string => {
    if (value === undefined || value === null) return DEFAULT_CALENDAR_COLOR;
    if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value.trim()))
      raise(400, "color must be a #rrggbb hex colour");
    return value.trim();
  };
  const durationOf = (value: unknown): number => {
    if (value === undefined || value === null)
      return DEFAULT_EVENT_TYPE_DURATION;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
      raise(400, "duration must be a positive whole number of minutes");
    return value;
  };
  return { nameOf, glyphOf, colorOf, durationOf };
}
