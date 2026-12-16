/**
 * RRULE expansion, validation and series split for the calendar surface
 * (calendar plan Task 7, fix round 1).
 *
 * `ical.js` owns the recurrence grammar: `ICAL.Recur.iterator` generates the
 * candidate sequence for `FREQ`/`INTERVAL`/`COUNT`/`UNTIL`/`BYDAY`/
 * `BYMONTHDAY`/`BYMONTH`/`BYSETPOS`/`WKST` — month-end skips, ordinal BYDAY
 * and BYSETPOS selection are the vetted library's, never hand-rolled here.
 * `COUNT` and `UNTIL` are stripped from the parsed rule and applied here so
 * they operate on absolute instants under one transition policy; everything
 * else is the library's. This module owns the rest of the contract:
 *
 * - Zone math. A stored event keeps an absolute instant (`starts_at`) next
 *   to an IANA zone. Iteration runs on wall-clock fields in the event's
 *   zone; each wall candidate maps back to absolute instants through Intl,
 *   with one explicit transition policy everywhere: a wall time that occurs
 *   twice resolves to its earliest instant, and a wall time that never
 *   occurs (spring-forward gap) is skipped — rule-generated instances in a
 *   gap are dropped and do not spend COUNT. Instance ends stay valid by
 *   construction: an instance's end is its start plus the master's absolute
 *   duration, so a duration spanning a fall-back transition is preserved as
 *   an absolute interval on every instance and zero-duration instances are
 *   never invented. A zone Intl cannot resolve falls back to UTC.
 * - Identity. Timed occurrences are identified by their absolute instant —
 *   two instants that share a folded wall clock stay distinct — and all-day
 *   occurrences by their calendar date. `recurrence_id` is that identity in
 *   the stored shape (offset instant / `YYYY-MM-DD`): the value exceptions
 *   are filed under.
 * - Exceptions and additions. `exdates`/`rdates` accept the RFC compact form
 *   (`20260323T090000Z`), ISO datetimes with or without an offset, and plain
 *   dates. A token with an explicit offset (or an all-day date) holds its
 *   own identity; a floating datetime resolves at the earliest instant of
 *   its wall time in the event zone. A date token on a timed series is a
 *   lenient import form: it excludes every instance whose wall date
 *   matches. Unparseable tokens are skipped during expansion.
 * - `FREQ=YEARLY` without expansion rule parts gains its DTSTART month/day
 *   for iteration (`BYMONTH`/`BYMONTHDAY`, the RFC-explicit equivalent), so
 *   an implicit leap-day series skips non-leap years instead of rolling
 *   into March.
 * - Budget and honesty: a range walk seeks analytically near the queried
 *   window — only for dense rules without COUNT or BY* parts — and walks
 *   the rule's own history otherwise, up to a resource guard that fails
 *   loudly instead of truncating. The caller's budget counts accepted
 *   results after exception suppression. A stored rule the library rejects
 *   at validation or mid-walk expands to nothing (an explicit read-error
 *   policy) rather than failing a whole listing; only the named
 *   resource-exhaustion error still throws.
 * - Series split. The tail is anchored on the first rule occurrence at or
 *   after the split identity — never on an RDATE, so the split never
 *   restarts or re-phases the schedule (weekdays, week grid and month/year
 *   patterns are unchanged); additions at or after the split ride the tail
 *   as `rdates`, even when they precede the tail's own start, and an
 *   additions-only tail is representable. The head is closed with a
 *   standards-compatible `UNTIL` (UTC for zoned timed rows, a date for
 *   all-day rows); exclusions stay with the side that still holds the
 *   instances they mask, and raw tokens are partitioned, never dropped.
 * - `expandEventRange` is the shared ranged-listing pipeline (exception
 *   suppression, query budget, ordering) used by the server and the demo
 *   double so the two cannot drift.
 *
 * Rules are made to validate first (`validateRRule` fails with the failing
 * token); expansion is defensive about unusable stored rows and throws only
 * on resource exhaustion or a caller's programming error. Browser-safe: no
 * node imports, so the demo double and the calendar renderers share this
 * engine.
 */

import ICAL from "ical.js";
import { eventsOverlap, inclusiveDayEnd } from "./calendar-rules.js";
import type { Event } from "./calendar-types.js";

/**
 * The plan's expansion cap: at most 1,000 occurrences per expansion query,
 * shared across every series the query expands.
 */
export const MAX_OCCURRENCES_PER_QUERY = 1000;

/** Defensive per-series ceiling applied in addition to the query budget. */
export const MAX_OCCURRENCES_PER_SERIES = 1000;

/**
 * Resource guard for one walking pass. A walk that legitimately needs more
 * than this many candidates throws a named error instead of returning a
 * silently truncated result. A validated COUNT may legally exceed this
 * guard (COUNT is accepted up to 1,000,000), so an enormous counted series
 * with an equally enormous query window fails loudly rather than walking
 * unbounded — a caller answers with an error, never with a partial set.
 */
const MAX_ITERATIONS_PER_WALK = 100_000;

/** Validation bounds that keep iteration arithmetic safe (RFC sets none). */
const COUNT_VALUE_LIMIT = 1_000_000;
const INTERVAL_VALUE_LIMIT = 1_000_000;

const MS_PER_DAY = 86_400_000;
/** Seek margin: covers any real UTC offset so no in-range instance is skipped. */
const SEEK_MARGIN_MS = MS_PER_DAY + 2 * 3_600_000;

export type Occurrence = {
  /** Instance start — an offset instant, or `YYYY-MM-DD` for all-day series. */
  starts_at: string;
  /** Instance end, same shape as `starts_at`. */
  ends_at: string;
  /** The instance's original start; the value exceptions are filed under. */
  recurrence_id: string;
};

/**
 * Honest accounting of one range expansion (Task 11 fix round 1). The
 * plain listing keeps its semantics; this rides beside it so an
 * availability claim (`calendar.free_busy`) can refuse a read it cannot
 * prove complete.
 */
export type ExpansionStatus = {
  /** The per-query occurrence cap the read ran against. */
  budget: number;
  /** Rows the read returned (expanded + direct, ordered, after filters). */
  accepted: number;
  /** Expandable series skipped entirely because the budget was already full. */
  skippedSeries: number;
  /** Present only when stored series could not be expanded. */
  unreadableSeries?: number;
  /**
   * True only when no series was skipped and no series stopped exactly at
   * its slice of the budget — i.e. the rows contain every visible
   * occurrence the range admits. Unknown completeness reports false.
   */
  complete: boolean;
};

export type RangeExpansion = {
  rows: Event[];
  expansion: ExpansionStatus;
};

export type RRuleValidation = { ok: boolean; error?: string };

/** Zone wall-clock fields — the space recurrence iteration runs in. */
type Wall = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

/* ------------------------------------------------------------------ *
 * Zone plumbing: wall-clock fields <-> instants, through Intl.
 * ------------------------------------------------------------------ */

function zonesSupported(): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: "UTC" });
    return true;
  } catch {
    return false;
  }
}

const hasIntlZones = zonesSupported();
const zoneFormatters = new Map<string, Intl.DateTimeFormat | null>();

function zoneFormatter(zone: string): Intl.DateTimeFormat | null {
  if (!hasIntlZones) return null;
  const cached = zoneFormatters.get(zone);
  const resolved =
    cached !== undefined
      ? cached
      : (() => {
          try {
            return new Intl.DateTimeFormat("en-US", {
              timeZone: zone,
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
              hourCycle: "h23",
            });
          } catch {
            // An unresolvable zone degrades to UTC below, never throws.
            return null;
          }
        })();
  zoneFormatters.set(zone, resolved);
  return resolved;
}

/** Resolve an event zone; anything Intl cannot name reads as UTC. */
function resolvableZone(zone: string): string {
  return typeof zone === "string" && zone.trim() && zoneFormatter(zone.trim())
    ? zone.trim()
    : "UTC";
}

function zoneWall(zone: string, at: number): Wall {
  const formatter = zoneFormatter(zone);
  if (!formatter) {
    const utc = new Date(at);
    return {
      year: utc.getUTCFullYear(),
      month: utc.getUTCMonth() + 1,
      day: utc.getUTCDate(),
      hour: utc.getUTCHours(),
      minute: utc.getUTCMinutes(),
      second: utc.getUTCSeconds(),
    };
  }
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = formatter
      .formatToParts(new Date(at))
      .find((p) => p.type === type);
    const value = Number(part?.value ?? "0");
    return Number.isFinite(value) ? value : 0;
  };
  const hour = read("hour");
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    // Some ICU builds render midnight as "24:00"; the wall clock is h00.
    hour: hour === 24 ? 0 : hour,
    minute: read("minute"),
    second: read("second"),
  };
}

/** The zone's offset in ms at `at`. Sub-second stored instants are floored. */
function offsetMs(zone: string, at: number): number {
  const wall = zoneWall(zone, at);
  const asUtc = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
  );
  return asUtc - Math.floor(at / 1000) * 1000;
}

