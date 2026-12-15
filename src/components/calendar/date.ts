/**
 * Pure date and occurrence helpers for the Kanban calendar renderers
 * (calendar plan Task 3). The renderer displays events exactly as the server
 * returns them: this module only derives *display spans* from the stored
 * tokens (all-day rows stay date-based, timed events are absolute instants
 * shown in the browser's zone). No `Task.dueAt` reads (deadline rows arrive
 * with Task 10), no client-side RRULE expansion (Task 7 owns expansion; a
 * series master shows only where its stored span overlaps the range).
 *
 * All-day rows follow the server's stored semantics: `ends_at` names the last
 * covered day (a one-day row stores the same date twice), so the display end
 * is the following day, exclusive.
 */
import type { Event } from "../../../shared/types";

export type CalendarLayout = "month" | "week" | "day" | "agenda";

/** Half-open display window `[start, end)` a renderer shows. */
export type VisibleRange = { start: Date; end: Date };

/**
 * One displayable occurrence. A non-expanding renderer yields one entry per
 * event, clipped to the visible range; Task 7's server expansion slots into
 * the same shape.
 */
export type Occurrence = {
  event: Event;
  start: Date;
  /** Exclusive end. */
  end: Date;
};

/** Working window of the hour grids. The plan pins 07:00–22:00. */
export type WorkingHours = { start: number; end: number };

export const DEFAULT_WORK_HOURS: WorkingHours = { start: 7, end: 22 };

export const DAY_MS = 86_400_000;

/** Calendar colour fallback when a calendar row is missing from the fetch. */
export const FALLBACK_CALENDAR_COLOR = "#6aa6ff";

/* ------------------------------- basics -------------------------------- */

/** Local midnight of a Date — never a UTC shift. */
export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/**
 * Move whole months, keeping the day of month where the destination has one.
 * Jan 31 + 1 month is Feb 28/29, not Mar 3 (the Date constructor would roll
 * the day over); Mar 31 - 1 month is Feb 28, not March 3. Time-of-day is
 * preserved — only the calendar date is clamped.
 */
export function addMonths(date: Date, months: number): Date {
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(
    target.getFullYear(),
    target.getMonth() + 1,
    0,
  ).getDate();
  return new Date(
    target.getFullYear(),
    target.getMonth(),
    Math.min(date.getDate(), lastDay),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  );
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** `YYYY-MM-DD` key of a local date. */
export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-` +
    `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  );
}

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** `HH:MM` in the browser's zone. */
export function formatTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `HH:00` label for an hour number. */
export function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

/** Monday-anchored week start; the month grid anchors on the same rule. */
export function startOfWeek(date: Date): Date {
  const day = startOfDay(date);
  return addDays(day, -((day.getDay() + 6) % 7));
}

/*
 * Tokens: timed events store absolute instants with an offset; all-day
 * events store date-only values (or, historically, offset instants). A
 * date-only token must never shift zones: it parses to the local date it
 * names, and an instant token keeps the zone its offset encodes.
 *
 * Two matchers, deliberately not one: `DATE_ONLY` anchors the whole token
 * (only pure calendar dates get local-midnight parsing — an instant token
 * must keep its wall time, so "…T09:30…Z" can never match it), while
 * `DATE_PREFIX` reads just the leading date of an all-day token whose
 * historical shape is an offset instant.
 */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})/;

