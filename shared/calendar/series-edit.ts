/**
 * Series-edit algebra (calendar plan Task 8): the row operations behind the
 * scoped series edits — "this event" (a RECURRENCE-ID exception row) and
 * "this and future" (a series split with a new UID and a closed head) —
 * shared by the server (`domain/calendar/calendar.ts`) and the demo double
 * (`src/client/demo-calendar.ts`) so the two backends cannot drift, exactly like
 * the Task 1 field rules and the Task 7 listing pipeline they sit beside.
 *
 * The recurrence engine itself stays in `shared/calendar/recurrence.ts` (Task 7):
 * `findOccurrence` resolves an occurrence identity through `expandEvent`,
 * `applySeriesSplit` reuses `splitSeries` for the head/tail computation and
 * `storedIdentity` normalizes identities — this module only decides which
 * rows the operations produce and how existing exception rows ride a split.
 * The operations are pure and deterministic: callers inject the id/UID
 * generators and the clock, identical inputs produce identical results, and
 * the input rows are never mutated.
 *
 * Contract details the callers rely on:
 * - "This event" produces a fresh row on the master's UID carrying the
 *   occurrence identity (`recurrence_id`), the occurrence's own shape
 *   (unless the edit moves it), and no recurrence of its own: suppression
 *   works purely through the listing pipeline's override index. One
 *   identity on one UID carries exactly one replacement —
 *   `findExceptionSibling` detects an already-filed one (including
 *   equivalent offset serializations of the same instant) so the calling
 *   routes can refuse a duplicate. The master row keeps every field; the
 *   CALLER owns the revision bookkeeping it wants on the series (the server
 *   routes bump it).
 * - "This and future" delegates the boundary to `splitSeries` — the head
 *   closes with an `UNTIL` one second (one day for all-day rows) before the
 *   anchor, the tail carries the remaining COUNT — then overrides the
 *   engine-generated identity with the caller's and re-points exception
 *   ROWS (same calendar and UID, a `recurrence_id`) by the ORIGINAL split's
 *   partition: the stop identity is the split point itself, in the same
 *   shape `splitSeries` used for its own additions (the caller's instant
 *   for timed rows, the date identity for all-day rows). Rows on the tail's
 *   side of that boundary ride the tail even when they precede the (possibly
 *   edited) tail start. An identity the engine cannot normalize, or one
 *   whose kind differs from the boundary's, stays with the head, matching
 *   `splitSeries`'s own routing of unparseable tokens — the row keeps
 *   suppressing whatever candidates its side covers, and never silently
 *   vanishes. A tail whose DTSTART the edit genuinely MOVED (a different
 *   NORMALIZED identity — a forward or backward move corrupts the original
 *   partition) is refused outright: the operation throws
 *   `series-split-move-unsupported` and nothing is stored; equivalent
 *   instant serializations of the same anchor are not a move and pass.
 */

import type { Event } from "./calendar-types.js";
import { expandEvent, splitSeries, storedIdentity } from "./recurrence.js";

/** The event fields a scoped series edit may set (validated by the caller). */
export type SeriesEditFields = Partial<
  Pick<
    Event,
    | "title"
    | "description"
    | "location"
    | "starts_at"
    | "ends_at"
    | "all_day"
    | "timezone"
    | "status"
    | "type"
    | "task_id"
    | "note_path"
  >
>;

/** The occurrence shape a listing renders for one instance. */
export type OccurrenceShape = {
  starts_at: string;
  ends_at: string;
  recurrence_id: string;
};

/**
 * A series master: a single stored row that carries occurrences — a rule,
 * or scheduled additions without one. Exception rows (own `recurrence_id`,
 * no rule and no additions) are ordinary editable rows, not masters.
 */
export const isSeriesMaster = (event: Event): boolean =>
  event.recurrence_id === null &&
  (event.rrule !== null ||
    (Array.isArray(event.rdates) && event.rdates.length > 0));

/** Deleting an individual exception leaves its master and siblings intact. */
export function withoutEvent(rows: Event[], event: Event): Event[] {
  const series = isSeriesMaster(event);
  return rows.filter(
    (row) =>
      row.id !== event.id &&
      !(
        series &&
        row.calendar_id === event.calendar_id &&
        row.uid === event.uid &&
        row.recurrence_id !== null
      ),
  );
}