/* ------------------------------------------------------------------ *
 * Transition policy: wall time -> absolute instant.
 *
 * Every candidate offset near the wall time is probed; zero matches mean
 * the wall time never occurs (spring-forward gap), one match is a normal
 * wall time, two matches are the repeated fall-back hour and resolve to
 * the earliest instant everywhere.
 * ------------------------------------------------------------------ */

type WallResolution =
  | { kind: "unique" | "ambiguous"; at: number }
  | { kind: "nonexistent"; at: null };

function wallCandidates(zone: string, wall: Wall): number[] {
  const naive = naiveMs(wall);
  const offsets = new Set<number>();
  for (const probe of [
    naive - MS_PER_DAY - 2 * 3_600_000,
    naive - 3_600_000,
    naive + 3_600_000,
    naive + MS_PER_DAY + 3_600_000,
  ]) {
    offsets.add(offsetMs(zone, probe));
  }
  const found: number[] = [];
  for (const off of offsets) {
    const at = naive - off;
    const check = zoneWall(zone, at);
    if (
      check.year === wall.year &&
      check.month === wall.month &&
      check.day === wall.day &&
      check.hour === wall.hour &&
      check.minute === wall.minute &&
      check.second === wall.second
    )
      found.push(at);
  }
  return found.sort((a, b) => a - b);
}

function resolveWall(zone: string, wall: Wall): WallResolution {
  const candidates = wallCandidates(zone, wall);
  if (candidates.length === 0) return { kind: "nonexistent", at: null };
  // One match is a normal wall time; several are the repeated hour and all
  // resolve to the earliest instant, everywhere.
  return {
    kind: candidates.length === 1 ? "unique" : "ambiguous",
    at: candidates[0],
  };
}

/** Pure naive arithmetic on wall fields: epoch ms as if the fields were UTC. */
function naiveMs(wall: Wall): number {
  return Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
  );
}

function wallFromNaive(ms: number): Wall {
  const utc = new Date(ms);
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
    hour: utc.getUTCHours(),
    minute: utc.getUTCMinutes(),
    second: utc.getUTCSeconds(),
  };
}

/* ------------------------------------------------------------------ *
 * Serialization.
 * ------------------------------------------------------------------ */

const pad = (value: number, width: number): string =>
  String(value).padStart(width, "0");

function offsetToken(ms: number): string {
  const totalMinutes = Math.round(Math.abs(ms) / 60000);
  const sign = ms < 0 ? "-" : "+";
  return `${sign}${pad(Math.floor(totalMinutes / 60), 2)}:${pad(totalMinutes % 60, 2)}`;
}

/** An absolute instant serialized in the event zone's wall clock. */
function serializeInstant(zone: string, at: number): string {
  const wall = zoneWall(zone, at);
  const off = offsetMs(zone, at);
  return (
    `${pad(wall.year, 4)}-${pad(wall.month, 2)}-${pad(wall.day, 2)}` +
    `T${pad(wall.hour, 2)}:${pad(wall.minute, 2)}:${pad(wall.second, 2)}` +
    // Zero offsets serialize as `Z`, matching how UTC instants are stored.
    (off === 0 ? "Z" : offsetToken(off))
  );
}

function dateKeyOf(wall: Wall): string {
  return `${pad(wall.year, 4)}-${pad(wall.month, 2)}-${pad(wall.day, 2)}`;
}

/** Standards-compatible UTC `UNTIL` for a zoned timed rule: `YYYYMMDDTHHMMSSZ`. */
function compactUtc(at: number): string {
  return new Date(Math.floor(at / 1000) * 1000)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(".000Z", "Z");
}

/** RFC date-form `UNTIL` for all-day rules: `YYYYMMDD`. */
function compactDate(date: string): string {
  return date.replace(/-/g, "");
}

function newUid(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  throw new Error("crypto.randomUUID is required for series splits");
}

/* ------------------------------------------------------------------ *
 * Time value parsing for EXDATE / RDATE / UNTIL and range bounds.
 * Accepted: `YYYY-MM-DD`, `YYYYMMDD`, RFC datetimes (`20260323T090000Z`,
 * floating `20260323T090000`) and ISO datetimes with or without an offset.
 * Datetimes without an offset are floating: they resolve to the earliest
 * instant of their wall time in the event zone, matching RFC 5545 floating
 * semantics.
 * ------------------------------------------------------------------ */

type TimeParts =
  | { type: "date"; year: number; month: number; day: number }
  | {
      type: "datetime";
      year: number;
      month: number;
      day: number;
      hour: number;
      minute: number;
      second: number;
      fractionMs: number;
      /** Offset in minutes east of UTC; null = floating wall time. */
      offsetMinutes: number | null;
    };

const DATE_DASHED = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_COMPACT = /^(\d{4})(\d{2})(\d{2})$/;
const ISO_DATETIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})?$/;
const RFC_DATETIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/;

function realDate(year: number, month: number, day: number): boolean {
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
  );
}

function offsetMinutes(token: string): number | null {
  if (token === "Z" || token === "z") return 0;
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(token);
  if (!match) return null;
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  if (hours > 23 || minutes > 59) return null;
  return (match[1] === "-" ? -1 : 1) * (hours * 60 + minutes);
}