function dateFromParts(match: RegExpExecArray): Date {
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** The calendar date an all-day token names, as a local date. */
function calendarDate(token: string): Date | null {
  const match = DATE_PREFIX.exec(token ?? "");
  if (!match) return null;
  return dateFromParts(match);
}

/** Parse one stored time token, or null when absent/unparsable. */
export function parseEventMoment(token: string): Date | null {
  if (!token) return null;
  if (DATE_ONLY.test(token)) {
    const match = DATE_PREFIX.exec(token);
    return match ? dateFromParts(match) : null;
  }
  const ms = Date.parse(token);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

/* ------------------------------ spans ---------------------------------- */

/**
 * The display span of one event. All-day rows stay date-based: the last
 * covered day is the calendar date the `ends_at` token names, and the
 * exclusive end is the next day. Timed events use the stored instants; a
 * degenerate span widens to 30 minutes so a zero-length row still draws.
 */
export function eventSpan(event: Event): Occurrence | null {
  const start = parseEventMoment(event.starts_at);
  if (!start) return null;
  if (event.all_day) {
    const startDay = calendarDate(event.starts_at) ?? startOfDay(start);
    const endDay = calendarDate(event.ends_at ?? "") ?? startDay;
    const end = addDays(endDay, 1);
    return {
      event,
      start: startDay,
      end: end.getTime() > startDay.getTime() ? end : addDays(startDay, 1),
    };
  }
  let end = parseEventMoment(event.ends_at);
  if (!end || end.getTime() <= start.getTime())
    end = new Date(start.getTime() + 30 * 60_000);
  return { event, start, end };
}

/** Display order: all-day rows first, then start, end, title. */
export function orderOccurrences(a: Occurrence, b: Occurrence): number {
  const aAllDay = a.event.all_day ? 0 : 1;
  const bAllDay = b.event.all_day ? 0 : 1;
  if (aAllDay !== bAllDay) return aAllDay - bAllDay;
  return (
    a.start.getTime() - b.start.getTime() ||
    a.end.getTime() - b.end.getTime() ||
    a.event.title.localeCompare(b.event.title)
  );
}

/**
 * The events the renderer shows for one visible window. Cancelled rows are
 * skipped (an ICS status, not hidden data — the server may still return
 * them). Everything is clipped into `[range.start, range.end)` so per-day
 * bucketing stays bounded to the visible cells; clipping only shapes the
 * display, the stored tokens are never rewritten.
 */
export function expandVisible(
  events: Event[],
  range: VisibleRange,
): Occurrence[] {
  const out: Occurrence[] = [];
  for (const event of events) {
    if (event.status === "cancelled") continue;
    const span = eventSpan(event);
    if (!span) continue;
    if (!(span.start < range.end && span.end > range.start)) continue;
    out.push({
      event,
      start: span.start > range.start ? span.start : range.start,
      end: span.end < range.end ? span.end : range.end,
    });
  }
  return out.sort(orderOccurrences);
}

/**
 * Does an occurrence overlap the local day starting at `dayStart`? The day
 * ends at the next local midnight built with `addDays` — never midnight plus
 * 24 elapsed hours, which would cut the last hour off a 25-hour fall-back
 * day and stretch a 23-hour spring-forward day.
 */
export function dayContains(occurrence: Occurrence, dayStart: Date): boolean {
  const dayEnd = addDays(dayStart, 1).getTime();
  return (
    occurrence.start.getTime() < dayEnd &&
    occurrence.end.getTime() > dayStart.getTime()
  );
}

/**
 * Wall-clock minutes since local midnight for an instant as shown in the
 * display zone. Grid coordinates derived from this survive DST: the wall
 * clock is what the hour ruler shows, so a 09:00 instant on a day whose
 * offset changed at 02:00 sits at the 09:00 ruler position — elapsed
 * milliseconds since midnight would place it an hour off.
 */
export function wallMinutes(instant: Date): number {
  return (
    instant.getHours() * 60 +
    instant.getMinutes() +
    instant.getSeconds() / 60 +
    instant.getMilliseconds() / 60000
  );
}

/** `HH:MM` label for a minutes-of-day wall position; fractional minutes
 * (second-bearing instants) floor to keep minute 60 impossible. */
export function formatWallMinutes(minutes: number): string {
  const total = Math.floor(minutes);
  const hours = Math.floor(total / 60);
  const mins = total - hours * 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

/* ------------------------------- ranges -------------------------------- */

/**
 * The month grid: 42 cells, Monday start, the anchor's month always in the
 * middle four rows.
 */
export function buildMonthGrid(anchor: Date): Date[] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = startOfWeek(first);
  return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
}

/** The visible window of one layout anchored on one date. */
export function layoutRange(
  layout: CalendarLayout,
  anchor: Date,
): VisibleRange {
  if (layout === "month") {
    const grid = buildMonthGrid(anchor);
    return { start: grid[0], end: addDays(grid[0], 42) };
  }
  if (layout === "week") {
    const start = startOfWeek(anchor);
    return { start, end: addDays(start, 7) };
  }
  if (layout === "day") {
    const start = startOfDay(anchor);
    return { start, end: addDays(start, 1) };
  }
  const start = startOfDay(anchor);
  return { start, end: addDays(start, 30) };
}

/**
 * The range the Kanban surface must fetch to feed every layout around an
 * anchor: the month grid (the widest layout) plus the 30-day agenda, each
 * padded by a day so all-day tokens — date-only values parse as their own
 * midnight — stay inside the server's instant-bounded overlap filter in any
 * browser zone.
 */
export function calendarFetchRange(anchor: Date): {
  from: string;
  to: string;
} {
  const grid = buildMonthGrid(anchor);
  const gridEnd = addDays(grid[0], 42).getTime();
  const agendaEnd = addDays(startOfDay(anchor), 30).getTime();
  const end = Math.max(gridEnd, agendaEnd);
  return {
    from: new Date(grid[0].getTime() - DAY_MS).toISOString(),
    to: new Date(end + DAY_MS).toISOString(),
  };
}

/* --------------------------- overlap lanes ----------------------------- */

/** One timed event's lane placement inside a single day column. */
export function occurrenceKey({ event }: Occurrence): string {
  return JSON.stringify([event.id, event.recurrence_id]);
}

export type LanePlacement = {
  occurrence: Occurrence;
  lane: number;
  lanes: number;
};

/**
 * Overlap lanes for one day's timed events. Events sharing time (end after
 * the next one's start) spread across lanes; an event whose start lands on
 * or after a lane's current end reuses that lane. `lanes` on every entry is
 * the column's total lane count. Sorted copies only — the input is untouched.
 */
export function layoutDay(entries: Occurrence[]): LanePlacement[] {
  const laneEnds: number[] = [];
  const placed: LanePlacement[] = [];
  const ordered = [...entries].sort(
    (a, b) =>
      a.start.getTime() - b.start.getTime() ||
      b.end.getTime() - a.end.getTime() ||
      a.event.id.localeCompare(b.event.id),
  );
  for (const entry of ordered) {
    const startMs = entry.start.getTime();
    let lane = laneEnds.findIndex((end) => end <= startMs);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(entry.end.getTime());
    } else {
      laneEnds[lane] = entry.end.getTime();
    }
    placed.push({ occurrence: entry, lane, lanes: 1 });
  }
  const lanes = Math.max(1, laneEnds.length);
  return placed.map((placement) => ({ ...placement, lanes }));
}

/* ------------------------------- colours ------------------------------- */

/**
 * Calendar chips derive their background from the calendar colour at a fixed
 * alpha; the colour bar stays calendar-based (spec: no project colours).
 * `#rrggbb` is the only shape the server accepts, so the parse is total;
 * anything else falls back to the token default.
 */
export function withAlpha(hex: string, alpha: number): string {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex ?? "");
  if (!match) return hex;
  const value = Number.parseInt(match[1], 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}