/**
 * The occurrence of `master` whose identity the token names, in the exact
 * shape expansion renders it. The window is bounded and both identities are
 * normalized through `storedIdentity`, so an equivalent serialization of the
 * same instant (offset form, floating form, date) still resolves. Returns
 * null when the token is unreadable or names no reachable instance.
 */
export function findOccurrence(
  master: Event,
  occurrence: string,
): OccurrenceShape | null {
  const want = storedIdentity({ ...master, recurrence_id: occurrence });
  if (want === null) return null;
  const at = want.startsWith("i")
    ? Number(want.slice(1))
    : Date.parse(want.slice(1));
  // Query the exact instant. Earlier overlapping instances must not consume
  // the result slot before the requested identity, even in a dense series.
  const [match] = expandEvent(
    master,
    at,
    at,
    1,
    (candidate) =>
      storedIdentity({ ...master, recurrence_id: candidate.recurrence_id }) !==
      want,
  );
  return match ?? null;
}

/**
 * An already-filed replacement for the same occurrence on the master's UID:
 * identities normalize through `storedIdentity`, so an equivalent offset
 * serialization of one instant is still the same occurrence. The calling
 * routes refuse to file a second replacement over one identity.
 */
export function findExceptionSibling(
  rows: Event[],
  master: Event,
  recurrenceId: string,
): Event | null {
  const want = storedIdentity({ ...master, recurrence_id: recurrenceId });
  if (want === null) return null;
  return (
    rows.find(
      (row) =>
        row.id !== master.id &&
        row.calendar_id === master.calendar_id &&
        row.uid === master.uid &&
        row.recurrence_id !== null &&
        storedIdentity(row) === want,
    ) ?? null
  );
}

/**
 * "This event": the replacement row for one occurrence. Same calendar and
 * UID (the exception suppresses through identity, not exdate), the
 * occurrence's own start/end unless the edit moves them, no recurrence of
 * its own, and revision 1 with fresh stamps.
 */
export function exceptionRow(args: {
  master: Event;
  occurrence: OccurrenceShape;
  fields: SeriesEditFields;
  id: () => string;
  now: string;
}): Event {
  return {
    ...args.master,
    ...args.fields,
    id: args.id(),
    recurrence_id: args.occurrence.recurrence_id,
    rrule: null,
    exdates: [],
    rdates: [],
    revision: 1,
    created_at: args.now,
    updated_at: args.now,
    starts_at: args.fields.starts_at ?? args.occurrence.starts_at,
    ends_at: args.fields.ends_at ?? args.occurrence.ends_at,
  };
}

export type SeriesSplit = {
  /** The closed master row — replaces the stored master (same id). */
  head: Event;
  /** The new tail series: caller-injected id and UID, remaining rule, revision 1. */
  tail: Event;
  /** Existing exception rows re-pointed to the tail's UID. */
  repointed: Event[];
};

/**
 * "This and future": split the master at the occurrence (`splitSeries` snaps
 * forward when the point falls between instances and throws when the rule
 * cannot reach it — callers map the throw to a client error), then re-point
 * exception rows by the ORIGINAL split's partition. The head keeps the
 * master's row verbatim apart from the caller's revision bump; the tail
 * carries the edited fields on top of the split shape, with the caller's
 * identity overriding the engine-generated one — identical inputs produce
 * identical rows, and no input row is mutated. A field-driven start moves
 * the tail's DTSTART (the rule re-anchored on it); the head's `UNTIL`
 * boundary is untouched by the edit.
 */