function parseTimeParts(value: string): TimeParts | null {
  const dashed = DATE_DASHED.exec(value);
  const compact = DATE_COMPACT.exec(value);
  if (dashed || compact) {
    const match = dashed ?? compact;
    const year = Number(match![1]);
    const month = Number(match![2]);
    const day = Number(match![3]);
    return realDate(year, month, day)
      ? { type: "date", year, month, day }
      : null;
  }
  const iso = ISO_DATETIME.exec(value);
  if (iso) {
    const [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    const [hour, minute] = [Number(iso[4]), Number(iso[5])];
    const second = iso[6] === undefined ? 0 : Number(iso[6]);
    const fraction =
      iso[7] === undefined ? 0 : Math.round(Number(`0.${iso[7]}`) * 1000);
    const token = iso[8];
    const off = token === undefined ? null : offsetMinutes(token);
    if (off === null && token !== undefined) return null;
    if (!realDate(year, month, day) || hour > 23 || minute > 59 || second > 59)
      return null;
    return {
      type: "datetime",
      year,
      month,
      day,
      hour,
      minute,
      second,
      fractionMs: fraction,
      offsetMinutes: off,
    };
  }
  const rfc = RFC_DATETIME.exec(value);
  if (rfc) {
    const [year, month, day] = [Number(rfc[1]), Number(rfc[2]), Number(rfc[3])];
    const [hour, minute, second] = [
      Number(rfc[4]),
      Number(rfc[5]),
      Number(rfc[6]),
    ];
    if (!realDate(year, month, day) || hour > 23 || minute > 59 || second > 59)
      return null;
    return {
      type: "datetime",
      year,
      month,
      day,
      hour,
      minute,
      second,
      fractionMs: 0,
      offsetMinutes: rfc[7] ? 0 : null,
    };
  }
  return null;
}

type TimeValue =
  { kind: "date"; date: string } | { kind: "instant"; at: number };

/** Resolve a parsed value against the event zone; null when unusable. */
function parseTimeValue(
  value: string,
  zone: string,
  dateOnly = false,
): TimeValue | null {
  if (typeof value !== "string") return null;
  const parts = parseTimeParts(value.trim());
  if (!parts) return null;
  // An all-day endpoint carries its own calendar date even with an offset.
  if (parts.type === "date" || dateOnly)
    return {
      kind: "date",
      date: `${pad(parts.year, 4)}-${pad(parts.month, 2)}-${pad(parts.day, 2)}`,
    };
  const fieldWall: Wall = {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
  let at: number;
  if (parts.offsetMinutes === null) {
    // Floating: the earliest instant of this wall time in the event zone.
    at = resolveWall(zone, fieldWall).at ?? fallbackFloating(zone, fieldWall);
  } else {
    at = naiveMs(fieldWall) + parts.fractionMs - parts.offsetMinutes * 60000;
  }
  return { kind: "instant", at };
}

/**
 * Degenerate fallback for a floating value inside a spring-forward gap:
 * the offset just before the gap (the transition policy's "earliest" side).
 */
function fallbackFloating(zone: string, wall: Wall): number {
  const naive = naiveMs(wall);
  return naive - offsetMs(zone, naive);
}

/* ------------------------------------------------------------------ *
 * Rule parsing and validation.
 * ------------------------------------------------------------------ */

const FREQS = [
  "SECONDLY",
  "MINUTELY",
  "HOURLY",
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "YEARLY",
];
const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const RULE_KEYS = [
  "FREQ",
  "UNTIL",
  "COUNT",
  "INTERVAL",
  "BYMONTH",
  "BYMONTHDAY",
  "BYYEARDAY",
  "BYWEEKNO",
  "BYDAY",
  "BYHOUR",
  "BYMINUTE",
  "BYSECOND",
  "BYSETPOS",
  "WKST",
];
const BYDAY_ENTRY = /^([+-]?\d{1,3})?(MO|TU|WE|TH|FR|SA|SU)$/;

/**
 * Frequencies whose iteration would hang the library's iterator when a rule
 * carries a negative BYMONTHDAY value (probed: SECONDLY, MINUTELY, HOURLY
 * and DAILY never terminate; MONTHLY/YEARLY handle negatives fine and
 * WEEKLY throws). These are rejected before any iterator is constructed —
 * a hang inside a single `next()` call cannot be interrupted from JS.
 */
const NEGATIVE_BYMONTHDAY_HANGS = new Set([
  "SECONDLY",
  "MINUTELY",
  "HOURLY",
  "DAILY",
]);

/** Sub-daily frequencies (cannot drive an all-day series in the library). */
const SUBDAILY_FREQUENCIES = new Set(["SECONDLY", "MINUTELY", "HOURLY"]);

/**
 * The hour-of-day parts: meaningless on an all-day series (its instances
 * have no time of day) and hazardous under the library's all-day iterator.
 */
const HOUR_PARTS = ["BYHOUR", "BYMINUTE", "BYSECOND"];

/** BYSETPOS positions candidates within a set — RFC 5545 forbids it alone. */
const BYSETPOS_NEEDS = [
  "BYDAY",
  "BYMONTHDAY",
  "BYYEARDAY",
  "BYWEEKNO",
  "BYMONTH",
  "BYHOUR",
  "BYMINUTE",
  "BYSECOND",
];

/**
 * RFC 5545 forbids BYYEARDAY with the day-scan frequencies (SECONDLY/
 * MINUTELY/HOURLY behavior is filtered by the library-trial layer instead:
 * those filter combinations are the ones the installed library cannot
 * execute, reported as library limitations).
 */
const NON_YEARLY_BYYEARDAY_FORBIDDEN = new Set(["DAILY", "WEEKLY", "MONTHLY"]);

type RuleTokens = Map<string, string>;

/** Event facts the bounded library trial runs against (all optional). */
export type RRuleContext = {
  starts_at?: unknown;
  ends_at?: unknown;
  timezone?: unknown;
  all_day?: unknown;
};

function tokenizeRule(
  rule: unknown,
): { tokens: RuleTokens } | { error: string } {
  if (typeof rule !== "string" || !rule.trim())
    return { error: "rrule must be a non-empty string" };
  const body = rule.trim().replace(/^RRULE:/i, "");
  const tokens: RuleTokens = new Map();
  for (const part of body.split(";")) {
    if (!part.trim())
      return { error: `invalid rrule token "${part}" (expected KEY=VALUE)` };
    const eq = part.indexOf("=");
    if (eq < 0)
      return { error: `invalid rrule token "${part}" (expected KEY=VALUE)` };
    const key = part.slice(0, eq).trim().toUpperCase();
    const value = part
      .slice(eq + 1)
      .trim()
      .toUpperCase();
    if (!value)
      return { error: `invalid rrule token "${key}" (missing value)` };
    if (!RULE_KEYS.includes(key))
      return { error: `unknown rrule token "${key}"` };
    if (tokens.has(key)) return { error: `duplicate rrule token "${key}"` };
    tokens.set(key, value);
  }
  return { tokens };
}

/** Rebuild a rule string in canonical token order. */
function rebuildRule(tokens: RuleTokens): string {
  const entries: string[] = [];
  const order = [
    "FREQ",
    "INTERVAL",
    "UNTIL",
    "COUNT",
    "WKST",
    "BYMONTH",
    "BYMONTHDAY",
    "BYYEARDAY",
    "BYWEEKNO",
    "BYDAY",
    "BYHOUR",
    "BYMINUTE",
    "BYSECOND",
    "BYSETPOS",
  ];
  for (const key of order)
    if (tokens.has(key)) entries.push(`${key}=${tokens.get(key)}`);
  return entries.join(";");
}

const intInRange = (value: string, min: number, max: number): boolean =>
  /^[+-]?\d+$/.test(value) && Number(value) >= min && Number(value) <= max;

const boundedInt = (value: string, min: number, max: number): boolean =>
  /^\d{1,7}$/.test(value) && Number(value) >= min && Number(value) <= max;

const csvInts = (value: string, test: (entry: string) => boolean): boolean =>
  value.split(",").every((entry) => entry && test(entry));

/**
 * Validate an RRULE string (with or without an `RRULE:` prefix; token and
 * value case does not matter). A failing check names the failing token, so
 * the editor can show it inline. Context-free validation applies layers
 * 1–3 only and returns promptly — no iterator is ever constructed and no
 * synthetic anchor is synthesized: token/value/bounds checks; the RFC 5545
 * hard cross-part restrictions; and the probed library-hang plus
 * provably-empty-date gates that must be decided before any iterator
 * exists. A rule whose library support cannot be judged without an event
 * stays `ok` here and is deferred. With `context`, a fourth layer runs a
 * bounded trial that constructs the exact iterator expansion would build
 * against the event's own zone, day kind and start (after the anchor-phase
 * gate) — a rule the library rejects fails here with a clearly-scoped
 * library error instead of vanishing or crashing at read time; the write
 * path (Task 8) should always pass the event context.
 */
export function validateRRule(
  rule: unknown,
  context?: RRuleContext,
): RRuleValidation {
  const fail = (error: string): RRuleValidation => ({ ok: false, error });
  const bad = (key: string, detail: string) => fail(`${key}: ${detail}`);
  const parsed = tokenizeRule(rule);
  if ("error" in parsed) return fail(parsed.error);
  const tokens = parsed.tokens;
  const freq = tokens.get("FREQ");
  if (!freq) return fail("FREQ is required");
  if (!FREQS.includes(freq)) return bad("FREQ", `invalid frequency "${freq}"`);
  const until = tokens.get("UNTIL");
  if (until !== undefined && parseTimeParts(until) === null)
    return bad("UNTIL", `invalid until value "${until}"`);
  const count = tokens.get("COUNT");
  if (count !== undefined && !boundedInt(count, 1, COUNT_VALUE_LIMIT))
    return bad(
      "COUNT",
      `count must be an integer within 1..${COUNT_VALUE_LIMIT}, received "${count}"`,
    );
  const interval = tokens.get("INTERVAL");
  if (interval !== undefined && !boundedInt(interval, 1, INTERVAL_VALUE_LIMIT))
    return bad(
      "INTERVAL",
      `interval must be an integer within 1..${INTERVAL_VALUE_LIMIT}, received "${interval}"`,
    );
  if (count !== undefined && until !== undefined)
    return bad("COUNT", "COUNT and UNTIL cannot be combined");
  const bymonth = tokens.get("BYMONTH");
  if (bymonth !== undefined && !csvInts(bymonth, (v) => boundedInt(v, 1, 12)))
    return bad("BYMONTH", `invalid month value "${bymonth}" (expected 1..12)`);
  const bymonthday = tokens.get("BYMONTHDAY");
  if (
    bymonthday !== undefined &&
    !csvInts(bymonthday, (v) => intInRange(v, -31, 31) && Number(v) !== 0)
  )
    return bad(
      "BYMONTHDAY",
      `invalid monthday "${bymonthday}" (expected ±1..±31)`,
    );
  const byyearday = tokens.get("BYYEARDAY");
  if (
    byyearday !== undefined &&
    !csvInts(byyearday, (v) => intInRange(v, -366, 366) && Number(v) !== 0)
  )
    return bad(
      "BYYEARDAY",
      `invalid yearday "${byyearday}" (expected ±1..±366)`,
    );
  const byweekno = tokens.get("BYWEEKNO");
  if (
    byweekno !== undefined &&
    !csvInts(byweekno, (v) => intInRange(v, -53, 53) && Number(v) !== 0)
  )
    return bad(
      "BYWEEKNO",
      `invalid week number "${byweekno}" (expected ±1..±53)`,
    );
  const byhour = tokens.get("BYHOUR");
  if (byhour !== undefined && !csvInts(byhour, (v) => boundedInt(v, 0, 23)))
    return bad("BYHOUR", `invalid hour "${byhour}" (expected 0..23)`);
  const byminute = tokens.get("BYMINUTE");
  if (byminute !== undefined && !csvInts(byminute, (v) => boundedInt(v, 0, 59)))
    return bad("BYMINUTE", `invalid minute "${byminute}" (expected 0..59)`);
  const bysecond = tokens.get("BYSECOND");
  if (bysecond !== undefined && !csvInts(bysecond, (v) => boundedInt(v, 0, 60)))
    return bad("BYSECOND", `invalid second "${bysecond}" (expected 0..60)`);
  const bysetpos = tokens.get("BYSETPOS");
  if (
    bysetpos !== undefined &&
    !csvInts(bysetpos, (v) => intInRange(v, -366, 366) && Number(v) !== 0)
  )
    return bad(
      "BYSETPOS",
      `invalid positional value "${bysetpos}" (expected ±1..±366)`,
    );
  if (bysetpos !== undefined && !BYSETPOS_NEEDS.some((key) => tokens.has(key)))
    return bad(
      "BYSETPOS",
      "BYSETPOS can only be used with another BY* rule part (RFC 5545)",
    );
  // RFC 5545 hard cross-part restrictions, plus the two probed
  // library-hang families that must be decided before any iterator exists
  // (a hang inside one `next()` call cannot be interrupted from JS).
  if (byweekno !== undefined && freq !== "YEARLY")
    return bad(
      "BYWEEKNO",
      `BYWEEKNO is only valid with FREQ=YEARLY (the expansion library does not terminate or rejects "FREQ=${freq}")`,
    );
  // A negative BYMONTHDAY under the day-scan frequencies hangs the
  // library's iterator forever (probed); reject before any trial runs.
  if (
    bymonthday !== undefined &&
    NEGATIVE_BYMONTHDAY_HANGS.has(freq) &&
    /(^|,)-/.test(bymonthday)
  )
    return bad(
      "BYMONTHDAY",
      `negative month days are not supported by the expansion library with FREQ=${freq} (its iterator does not terminate)`,
    );
  // RFC 5545: BYMONTHDAY only applies outside WEEKLY, and BYYEARDAY only
  // outside the day-scan frequencies (restored hard constraints).
  if (byyearday !== undefined && NON_YEARLY_BYYEARDAY_FORBIDDEN.has(freq))
    return bad(
      "BYYEARDAY",
      `BYYEARDAY is not valid with FREQ=${freq} (RFC 5545)`,
    );
  if (freq === "WEEKLY" && bymonthday !== undefined)
    return bad(
      "BYMONTHDAY",
      `BYMONTHDAY is not valid with FREQ=WEEKLY (RFC 5545)`,
    );
  const byday = tokens.get("BYDAY");
  if (byday !== undefined) {
    for (const entry of byday.split(",")) {
      const kind = BYDAY_ENTRY.exec(entry);
      if (!kind) return bad("BYDAY", `invalid weekday value "${entry}"`);
      const ordinal = kind[1];
      if (ordinal !== undefined) {
        const magnitude = Math.abs(Number(ordinal));
        if (Number(ordinal) === 0 || magnitude > 53)
          return bad("BYDAY", `invalid ordinal "${entry}" (expected ±1..±53)`);
        if (freq !== "MONTHLY" && freq !== "YEARLY")
          return bad(
            "BYDAY",
            `ordinal "${entry}" is only valid with FREQ=MONTHLY or FREQ=YEARLY`,
          );
        // RFC 5545: a numeric BYDAY has no meaning the iterator honors when
        // months are not being walked — BYWEEKNO excludes it.
        if (freq === "YEARLY" && byweekno !== undefined)
          return bad(
            "BYDAY",
            `ordinal "${entry}" cannot be combined with BYWEEKNO in a YEARLY rule (RFC 5545)`,
          );
      }
    }
  }
  const wkst = tokens.get("WKST");
  if (wkst !== undefined && !WEEKDAYS.includes(wkst))
    return bad("WKST", `invalid week start "${wkst}"`);
  // Gregorian satisfiability: a BYMONTH/BYMONTHDAY/BYYEARDAY combination no
  // calendar date can satisfy makes the library's iterator run without end
  // inside a single `next()` call — decided here, before any iterator.
  const unsatisfiable = impossibleDateSelection(tokens);
  if (unsatisfiable !== null) return fail(unsatisfiable);
  // Iterator compatibility, only with an event context: construct the
  // exact iterator expansion would build against the event's own zone, day
  // kind and start, and advance it a bounded few steps. Without a context
  // NO iterator is constructed and no synthetic anchor is synthesized —
  // grammar, RFC and satisfiability gates alone decide, and a rule the
  // library cannot execute stays `ok` here and is refused (or read as
  // empty) by event-aware expansion instead. A failing trial is translated
  // into a named, clearly-scoped library error — never dressed up as an
  // invented RFC prohibition.
  const library =
    context === undefined ? null : validateLibrarySupport(tokens, context);
  if (library !== null) return fail(library);
  return { ok: true };
}

/** The weekday name of a wall date (`WEEKDAYS` ordering, Monday = 0). */
function phaseOfDay(wall: Wall): string {
  const dayIndex = Math.floor(
    Date.UTC(wall.year, wall.month - 1, wall.day) / MS_PER_DAY,
  );
  return WEEKDAYS[(((dayIndex + 3) % 7) + 7) % 7];
}

/**
 * Phase/cycle emptiness for the library's day-scan iteration. With
 * FREQ=DAILY the candidates are the anchor date shifted by INTERVAL days,
 * so the reachable weekday classes are the anchor's plus every k·INTERVAL
 * (mod 7) — every weekday except when INTERVAL is a multiple of 7, which
 * pins them all to the anchor's own weekday. A BYDAY selection excluding
 * that class selects nothing, and the library's day-scan iterator then
 * scans forward forever inside a single `next()` call (probed:
 * `FREQ=DAILY;INTERVAL=7;BYDAY=MO` on a Sunday anchor never returns).
 * Computed before any iterator exists, from the rule parts and the real
 * anchor only. This is a phase-emptiness refusal, not an RFC violation:
 * the rule text is legal, the anchor's phase just cannot reach it.
 */
function phaseContradiction(
  tokens: RuleTokens,
  startWall: Wall,
): string | null {
  if (tokens.get("FREQ") !== "DAILY") return null;
  const byday = tokens.get("BYDAY");
  if (!byday) return null;
  const interval = Number(tokens.get("INTERVAL") ?? "1") || 1;
  if (interval <= 0 || interval % 7 !== 0) return null;
  const anchorWeekday = phaseOfDay(startWall);
  const selected = byday
    .split(",")
    .map((entry) => entry.trim().replace(/^[+-]?\d+/, ""))
    .filter(Boolean);
  if (selected.includes(anchorWeekday)) return null;
  return `BYDAY: FREQ=DAILY;INTERVAL=${interval} steps a ${interval}-day cycle that always lands on ${anchorWeekday}, so ${selected.join(", ")} is never reachable from this DTSTART (the selection is empty; the recurrence library does not terminate on it — deferred support, not an RFC prohibition)`;
}

/** Cumulative month starts, 1-indexed (February carries leap lengths too). */
const MONTH_LENGTHS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_STARTS_NON_LEAP = [
  1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335,
];
const MONTH_STARTS_LEAP = [
  1, 32, 61, 92, 122, 153, 183, 214, 245, 275, 306, 336,
];

/**
 * Gregorian satisfiability of the rule's date-selection parts, decided
 * BEFORE any iterator exists. The library's iterator runs without end
 * inside a single `next()` call when a combination selects no calendar
 * date at all (probed: `FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30` never
 * returns, and a JS-side try/catch cannot interrupt the hang), so the
 * impossibility is computed here — generically, over real month lengths
 * (February keeps its 29th in leap years) and the full BYMONTH ×
 * BYMONTHDAY × BYYEARDAY intersection, not a hand-picked list. Returns a
 * scope-named error when the intersection is provably empty.
 */
function impossibleDateSelection(tokens: RuleTokens): string | null {
  const monthRaw = tokens.get("BYMONTH");
  const monthDayRaw = tokens.get("BYMONTHDAY");
  const yearDayRaw = tokens.get("BYYEARDAY");
  if (!monthDayRaw && !yearDayRaw) return null;
  const months = monthRaw
    ? monthRaw.split(",").map(Number)
    : MONTH_LENGTHS.map((_, index) => index + 1);
  const yearDays = yearDayRaw ? yearDayRaw.split(",").map(Number) : null;
  const lengthOf = (month: number, leap: boolean): number =>
    month === 2 ? (leap ? 29 : 28) : MONTH_LENGTHS[month - 1];
  const daysFor = (month: number, kindLength: number): number[] => {
    if (!monthDayRaw)
      return Array.from({ length: kindLength }, (_, i) => i + 1);
    return monthDayRaw
      .split(",")
      .map(Number)
      .map((value) => (value > 0 ? value : kindLength + value + 1))
      .filter((day) => day >= 1 && day <= kindLength);
  };
  const satisfiable = months.some((month) =>
    [false, true].some((leap) =>
      daysFor(month, lengthOf(month, leap)).some((day) => {
        if (!yearDays) return true;
        const yearLength = leap ? 366 : 365;
        const starts = leap ? MONTH_STARTS_LEAP : MONTH_STARTS_NON_LEAP;
        const yearday = starts[month - 1] + day - 1;
        return yearDays.some((token) =>
          token > 0 ? token === yearday : -token === yearLength - yearday + 1,
        );
      }),
    ),
  );
  if (satisfiable) return null;
  const parts = [
    monthRaw && `BYMONTH=${monthRaw}`,
    monthDayRaw && `BYMONTHDAY=${monthDayRaw}`,
    yearDayRaw && `BYYEARDAY=${yearDayRaw}`,
  ]
    .filter(Boolean)
    .join(" + ");
  const focal = yearDayRaw
    ? "BYYEARDAY"
    : monthDayRaw
      ? "BYMONTHDAY"
      : "BYMONTH";
  return `${focal}: ${parts} selects no Gregorian calendar date (the intersection is empty; the recurrence library does not terminate on it)`;
}

/**
 * Bounded library-compatibility trial, run ONLY when the caller supplies an
 * event context: the iterator is advanced at most `TRIAL_STEPS` steps
 * inside a try/catch. Context-free validation never constructs an iterator
 * (and never synthesizes a DTSTART that could contradict the rule): it
 * applies grammar, RFC and satisfiability gates and defers library-support
 * refusals to event-aware expansion, where rows the library cannot iterate
 * are skipped through the established read policy. The probed hang
 * families — non-YEARLY BYWEEKNO, negative BYMONTHDAY under day-scan
 * frequencies, provably empty Gregorian intersections, all-day sub-daily
 * or hour-part rules, and daily phase cycles that never reach the selected
 * weekdays — are all gated before any iterator exists, because a hang
 * inside one `next()` call cannot be interrupted from JS.
 */
const TRIAL_STEPS = 4;

function validateLibrarySupport(
  tokens: RuleTokens,
  context?: RRuleContext,
): string | null {
  const allDay = context?.all_day === true;
  const zone = resolvableZone(
    typeof context?.timezone === "string" ? context.timezone : "",
  );
  const freq = tokens.get("FREQ") ?? "";
  const eventStart =
    context && typeof context.starts_at === "string"
      ? parseTimeValue(context.starts_at, zone, allDay)
      : null;
  // The event's own anchor: no synthetic start is ever synthesized, because
  // a mismatched anchor could contradict a valid rule's phase.
  let startWall: Wall | null = null;
  if (allDay) {
    const date = eventStart?.kind === "date" ? eventStart.date : null;
    startWall =
      date === null ? null : wallFromNaive(Date.parse(`${date}T00:00:00Z`));
  } else if (eventStart && eventStart.kind === "instant") {
    startWall = zoneWall(zone, eventStart.at);
  }
  if (allDay && SUBDAILY_FREQUENCIES.has(freq))
    return `FREQ: sub-daily frequencies (SECONDLY, MINUTELY, HOURLY) cannot drive an all-day series (the expansion library throws or hangs)`;
  const hourPart = HOUR_PARTS.find((key) => tokens.has(key));
  if (allDay && hourPart !== undefined)
    return `${hourPart}: hour-of-day parts have no meaning on an all-day series (its instances carry no time of day)`;
  // Phase/cycle emptiness: an anchor whose step cycle never reaches the
  // selected weekdays selects nothing, and the library's day-scan iterator
  // runs forever inside a single `next()` call — decided before any
  // iterator exists.
  if (startWall !== null) {
    const phase = phaseContradiction(tokens, startWall);
    if (phase !== null) return phase;
  } else {
    // Without a usable anchor the trial cannot run; library-support
    // refusals defer to expansion's read policy.
    return null;
  }
  let message: string | null = null;
  try {
    const recur = ICAL.Recur.fromString(buildIterationRule(tokens, startWall!));
    const iterator = recur.iterator(
      ICAL.Time.fromData({ ...startWall!, isDate: allDay }),
    );
    let next = iterator.next();
    for (let steps = 0; next && steps < TRIAL_STEPS; steps++)
      next = iterator.next();
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  if (message === null) return null;
  // Name the most specific failing part: the library's text can mention
  // several ("neither BYMONTHDAY nor BYYEARDAY may appear"), and a short
  // key must not shadow a longer one (BYMONTH inside BYMONTHDAY).
  const named = [...RULE_KEYS]
    .sort((a, b) => b.length - a.length)
    .find((key) => message!.includes(key));
  return `${named ?? "RRULE"}: the recurrence library rejected this rule: ${message}`;
}

/* ------------------------------------------------------------------ *
 * Series preparation.
 * ------------------------------------------------------------------ */

type Prepared = {
  zone: string;
  allDay: boolean;
  startWall: Wall;
  /** The series anchor's identity: absolute instant, or naive date ms. */
  startAt: number;
  /** Timed series: absolute master duration in ms (>= 0). */
  durationMs: number;
  /** All-day series: inclusive day count (>= 1). */
  daySpan: number;
  /** null for additions-only rows (no rule, but additions can exist). */
  recur: ICAL.Recur | null;
  /** Raw normalized tokens of the stored rule (null when no rule). */
  tokens: RuleTokens | null;
  ruleSource: string;
  /** Absolute inclusive cutoff for timed rule instances. */
  untilAt: number | null;
  /** Inclusive date-identity cutoff for all-day rule instances. */
  untilIdentity: number | null;
  /** Self-managed COUNT: rule instances resolving to real instants. */
  count: number | null;
  /** Timed exclusions by exact instant. */
  exInstants: Set<number>;
  /** Exclusions matched on wall/date (date tokens on timed, all all-day). */
  exDates: Set<string>;
  /** RDATE instances: absolute identity (date ms for all-day) + raw token. */
  rdates: { at: number; wall: Wall; source: string }[];
};

/**
 * Identity cutoff a stored `UNTIL` resolves to: an absolute instant for
 * timed rows (explicit offsets keep it exact; floating values resolve to
 * their wall time's earliest instant) and a date identity for all-day rows.
 * A date token on a timed series is the lenient import form "through the
 * end of that day in the event zone".
 */
function untilIdentity(
  tokens: RuleTokens,
  zone: string,
  allDay: boolean,
): number | null {
  const raw = tokens.get("UNTIL");
  if (raw === undefined) return null;
  const value = parseTimeValue(raw, zone);
  if (!value) return null;
  if (allDay) {
    const date =
      value.kind === "date" ? value.date : dateKeyOf(zoneWall(zone, value.at));
    return Date.parse(`${date}T00:00:00Z`);
  }
  if (value.kind === "date") {
    const endWall: Wall = {
      ...wallFromNaive(Date.parse(`${value.date}T00:00:00Z`)),
      hour: 23,
      minute: 59,
      second: 59,
    };
    return resolveWall(zone, endWall).at ?? fallbackFloating(zone, endWall);
  }
  return value.at;
}

/**
 * The rule string the iterator walks: COUNT and UNTIL are stripped (the
 * wrapper applies them on absolute instants), and an implicit YEARLY series
 * gains its DTSTART month/day — the RFC-explicit equivalent — so leap
 * day-anchored years skip invalid years instead of rolling into March.
 */
function buildIterationRule(tokens: RuleTokens, startWall: Wall): string {
  const iteration = new Map(tokens);
  iteration.delete("UNTIL");
  iteration.delete("COUNT");
  if (
    iteration.get("FREQ") === "YEARLY" &&
    !["BYMONTH", "BYMONTHDAY", "BYYEARDAY", "BYWEEKNO", "BYDAY"].some((key) =>
      iteration.has(key),
    )
  ) {
    iteration.set("BYMONTH", String(startWall.month));
    iteration.set("BYMONTHDAY", String(startWall.day));
  }
  return rebuildRule(iteration);
}

type Exclusion = { date: string } | { instant: number };

/** One exception/addition token -> its exclusion identity (or null). */
function exclusionOf(
  raw: unknown,
  zone: string,
  allDay: boolean,
): Exclusion | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const value = parseTimeValue(raw, zone);
  if (!value) return null;
  if (allDay)
    return {
      date:
        value.kind === "date"
          ? value.date
          : dateKeyOf(zoneWall(zone, value.at)),
    };
  if (value.kind === "date") return { date: value.date };
  return { instant: value.at };
}

function exclusionIdentity(value: Exclusion): number {
  return "date" in value
    ? Date.parse(`${value.date}T00:00:00Z`)
    : value.instant;
}

/** Parse and validate the pieces one recurring event expands from. */
function prepare(event: Event): Prepared | null {
  const allDay = event.all_day === true;
  const zone = resolvableZone(event.timezone);
  const start = parseTimeValue(
    typeof event.starts_at === "string" ? event.starts_at : "",
    zone,
    allDay,
  );
  if (!start) return null;

  let startWall: Wall;
  let startAt: number;
  let durationMs = 0;
  let daySpan = 1;
  if (allDay) {
    if (start.kind !== "date") return null;
    const startDate = start.date;
    startWall = wallFromNaive(Date.parse(`${startDate}T00:00:00Z`));
    startAt = Date.parse(`${startDate}T00:00:00Z`);
    const end = parseTimeValue(event.ends_at, zone, true);
    const endDate = end?.kind === "date" ? end.date : startDate;
    daySpan = Math.max(
      1,
      Math.round(
        (Date.parse(`${endDate}T00:00:00Z`) -
          Date.parse(`${startDate}T00:00:00Z`)) /
          MS_PER_DAY,
      ) + 1,
    );
  } else {
    if (start.kind !== "instant") return null;
    startWall = zoneWall(zone, start.at);
    startAt = start.at;
    const end = parseTimeValue(
      typeof event.ends_at === "string" ? event.ends_at : "",
      zone,
    );
    // Duration is the master's absolute interval, never a wall difference:
    // a 30-minute meeting spanning a fall-back transition is ordered
    // absolutely, and every instance preserves it exactly.
    if (!end || end.kind !== "instant") return null;
    durationMs = end.at - start.at;
    if (durationMs < 0) return null;
  }

  const hasRule = typeof event.rrule === "string" && !!event.rrule.trim();
  // One event-aware pass: token checks plus the bounded library trial,
  // so a stored row the library cannot iterate lands here (expands to
  // nothing) instead of crashing a listing mid-walk.
  if (hasRule && !validateRRule(event.rrule, event).ok) return null;
  const tokens = hasRule
    ? (tokenizeRule(event.rrule) as { tokens: RuleTokens }).tokens
    : null;

  let recur: ICAL.Recur | null = null;
  let ruleSource = "";
  if (hasRule && tokens) {
    ruleSource = event.rrule as string;
    try {
      recur = ICAL.Recur.fromString(buildIterationRule(tokens, startWall));
    } catch {
      return null;
    }
  }

  const cutoff = tokens ? untilIdentity(tokens, zone, allDay) : null;
  const countValue = tokens?.has("COUNT") ? Number(tokens.get("COUNT")) : null;
  const count =
    countValue !== null && Number.isFinite(countValue) ? countValue : null;

  const exInstants = new Set<number>();
  const exDates = new Set<string>();
  for (const raw of Array.isArray(event.exdates) ? event.exdates : []) {
    const value = exclusionOf(raw, zone, allDay);
    if (value === null) continue;
    if ("date" in value) exDates.add(value.date);
    else exInstants.add(value.instant);
  }
  const rdates: Prepared["rdates"] = [];
  for (const raw of Array.isArray(event.rdates) ? event.rdates : []) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const value = exclusionOf(raw, zone, allDay);
    if (value === null) continue;
    // The parsed identity is the addition's own instant (date for all-day):
    // explicit-offset tokens keep exactly the instant they name.
    const at = exclusionIdentity(value);
    rdates.push({
      at,
      wall: "date" in value ? wallFromNaive(at) : zoneWall(zone, at),
      source: raw,
    });
  }

  return {
    zone,
    allDay,
    startWall,
    startAt,
    durationMs,
    daySpan,
    recur,
    tokens,
    ruleSource,
    untilAt: allDay ? null : cutoff,
    untilIdentity: allDay ? cutoff : null,
    count,
    exInstants,
    exDates,
    rdates,
  };
}

/* ------------------------------------------------------------------ *
 * Instance generation.
 * ------------------------------------------------------------------ */

type Yield = { wall: Wall; at: number };

function toWall(raw: {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}): Wall {
  return {
    year: raw.year,
    month: raw.month,
    day: raw.day,
    hour: raw.hour,
    minute: raw.minute,
    second: raw.second,
  };
}

/**
 * Walk the rule, yielding every instance that resolves to a real instant.
 * Transitions apply the module policy (gap instances are skipped without
 * spending COUNT, repeated hours resolve earliest everywhere); COUNT stops
 * after that many kept instances; UNTIL stops at the absolute cutoff.
 * Wall order and identity order coincide (identities strictly increase with
 * wall fields), so consumers may break at an instant boundary. A walk that
 * exceeds the resource budget throws instead of truncating.
 */
function* ruleInstances(
  prep: Prepared,
  seekWall: Wall | null,
): Generator<Yield> {
  if (!prep.recur) return;
  const iterator = prep.recur.iterator(
    ICAL.Time.fromData({
      ...(seekWall ?? prep.startWall),
      isDate: prep.allDay,
    }),
  );
  let next = iterator.next();
  let kept = 0;
  for (let guard = 1; next && guard <= MAX_ITERATIONS_PER_WALK; guard++) {
    const wall = toWall(next);
    if (prep.allDay) {
      const at = naiveMs(wall);
      if (prep.untilIdentity !== null && at > prep.untilIdentity) return;
      // All-day identities are dates; no gap/ambiguity applies.
      kept += 1;
      yield { wall, at };
      if (prep.count !== null && kept >= prep.count) return;
      next = iterator.next();
      continue;
    }
    const resolved = resolveWall(prep.zone, wall);
    // Spring-forward gap: the wall time never occurs; the instance is not
    // generated and does not spend COUNT (transition policy).
    if (resolved.at === null) {
      next = iterator.next();
      continue;
    }
    const at = resolved.at;
    if (prep.untilAt !== null && at > prep.untilAt) return;
    kept += 1;
    yield { wall, at };
    if (prep.count !== null && kept >= prep.count) return;
    next = iterator.next();
  }
  // Still producing after the budget: honest failure, never a partial set.
  if (next)
    throw new Error(
      `recurrence expansion exceeded its iteration budget (${MAX_ITERATIONS_PER_WALK}) for rule "${prep.ruleSource}"`,
    );
}

function exclusionMatches(prep: Prepared, wall: Wall, at: number): boolean {
  return prep.exDates.has(dateKeyOf(wall)) || prep.exInstants.has(at);
}

/** Serialize one candidate occurrence into wire strings. */
function occurrenceOf(
  prep: Prepared,
  instance: Yield,
): { starts_at: string; ends_at: string; recurrence_id: string } {
  if (prep.allDay) {
    const date = dateKeyOf(instance.wall);
    const end = dateKeyOf(
      wallFromNaive(naiveMs(instance.wall) + (prep.daySpan - 1) * MS_PER_DAY),
    );
    return { starts_at: date, ends_at: end, recurrence_id: date };
  }
  return {
    starts_at: serializeInstant(prep.zone, instance.at),
    ends_at: serializeInstant(prep.zone, instance.at + prep.durationMs),
    recurrence_id: serializeInstant(prep.zone, instance.at),
  };
}

/* ------------------------------------------------------------------ *
 * Public: range bounds and expansion.
 * ------------------------------------------------------------------ */

function rangeBound(
  value: string | number | null | undefined,
  name: string,
): number | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new TypeError(
        `${name} must be a finite epoch ms or a parseable date`,
      );
    return value;
  }
  if (typeof value !== "string")
    throw new TypeError(`${name} must be a parseable date or datetime`);
  const at = Date.parse(value);
  if (Number.isNaN(at))
    throw new TypeError(`${name} must be a parseable date or datetime`);
  return at;
}

