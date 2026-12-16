/**
 * Task due-date and absolute-instant rules for the calendar surface
 * (calendar plan Task 1, review fixes 2/3/6).
 *
 * Browser-safe: no node imports, no server imports. The server routes and
 * the demo double bind these rules to their own error raiser, so both
 * enforce the identical contract word for word and cannot drift again.
 */

/** `YYYY-MM-DD` — the all-day shape. */
export const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
/**
 * ISO datetime with an explicit offset (`Z` or `±HH:MM`); a floating local
 * timestamp or a date-only value never passes.
 */
export const OFFSET_DATETIME_SHAPE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

/** How a rule violation is raised. Each caller binds its own error type. */
export type Raise = (status: number, message: string, code?: string) => never;

/**
 * A real calendar date: the shape first, then month length — `2026-02-30`
 * and `2026-02-29` (non-leap) fail, `2028-02-29` passes.
 */
export function isCalendarDate(value: string): boolean {
  if (!DATE_SHAPE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
  );
}

/**
 * The offset token itself must identify a real instant boundary: `Z`, or
 * `±HH:MM` with hours 00-23 and minutes 00-59 — `+99:99`, `+01:99` and
 * `+24:00` are all refused. The supplied token is preserved, never rewritten.
 */
export function isOffsetToken(offset: string): boolean {
  if (offset === "Z") return true;
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
  if (!match) return false;
  return Number(match[2]) <= 23 && Number(match[3]) <= 59;
}

/**
 * An absolute instant: the datetime shape with an explicit offset, a real
 * calendar date, real clock components, a valid offset token, and a value
 * that parses to a finite instant.
 */
export function isOffsetInstant(value: string): boolean {
  if (!OFFSET_DATETIME_SHAPE.test(value)) return false;
  const [datePart, clockPart] = value.split("T");
  if (!isCalendarDate(datePart)) return false;
  const clock = clockPart.replace(/(Z|[+-]\d{2}:\d{2})$/, "");
  const offsetMatch = /(Z|[+-]\d{2}:\d{2})$/.exec(clockPart);
  const [hours, minutes, seconds = "0"] = clock.split(":");
  const secs = Number((seconds ?? "0").split(".")[0] ?? "0");
  return (
    Number(hours) <= 23 &&
    Number(minutes) <= 59 &&
    secs <= 59 &&
    offsetMatch !== null &&
    isOffsetToken(offsetMatch[1]) &&
    !Number.isNaN(Date.parse(value))
  );
}

/**
 * Legacy task rows gain the two required fields without touching anything
 * else (review fix 6): a pre-calendar `tasks.json` row reads back as
 * `dueAt: null, dueAllDay: false` instead of leaking `undefined` through the
 * public `Task` shape.
 */
export function normalizeTaskRow<
  T extends { dueAt?: string | null; dueAllDay?: boolean },
>(task: T): T & { dueAt: string | null; dueAllDay: boolean } {
  return {
    ...task,
    dueAt: task.dueAt ?? null,
    dueAllDay: task.dueAllDay ?? false,
  };
}

export function makeDueRules(raise: Raise) {
  return {
    /**
     * The one due-date shape rule: when `dueAllDay` is true the value must be
     * a real `YYYY-MM-DD` date; when false it must be an offset instant. The
     * supplied token is validated, never silently corrected.
     */
    assertDue(dueAt: string, dueAllDay: boolean): void {
      if (dueAllDay) {
        if (!isCalendarDate(dueAt))
          raise(
            400,
            "A date-only dueAt (YYYY-MM-DD) is required when dueAllDay is true",
          );
        return;
      }
      if (!isOffsetInstant(dueAt))
        raise(
          400,
          "An ISO datetime with an offset is required when dueAllDay is false; use YYYY-MM-DD with dueAllDay true for a date-only due",
        );
    },
  };
}