export function applySeriesSplit(args: {
  master: Event;
  rows: Event[];
  occurrence: string | number;
  fields: SeriesEditFields;
  id: () => string;
  uid: () => string;
  now: string;
}): SeriesSplit {
  const { master, rows, fields, now } = args;
  const { head, tail } = splitSeries(master, args.occurrence);
  // The engine's own tail anchor — captured BEFORE the fields edit, since a
  // moved start re-anchors the rule and would otherwise strand that
  // occurrence (checked below).
  const tailAnchorStart = tail.starts_at;
  const headRow: Event = {
    ...head,
    revision: master.revision + 1,
    updated_at: now,
  };
  const tailRow: Event = {
    ...tail,
    ...fields,
    id: args.id(),
    uid: args.uid(),
    created_at: now,
    updated_at: now,
    starts_at: fields.starts_at ?? tail.starts_at,
    ends_at: fields.ends_at ?? tail.ends_at,
  };
  // Exception rows ride the side that still holds the candidates they
  // replace, by the ORIGINAL split's partition — the same stop identity
  // `splitSeries` used for its own rule-anchor and addition routing, not
  // the (possibly edited) tail start. For an all-day series the engine
  // reduces the split point to its event-zone DATE before anything else,
  // so an explicit datetime (or numeric-instant) occurrence must
  // normalize into the same date domain here — a raw `i` identity must
  // never bypass `d` routing. Timed boundaries compare instants; a
  // foreign kind or an identity the engine cannot normalize stays with
  // the head (never reinterpreted).
  let stop: string | null = null;
  if (master.all_day) {
    const zone = master.timezone;
    if (typeof args.occurrence === "string") {
      const dateOnly = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(
        args.occurrence.trim(),
      );
      const at = Date.parse(args.occurrence);
      // A date token names its own day; a datetime token names the event-
      // zone day its instant falls on — exactly the engine's conversion.
      const date =
        dateOnly !== null && !dateOnly[0].includes("T")
          ? `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`
          : Number.isNaN(at)
            ? null
            : zoneDateOf(zone, at);
      if (date !== null) stop = `d${date}`;
    } else if (Number.isFinite(args.occurrence)) {
      stop = `d${zoneDateOf(zone, args.occurrence)}`;
    }
  } else {
    const at =
      typeof args.occurrence === "number"
        ? args.occurrence
        : Date.parse(args.occurrence);
    if (!Number.isNaN(at)) stop = `i${at}`;
  }
  const repointed: Event[] = [];
  if (stop !== null) {
    for (const row of rows) {
      if (
        row.id === master.id ||
        row.calendar_id !== master.calendar_id ||
        row.uid !== master.uid ||
        row.recurrence_id === null
      )
        continue;
      const identity = storedIdentity(row);
      if (identity === null || identity[0] !== stop[0]) continue;
      // Instant identities compare numerically (fixed-width dates survive a
      // lexicographic compare; raw millisecond strings do not).
      const atLeast =
        identity[0] === "i"
          ? Number(identity.slice(1)) >= Number(stop.slice(1))
          : identity.slice(1) >= stop.slice(1);
      if (!atLeast) continue;
      repointed.push({
        ...row,
        uid: tailRow.uid,
        revision: row.revision + 1,
        updated_at: now,
      });
    }
  }
  // A moved tail DTSTART re-anchors the tail's rule and corrupts the
  // original partition — a forward move strands boundary replacements, a
  // backward move duplicates the head's side and drops the last tail
  // instance — and per-row rule validation cannot catch that cross-row
  // corruption. Identity remapping is explicitly deferred, so ANY
  // genuinely moved tail start is refused: callers answer 400
  // `split-move-unsupported` with no mutation. "Moved" compares
  // NORMALIZED identities, not strings — equivalent instant
  // serializations (ISO milliseconds vs an explicit +00:00 offset, the
  // same date for all-day rows) are the same anchor and stay allowed.
  if (
    fields.starts_at !== undefined &&
    fields.starts_at !== tailAnchorStart &&
    storedIdentity({ ...tail, recurrence_id: tailAnchorStart }) !==
      storedIdentity({ ...tail, recurrence_id: fields.starts_at })
  )
    throw new Error(
      `series-split-move-unsupported: moving the tail's start from ${tailAnchorStart} to ${String(
        fields.starts_at,
      )} re-anchors its rule and would duplicate or drop occurrences of the original partition; move the time from the resulting series instead`,
    );
  return { head: headRow, tail: tailRow, repointed };
}

/** A padded ISO date for the event-zone day an instant belongs to. */
function zoneDateOf(zone: string, at: number): string | null {
  if (!Number.isFinite(at)) return null;
  const readable = new Intl.DateTimeFormat("en-US", {
    timeZone: zone && zone.trim() ? zone : "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  try {
    const parts = readable.formatToParts(new Date(at));
    const value = (type: string): number =>
      Number(parts.find((part) => part.type === type)?.value ?? "0");
    const year = value("year");
    const month = value("month");
    const day = value("day");
    if (!year || !month || !day) return null;
    return `${String(year).padStart(4, "0")}-${String(month).padStart(
      2,
      "0",
    )}-${String(day).padStart(2, "0")}`;
  } catch {
    return null;
  }
}