/**
 * Wall fields to seek near before walking: every instance whose identity is
 * smaller than the seek point cannot overlap the range (its end is earlier),
 * so walking may start there. Seeking is analytic and on-grid — the iterator
 * is anchored at `DTSTART + k*period` in wall fields, NEVER at an arbitrary
 * wall time, because re-anchoring the library iterator would restart the
 * pattern and fabricate instances the series never had. It applies only to
 * rules whose instances are dense on their period (no BY* selection), and
 * only without COUNT (counted rules walk their bounded history instead).
 */
const SEEK_FREQUENCIES = new Set([
  "SECONDLY",
  "MINUTELY",
  "HOURLY",
  "DAILY",
  "WEEKLY",
]);
const SEEK_PERIOD_MS: Record<string, number> = {
  SECONDLY: 1000,
  MINUTELY: 60_000,
  HOURLY: 3_600_000,
  DAILY: MS_PER_DAY,
  WEEKLY: 7 * MS_PER_DAY,
};

const overlapSpan = (prep: Prepared): number =>
  prep.allDay
    ? inclusiveDayEnd((prep.daySpan - 1) * MS_PER_DAY)
    : prep.durationMs;

function iterationStartWall(prep: Prepared, at: number): Wall | null {
  const tokens = prep.tokens;
  if (at === -Infinity || prep.count !== null || !tokens) return null;
  const freq = tokens.get("FREQ");
  if (!freq || !SEEK_FREQUENCIES.has(freq)) return null;
  if (
    [
      "BYMONTH",
      "BYMONTHDAY",
      "BYYEARDAY",
      "BYWEEKNO",
      "BYDAY",
      "BYHOUR",
      "BYMINUTE",
      "BYSECOND",
      "BYSETPOS",
    ].some((key) => tokens.has(key))
  )
    return null; // Selection constraints make the stream non-dense: walk it.
  const periodMs =
    SEEK_PERIOD_MS[freq] * (Number(tokens.get("INTERVAL") ?? "1") || 1);
  if (!Number.isFinite(periodMs) || periodMs <= 0) return null;
  const targetAt = at - overlapSpan(prep) - SEEK_MARGIN_MS;
  const targetNaive = prep.allDay
    ? targetAt
    : naiveMs(zoneWall(prep.zone, targetAt));
  const steps = Math.max(
    0,
    Math.floor((targetNaive - naiveMs(prep.startWall)) / periodMs),
  );
  if (steps <= 0) return null;
  return wallFromNaive(naiveMs(prep.startWall) + steps * periodMs);
}

/**
 * Expand one recurring event into its occurrences inside the query range.
 * Occurrences overlap the range the same way stored rows do
 * (`eventsOverlap` semantics on the serialized values); at most `limit` are
 * returned (the per-series defensive ceiling; the query budget caps across
 * series at the listing layer). `skip` marks occurrences suppressed by
 * stored replacements: they are dropped during candidate collection, before
 * they can consume an accepted-result slot, so a heavily overridden series
 * still fills an available budget with its next real instances. An unusable
 * stored row — including one the recurrence library refuses mid-walk —
 * expands to nothing rather than throwing or failing a whole listing; a
 * walk that exceeds the resource budget throws (no silent partial
 * results), as does an impossible range bound.
 */
export function expandEvent(
  event: Event,
  rangeStart: string | number | null | undefined,
  rangeEnd: string | number | null | undefined,
  limit: number = MAX_OCCURRENCES_PER_SERIES,
  skip?: (occurrence: Occurrence) => boolean,
  onUnreadable?: (message: string) => void,
): Occurrence[] {
  const from = rangeBound(rangeStart, "rangeStart") ?? -Infinity;
  const to = rangeBound(rangeEnd, "rangeEnd") ?? Infinity;
  // A reversed window is not an over-armed overlap check: with the end
  // before the start nothing is admitted and the result is explicitly empty
  // (Task 11 fix round 1), whatever the event's own span.
  if (from > to) return [];
  const prep = prepare(event);
  if (!prep) {
    onUnreadable?.(
      (event.rrule && validateRRule(event.rrule, event).error) ||
        "Invalid recurrence data",
    );
    return [];
  }
  if (limit <= 0) return [];

  const span = overlapSpan(prep);
  // Accepted candidates only: excluded and suppressed instances never take
  // a slot, so the limit counts results the caller will actually see. The
  // overlap gate lives here, in the common admission path, so every
  // candidate — additions-only base starts included — must overlap the
  // queried range before it can become an accepted result or consume
  // budget (`eventsOverlap` semantics on identity/serialized values).
  const byIdentity = new Map<number, { at: number; occurrence: Occurrence }>();
  const admit = (candidate: { wall: Wall; at: number }): boolean => {
    if (candidate.at > to || candidate.at + span < from) return false;
    if (exclusionMatches(prep, candidate.wall, candidate.at)) return false;
    if (byIdentity.has(candidate.at)) return byIdentity.size >= limit;
    const occurrence = occurrenceOf(prep, candidate);
    if (skip && skip(occurrence)) return false;
    byIdentity.set(candidate.at, { at: candidate.at, occurrence });
    return byIdentity.size >= limit;
  };

  if (!prep.recur) {
    // Additions-only row (no rule): the row's own start is one instance —
    // admitted through the same overlap gate as every other candidate.
    admit({ wall: prep.startWall, at: prep.startAt });
  } else {
    const seek = prep.count === null ? iterationStartWall(prep, from) : null;
    try {
      for (const instance of ruleInstances(prep, seek)) {
        const start = instance.at;
        // Early stop past the range (the exact overlap decision stays in
        // the common admission path).
        if (to !== Infinity && start > to) break;
        if (admit(instance)) break;
      }
    } catch (error) {
      // The named resource-exhaustion error is deliberate and rethrown;
      // anything else is the library refusing a stored rule shape, which
      // makes the row unreadable — an expansion yields nothing instead of
      // failing the listing (explicit defensive read policy).
      if (
        error instanceof Error &&
        error.message.startsWith(
          "recurrence expansion exceeded its iteration budget",
        )
      )
        throw error;
      onUnreadable?.("Recurrence iteration failed");
      return [];
    }
  }

  for (const extra of prep.rdates) {
    admit(extra);
  }

  const ordered = [...byIdentity.values()].sort((a, b) => a.at - b.at);
  return ordered.map((entry) => entry.occurrence).slice(0, limit);
}

/* ------------------------------------------------------------------ *
 * Public: series split ("this and future").
 * ------------------------------------------------------------------ */

/**
 * Split a series at an occurrence. The tail is anchored on the first rule
 * occurrence at or after the split identity — never on an RDATE, so the
 * schedule keeps its phase (weekdays, week grid, month/year patterns) — and
 * carries the remaining COUNT: original minus every rule instance before
 * that anchor, EXDATEd instances included, RDATEs never charged. Additions
 * at or after the split ride the tail as `rdates`, even when they precede
 * the tail's own start, so the exact ordered occurrence set is preserved
 * across the boundary. When the rule cannot reach the split (COUNT spent or
 * UNTIL passed), the head keeps the original rule verbatim and the tail is
 * an additions-only row (`rrule: null`) whose own start plus its rdates are
 * its whole occurrence set — readable through the same listing pipeline.
 * The head closes with `UNTIL` one second (one day for all-day rows) before
 * the anchor, serialized UTC for zoned timed rows; exclusions are routed to
 * every side that still holds a candidate they mask — an exclusion may be
 * retained on both sides (a duplicated addition across the boundary, or a
 * wall-date exclusion covering candidates on both) — and raw tokens are
 * partitioned, never dropped.
 *
 * Anchoring tolerance: a split point that falls between occurrences snaps
 * to the first available one. Series that cannot honor the split throw so
 * the calling route answers with an error instead of a broken row.
 */
export function splitSeries(
  event: Event,
  occurrenceStart: string | number,
): { head: Event; tail: Event } {
  if (typeof event.rrule !== "string" || !event.rrule.trim())
    throw new Error("splitSeries requires a recurring event (rrule)");
  const splitAt =
    typeof occurrenceStart === "number"
      ? occurrenceStart
      : Date.parse(occurrenceStart);
  if (typeof splitAt !== "number" || Number.isNaN(splitAt))
    throw new Error("split point must be a parseable date or datetime");
  const prep = prepare(event);
  if (!prep || !prep.recur || !prep.tokens)
    throw new Error("splitSeries requires a validated recurring event");

  // All-day split points are calendar dates in the date domain expansion
  // uses; timed split points are absolute instants (identities grow with
  // wall fields, so instant boundaries are wall boundaries).
  const parts =
    prep.allDay && typeof occurrenceStart === "string"
      ? parseTimeParts(occurrenceStart)
      : null;
  const stopIdentity = prep.allDay
    ? parts && parts.type === "date"
      ? Date.parse(
          `${pad(parts.year, 4)}-${pad(parts.month, 2)}-${pad(parts.day, 2)}T00:00:00Z`,
        )
      : Date.parse(`${dateKeyOf(zoneWall(prep.zone, splitAt))}T00:00:00Z`)
    : splitAt;
  const excluded = (instance: Yield): boolean =>
    exclusionMatches(prep, instance.wall, instance.at);

  // Rule anchor: walk the rule's own history when COUNT is accounted for
  // (bounded by the validated COUNT), otherwise seek near the split point;
  // both keep identities the consumer compares against the split identity.
  let ruleAnchor: Yield | null = null;
  let consumed = 0;
  if (prep.count !== null) {
    const prior: Yield[] = [];
    for (const instance of ruleInstances(prep, null)) {
      if (instance.at >= stopIdentity && !excluded(instance)) {
        ruleAnchor = instance;
        break;
      }
      prior.push(instance);
    }
    consumed = prior.length;
  } else {
    for (const instance of ruleInstances(
      prep,
      iterationStartWall(prep, stopIdentity),
    )) {
      if (instance.at >= stopIdentity && !excluded(instance)) {
        ruleAnchor = instance;
        break;
      }
    }
  }

  // The tail follows the rule's phase, not an RDATE: when the rule still
  // produces occurrences at or after the split, its next one anchors the
  // tail and the additions ride as `rdates`.
  const rdateAnchor =
    prep.rdates
      .filter(
        (extra) =>
          extra.at >= stopIdentity &&
          !exclusionMatches(prep, extra.wall, extra.at),
      )
      .sort((a, b) => a.at - b.at)[0] ?? null;
  const anchor: Yield | null = ruleAnchor
    ? { wall: ruleAnchor.wall, at: ruleAnchor.at }
    : rdateAnchor
      ? { wall: rdateAnchor.wall, at: rdateAnchor.at }
      : null;
  if (!anchor)
    throw new Error(
      `split point is not part of the series: no occurrence at or after ${
        typeof occurrenceStart === "number"
          ? new Date(occurrenceStart).toISOString()
          : occurrenceStart
      }`,
    );

  // Exception routing by covered candidate sets, never by a first-match
  // predicate. A side's candidates: the head holds every rule instance
  // before the anchor (when the rule cannot reach the split the head keeps
  // the original rule verbatim, so it holds the whole rule, excluded
  // instances included) plus additions before the split; the tail holds the
  // anchor onward plus additions at or after the split. An exclusion is
  // copied to EVERY side that still holds a candidate it masks:
  // - an instant identity covers the one candidate carrying it — and one
  //   identity can be covered on both sides when a duplicated RDATE sits on
  //   the far side of the boundary (the head needs the mask for its rule
  //   instance, the tail for its addition);
  // - a plain wall date on a timed series is date coverage, not an instant:
  //   it masks every candidate sharing that wall date whichever side they
  //   land on (and any later instance), so the raw date token is copied to
  //   both sides — inert where no candidate matches, and never compared as
  //   a midnight instant against a timed anchor;
  // - an all-day date token is a plain date identity and routes like an
  //   instant.
  const tailRdateIdentities = new Set<number>();
  const headRdateIdentities = new Set<number>();
  for (const extra of prep.rdates) {
    if (extra.at >= stopIdentity) tailRdateIdentities.add(extra.at);
    else headRdateIdentities.add(extra.at);
  }
  const headExdates: string[] = [];
  const tailExdates: string[] = [];
  for (const raw of event.exdates ?? []) {
    const value = exclusionOf(raw, prep.zone, prep.allDay);
    if (value === null) {
      headExdates.push(raw); // unparseable tokens stay with the head
      continue;
    }
    // A plain date on a timed series is wall-date coverage, not an instant
    // identity: it never routes through a midnight surrogate here. The
    // pass below copies it to both sides.
    if (!prep.allDay && !("instant" in value)) continue;
    const identity =
      "instant" in value
        ? value.instant
        : Date.parse(`${value.date}T00:00:00Z`);
    // Head when the head still holds candidates it covers: before the
    // anchor for a rule-backed head, always for a verbatim-rule head (a
    // rule that cannot reach the split keeps every instance, excluded
    // ones included). Tail when the tail holds covered candidates: the
    // anchor onward, or a duplicated addition carrying the same identity.
    const anchorsHead = ruleAnchor ? identity < ruleAnchor.at : true;
    if (anchorsHead) headExdates.push(raw);
    if (
      (ruleAnchor ? identity >= ruleAnchor.at : false) ||
      tailRdateIdentities.has(identity)
    )
      tailExdates.push(raw);
  }
  // Wall-date coverage on a timed series: the token masks every candidate
  // sharing that wall date on either side (and any later instance), so the
  // raw token belongs on both sides — inert where no candidate matches.
  if (!prep.allDay) {
    for (const raw of event.exdates ?? []) {
      const value = exclusionOf(raw, prep.zone, false);
      if (value === null || !("date" in value)) continue;
      if (!headExdates.includes(raw)) headExdates.push(raw);
      if (!tailExdates.includes(raw)) tailExdates.push(raw);
    }
  }

  const rdateGoesTail = (raw: unknown): boolean => {
    const value = parseTimeValue(String(raw), prep.zone);
    if (!value) return false; // unparseable: stays with the head
    const identity =
      value.kind === "instant"
        ? value.at
        : Date.parse(`${value.date}T00:00:00Z`);
    return identity >= stopIdentity;
  };
  const headRdates = (event.rdates ?? []).filter((raw) => !rdateGoesTail(raw));
  const tailRdates = (event.rdates ?? []).filter((raw) => rdateGoesTail(raw));

  // Head: close the rule before the anchor (UTC `UNTIL` for zoned timed
  // rows, a date for all-day). Without a rule anchor the whole original
  // instance set predates the split, so the original rule stands verbatim.
  const headTokens = new Map(prep.tokens);
  if (ruleAnchor) {
    headTokens.delete("COUNT");
    if (prep.allDay) {
      headTokens.set(
        "UNTIL",
        compactDate(dateKeyOf(wallFromNaive(anchor.at - MS_PER_DAY))),
      );
    } else {
      headTokens.set("UNTIL", compactUtc(anchor.at - 1000));
    }
  }
  const headRule = rebuildRule(headTokens);

  // Tail: the remainder of the rule from the anchor.
  const tailTokens = new Map(prep.tokens);
  if (ruleAnchor && prep.count !== null)
    tailTokens.set("COUNT", String(Math.max(1, prep.count - consumed)));
  const tailRule = ruleAnchor ? rebuildRule(tailTokens) : null;

  const head: Event = {
    ...event,
    rrule: headRule,
    exdates: headExdates,
    rdates: headRdates,
  };
  const now = new Date().toISOString();
  const tailOccurrence = occurrenceOf(prep, anchor);
  const tail: Event = {
    ...event,
    id: newUid(),
    uid: newUid(),
    starts_at: tailOccurrence.starts_at,
    ends_at: tailOccurrence.ends_at,
    rrule: tailRule,
    exdates: tailExdates,
    rdates: tailRdates,
    recurrence_id: null,
    revision: 1,
    created_at: now,
    updated_at: now,
  };
  return { head, tail };
}

/* ------------------------------------------------------------------ *
 * Public: shared range-listing pipeline (server + demo double).
 * ------------------------------------------------------------------ */

/**
 * Identity of a stored `recurrence_id` value: the absolute instant for timed
 * rows (explicit offsets make it zone-independent; floating resolves in the
 * row's own zone) and the calendar date for all-day rows, in the same shape
 * both writers file exceptions under.
 */
export function storedIdentity(row: Event): string | null {
  if (row.recurrence_id === null) return null;
  const zone = resolvableZone(row.timezone);
  const value = parseTimeValue(row.recurrence_id, zone);
  if (!value) return null;
  return value.kind === "instant" ? `i${value.at}` : `d${value.date}`;
}

const rowIsExpandable = (row: Event): boolean =>
  row.rrule !== null || (Array.isArray(row.rdates) && row.rdates.length > 0);

/**
 * The ranged-listing pipeline shared by the server and the demo double.
 * Exception rows (same calendar and UID carrying a `recurrence_id`)
 * suppress the master occurrence they replace — whatever the override's
 * own range, title or filters — and the replacement is returned when the
 * caller's filters admit it. Suppression runs during candidate collection,
 * so an overridden original never consumes an expansion slot and each
 * series still fills its share of the budget with real results. Series
 * expand into their occurrences; the plan's 1,000-per-query cap applies
 * across all series in stored-row order, with the per-series defensive
 * ceiling on top. A rule-bearing row the recurrence library refuses
 * expands to nothing and is reported through `onSkipped` (when given)
 * instead of failing the listing. Ordering matches the pre-existing
 * listing sort.
 */
export function expandEventRange(
  events: Event[],
  range: { from: number | null; to: number | null; budget?: number },
  visible: (row: Event) => boolean = () => true,
  onSkipped?: (event: Event, message: string) => void,
): Event[] {
  return expandEventRangeDetailed(events, range, visible, onSkipped).rows;
}

/**
 * The identical pipeline with honest completeness (Task 11 fix round 1):
 * `rows` are exactly what `expandEventRange` answers, and `expansion`
 * records whether the per-query budget or a per-series cap left any
 * visible occurrence unlisted. API/UI call sites keep `expandEventRange`
 * (unchanged semantics); callers that make an availability claim — the
 * agent's free/busy read — must consult `expansion.complete` and refuse a
 * read that cannot be proven whole.
 */
export function expandEventRangeDetailed(
  events: Event[],
  range: { from: number | null; to: number | null; budget?: number },
  visible: (row: Event) => boolean = () => true,
  onSkipped?: (event: Event, message: string) => void,
): RangeExpansion {
  const budget = range.budget ?? MAX_OCCURRENCES_PER_QUERY;
  const completeStatus = (
    accepted: number,
    skippedSeries: number,
  ): ExpansionStatus => ({
    budget,
    accepted,
    skippedSeries,
    complete: skippedSeries === 0,
  });
  const from = range.from ?? -Infinity;
  const to = range.to ?? Infinity;
  if (from === -Infinity && to === Infinity) {
    const rows = events
      .filter((event) => visible(event))
      .map((event) => ({ ...event }));
    return { rows, expansion: completeStatus(rows.length, 0) };
  }
  // Reversed bounds admit nothing (Task 11 fix round 1): a range walk
  // forward from `from` to `to` is undefined when the end precedes the
  // start, so the empty answer is explicit here instead of an artifact of
  // the overlap arithmetic (which a long event spanning both bounds used
  // to fail).
  if (from > to) return { rows: [], expansion: completeStatus(0, 0) };

  // Overrides are indexed from every stored row before any filter: a moved
  // or differently filtered replacement still hides its original.
  const overrides = new Map<string, Event[]>();
  for (const row of events) {
    if (row.recurrence_id === null) continue;
    const key = `${row.calendar_id}\u0000${row.uid}\u0000${storedIdentity(row)}`;
    const bucket = overrides.get(key);
    if (bucket) bucket.push(row);
    else overrides.set(key, [row]);
  }
  const suppressed = (master: Event, occurrence: Occurrence): boolean =>
    overrides.has(
      `${master.calendar_id}\u0000${master.uid}\u0000${storedIdentity({
        ...master,
        recurrence_id: occurrence.recurrence_id,
      })}`,
    );

  const expansionRows: Event[] = [];
  const directRows: Event[] = [];
  // Completeness starts positive and every cap it brushes marks it unknown:
  // a skipped series, a series that returned exactly its slice of the
  // budget, and a walk the guard killed all mean rows may be missing.
  let skippedSeries = 0;
  let unreadableSeries = 0;
  let complete = true;
  for (const event of events) {
    if (!visible(event)) continue;
    if (!rowIsExpandable(event)) {
      if (eventsOverlap(event, from, to)) directRows.push(event);
      continue;
    }
    if (expansionRows.length >= budget) {
      skippedSeries += 1;
      complete = false;
      continue;
    }
    const perSeriesLimit = Math.min(
      MAX_OCCURRENCES_PER_SERIES,
      budget - expansionRows.length,
    );
    const occurrences = expandEvent(
      event,
      from,
      to,
      perSeriesLimit,
      (occurrence) => suppressed(event, occurrence),
      (message) => {
        complete = false;
        unreadableSeries += 1;
        onSkipped?.(event, message);
      },
    );
    // Exactly at the series' slice of the budget is indeterminate: the
    // window may hold more instances of this very series.
    if (occurrences.length >= perSeriesLimit) complete = false;
    for (const occurrence of occurrences) {
      expansionRows.push({
        ...event,
        starts_at: occurrence.starts_at,
        ends_at: occurrence.ends_at,
        recurrence_id: occurrence.recurrence_id,
      });
    }
  }
  const rows = [...expansionRows, ...directRows]
    .sort(
      (a, b) =>
        Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
        a.title.localeCompare(b.title),
    )
    .map((row) => ({ ...row }));
  return {
    rows,
    expansion: {
      budget,
      accepted: rows.length,
      skippedSeries,
      complete,
      ...(unreadableSeries > 0 ? { unreadableSeries } : {}),
    },
  };
}
