/* ------------------------------------------------------------------ *
 * ICS parsing (calendar-surface plan, Task 6)
 *
 * `parseICS` turns an iCalendar file into the stored event shape without
 * expanding anything: RRULE, EXDATE and RDATE ride the row verbatim, all-day
 * rows keep their `YYYY-MM-DD` dates, and timed rows store absolute offset
 * instants exactly like locally created events (review fix 3's rule: a timed
 * event stores an instant, never a floating local time).
 *
 * Timezones follow the brief's ladder: a `TZID` that the feed defines with a
 * `VTIMEZONE` resolves through ical.js's zone data; a `TZID` that is an IANA
 * name resolves through `Intl` (some producers omit the VTIMEZONE); anything
 * else falls back to the feed zone's fixed offset (whole hours map to the
 * IANA `Etc/GMT±h` zones so recurrence keeps its wall time; sub-hour or
 * out-of-range offsets and truly unknown ids leave the row unimported rather
 * than stored at a wrong instant).
 *
 * Browser-safe like `shared/recurrence.ts`: no node imports — the server and
 * the demo double share this module so they cannot drift.
 * ------------------------------------------------------------------ */

import ICAL from "ical.js";
import type { EventStatus } from "./calendar-types.js";
import { makeCalendarRules } from "./calendar-rules.js";

/**
 * The import size cap (plan Task 6): a feed larger than 5 MB is refused with
 * a named error, both for pasted/uploaded content and for downloads.
 */
export const ICS_MAX_BYTES = 5 * 1024 * 1024;

/** A whole-feed refusal: the bytes are not an iCalendar file. */
export class ICSFormatError extends Error {
  constructor(
    message = "The file is not a valid iCalendar (ICS) feed",
  ) {
    super(message);
    this.name = "ICSFormatError";
  }
}

/** A URL the importer will not fetch (scheme or target refused). */
export class ICSUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ICSUrlError";
  }
}

/** One parsed feed row in the stored shape. */
export type ParsedICSEvent = {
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
};

export type ICSFeed = {
  events: ParsedICSEvent[];
  /** Feed rows dropped during the parse (unreadable, unusable or UID-less). */
  skipped: number;
};

const pad = (value: number, width = 2) => String(value).padStart(width, "0");
const MS_PER_DAY = 86_400_000;

/* ------------------------------------------------------------------ *
 * Wall clock ↔ instant through Intl (the recurrence engine's policy,
 * kept local so the parser stays self-contained).
 * ------------------------------------------------------------------ */

type Wall = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function zoneFormatter(zone: string): Intl.DateTimeFormat | null {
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
    return null;
  }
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
    const part = formatter.formatToParts(new Date(at)).find((p) => p.type === type);
    return Number(part?.value ?? "0") || 0;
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

/**
 * The earliest instant whose wall clock in `zone` is `wall` (the repeated
 * fall-back hour resolves to the first instant everywhere). `null` when the
 * wall time never occurs (spring-forward gap) — the row is skipped then,
 * never guessed.
 */
function wallToInstant(zone: string, wall: Wall): string | null {
  const naive = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  // Probe the zone's offset at a few instants around the wall time (the
  // recurrence engine's candidate set): a fixed-offset zone yields one
  // candidate, a DST zone yields the two offsets either side of a
  // transition, and the match below picks the instants whose wall clock
  // really equals `wall`.
  const offsets = new Set<number>();
  for (const probe of [
    naive - MS_PER_DAY - 2 * 3_600_000,
    naive - 3_600_000,
    naive + 3_600_000,
    naive + MS_PER_DAY + 2 * 3_600_000,
  ]) {
    const probeWall = zoneWall(zone, probe);
    const probeNaive = Date.UTC(
      probeWall.year,
      probeWall.month - 1,
      probeWall.day,
      probeWall.hour,
      probeWall.minute,
      probeWall.second,
    );
    offsets.add(probeNaive - probe);
  }
  const found: number[] = [];
  for (const offset of offsets) {
    const at = naive - offset;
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
  if (found.length === 0) return null;
  return new Date(found.sort((a, b) => a - b)[0]).toISOString();
}

/**
 * A feed zone the IANA name lookup cannot resolve keeps its wall time by
 * storing the fixed offset the VTIMEZONE gave: whole hours map onto the IANA
 * `Etc/GMT±h` zones (inverted sign, per the POSIX convention those names
 * use) so recurrence expansion runs in the same wall clock; sub-hour and
 * out-of-range offsets read as UTC on the absolute instants.
 */
function fixedOffsetZone(offsetMs: number): string {
  if (offsetMs === 0) return "UTC";
  const hours = offsetMs / 3_600_000;
  if (!Number.isInteger(hours) || Math.abs(hours) > 14) return "UTC";
  return hours > 0 ? `Etc/GMT-${hours}` : `Etc/GMT+${-hours}`;
}

/* ------------------------------------------------------------------ *
 * Property readers
 * ------------------------------------------------------------------ */

type IcsTime = { isDate: boolean } & Record<string, unknown>;
const isIcsTime = (value: unknown): value is IcsTime =>
  typeof value === "object" &&
  value !== null &&
  "isDate" in (value as Record<string, unknown>);

const wallOf = (time: IcsTime): Wall => ({
  year: Number(time.year),
  month: Number(time.month),
  day: Number(time.day),
  hour: Number(time.hour),
  minute: Number(time.minute),
  second: Number(time.second),
});

const dateOnly = (time: IcsTime): string => {
  const wall = wallOf(time);
  return `${pad(wall.year, 4)}-${pad(wall.month)}-${pad(wall.day)}`;
};

const tzidOf = (prop: ICAL.Property): string | null => {
  const tzid = prop.getParameter("tzid");
  return typeof tzid === "string" && tzid.trim() ? tzid.trim() : null;
};

const jsDate = (time: IcsTime): Date =>
  (time as unknown as { toJSDate(): Date }).toJSDate();

/**
 * The absolute instant of one date-time value. A valid IANA zone wins over
 * any feed-defined zone with the same id (review fix 5): the stored label
 * and the stored instant must describe the same zone, so a feed that
 * redefines `America/New_York` cannot move its rows off the real zone. A
 * feed's own zone data only resolves ids Intl cannot name; anything else —
 * and any TZID-less (Zulu or floating) value — reads through ical.js's
 * UTC-offset zero zones. `null` when the value's zone is unknown — the
 * caller drops the row rather than storing a guessed instant.
 */
function instantOf(time: IcsTime, tzid: string | null): string | null {
  if (tzid === null) return jsDate(time).toISOString();
  if (zoneFormatter(tzid)) return wallToInstant(tzid, wallOf(time));
  if (ICAL.TimezoneService.has(tzid)) return jsDate(time).toISOString();
  return null;
}

/**
 * The parse-time value strings of a property (review fix 3): ical.js keeps
 * every value verbatim in jCal and normalizes only when a value is
 * converted into an ICAL.Time, so these strings are the feed's own tokens —
 * including impossible dates (`2026-02-30T09:00:00Z`) that the library
 * would silently roll over to March. Non-string values (PERIOD additions
 * and other structured types) return `null`: the caller refuses the row
 * rather than storing a weakened schedule.
 */
function rawTokenValues(prop: ICAL.Property): string[] | null {
  const values = (prop.jCal as unknown[]).slice(3);
  const tokens: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") return null;
    tokens.push(value);
  }
  return tokens;
}

function validCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= days[month - 1];
}

/** Compact ICS shapes: `YYYYMMDD` and `YYYYMMDDTHHMMSS(Z|±HHMM)?`. */
const COMPACT_DATE = /^\d{8}$/;
const COMPACT_DATETIME = /^\d{8}T\d{6}(?:Z|[+-]\d{4})?$/;

/**
 * Classify one compact wire token STRICTLY (review fix 3, round 3): a token
 * is `"ok"` only when it is a well-shaped RFC 5545 DATE or DATE-TIME with
 * in-range calendar/clock fields and a legal zone suffix (`Z` or `±HHMM`).
 * Everything else — unknown separators (`20260107X090000Z`), trailing
 * garbage (`20260107T090000Zgarbage`), extended forms, empty zone suffixes,
 * out-of-range fields — is `"malformed"` and refuses the feed BEFORE
 * ical.js can silently repair it (the library slices date/clock fields and
 * drops malformed suffixes, so post-parse validation could never see the
 * damage). A `20260107T090000Zgarbage`-style token therefore answers
 * `ics-malformed`, never an imported row.
 */
function classifyCompactDateToken(token: string): "ok" | "malformed" {
  if (COMPACT_DATE.test(token)) {
    return validCalendarDate(
      Number(token.slice(0, 4)),
      Number(token.slice(4, 6)),
      Number(token.slice(6, 8)),
    )
      ? "ok"
      : "malformed";
  }
  if (!COMPACT_DATETIME.test(token)) return "malformed";
  if (
    !validCalendarDate(
      Number(token.slice(0, 4)),
      Number(token.slice(4, 6)),
      Number(token.slice(6, 8)),
    )
  )
    return "malformed";
  const hour = Number(token.slice(9, 11));
  const minute = Number(token.slice(11, 13));
  const second = Number(token.slice(13, 15));
  if (hour > 23 || minute > 59 || second > 60) return "malformed";
  const zone = token.slice(15);
  if (zone === "") return "ok"; // floating DATE-TIME
  if (zone === "Z") return "ok";
  const offset = /^[+-](\d{4})$/.exec(zone);
  if (offset === null) return "malformed";
  return Number(offset[0].slice(1, 3)) <= 23 && Number(offset[0].slice(3, 5)) <= 59
    ? "ok"
    : "malformed";
}

/** Whether one compact wire token names an absolute instant on its own. */
const isAbsoluteWireToken = (token: string): boolean => /Z$|[+-]\d{4}$/.test(token);

/** Whether one compact wire token is a plain DATE (no time part). */
const isDateWireToken = (token: string): boolean => COMPACT_DATE.test(token);

/**
 * The compact token shapes the recurrence reader's identity parser
 * actually accepts (review round 4, N4; field constraints added round 5):
 * `YYYYMMDD` dates with a real calendar date, and `YYYYMMDDTHHMMSS`
 * date-times with an optional trailing `Z` whose clock fields the reader
 * enforces — hour ≤ 23, minute ≤ 59 and SECOND ≤ 59 (a syntactically
 * legal leap second is not readable by the reader and refuses the whole
 * row rather than being stored and silently ignored). Compact numeric
 * offsets (`+0530`) and PERIOD pairs are NOT readable by the stored
 * contract, so representability is never inferred from a `Z`/offset
 * suffix: every token must pass this gate before it is stored, and a
 * token that fails refuses the whole row instead of being stored and
 * silently dropped during expansion.
 */
const READER_DATE = /^\d{8}$/;
const READER_COMPACT_DATETIME = /^\d{8}T\d{6}Z?$/;
const readerAccepts = (token: string): boolean => {
  const compactDate = READER_DATE.test(token);
  if (!compactDate && !READER_COMPACT_DATETIME.test(token)) return false;
  if (
    !validCalendarDate(
      Number(token.slice(0, 4)),
      Number(token.slice(4, 6)),
      Number(token.slice(6, 8)),
    )
  )
    return false;
  if (compactDate) return true;
  return (
    Number(token.slice(9, 11)) <= 23 &&
    Number(token.slice(11, 13)) <= 59 &&
    Number(token.slice(13, 15)) <= 59
  );
};

/** The wall-clock fields of a compact floating DATE-TIME token. */
function wireWall(token: string): Wall {
  return {
    year: Number(token.slice(0, 4)),
    month: Number(token.slice(4, 6)),
    day: Number(token.slice(6, 8)),
    hour: Number(token.slice(9, 11)),
    minute: Number(token.slice(11, 13)),
    second: Number(token.slice(13, 15)),
  };
}

/** Property names whose wire values are date/date-time tokens. */
const DATE_VALUE_PROPERTIES = new Set([
  "DTSTART",
  "DTEND",
  "EXDATE",
  "RDATE",
  "RECURRENCE-ID",
]);

/** The recurrence properties the scanner captures verbatim per VEVENT. */
const RECURRENCE_PROPERTIES = new Set(["RRULE", "EXDATE", "RDATE"]);

/**
 * The declared VALUE type of a date-valued property line (review round 4):
 * `null` when the line declares none, `"unknown"` for any unrecognized
 * VALUE on a date property. Quoted parameter values are unwrapped; the
 * first VALUE parameter wins.
 */
function declaredValueType(
  line: string,
): "DATE" | "DATE-TIME" | "PERIOD" | "unknown" | null {
  const separator = line.indexOf(":");
  for (const param of line.slice(0, separator).split(";").slice(1)) {
    const equals = param.indexOf("=");
    if (equals <= 0) continue;
    if (param.slice(0, equals).trim().toUpperCase() !== "VALUE") continue;
    const raw = param.slice(equals + 1).trim();
    const value =
      raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')
        ? raw.slice(1, -1)
        : raw;
    const upper = value.toUpperCase();
    if (upper === "DATE" || upper === "DATE-TIME" || upper === "PERIOD")
      return upper;
    return "unknown";
  }
  return null;
}

/**
 * Wire-level date-token validation (review fix 3, rounds 2–4): ical.js
 * normalizes at parse time — an impossible date survives into jCal (caught
 * again at conversion), but a malformed separator/suffix is repaired or
 * dropped entirely, so `20260107X090000Z` would import as a well-shaped
 * token. Every DATE/DATE-TIME token must be strictly well-shaped and
 * in-range here, AND must match the property's declared VALUE type —
 * `EXDATE;VALUE=DATE:20260107T090000Z` is a mismatch and refuses the feed.
 * PERIOD values are recognized only as an RDATE type (declared or implied
 * by the `/` shape) and are deferred to the row-level logic, which refuses
 * the whole affected row because the stored contract cannot represent
 * them; a PERIOD shape anywhere else is a malformed date token.
 */
function validWireDateLine(line: string): boolean {
  const separator = line.indexOf(":");
  if (separator <= 0) return false;
  const name = line.slice(0, separator).split(";")[0].toUpperCase();
  if (!DATE_VALUE_PROPERTIES.has(name)) return true;
  const declared = declaredValueType(line);
  if (declared === "unknown") return false;
  const value = line.slice(separator + 1);
  if (value.trim() === "") return false;
  if (declared === "PERIOD") return name === "RDATE";
  return value.split(",").every((token) => {
    const compact = token.trim();
    if (compact.includes("/")) {
      // An implied PERIOD shape is recognized only on an RDATE that
      // declares NO VALUE (the row is then refused whole by the reader
      // gate); an explicit DATE or DATE-TIME declaration plus a slash is
      // a type mismatch and refuses the feed (review round 5).
      return declared === null && name === "RDATE";
    }
    if (classifyCompactDateToken(compact) !== "ok") return false;
    // The token's actual shape must match the declared type.
    if (declared === "DATE") return isDateWireToken(compact);
    if (declared === "DATE-TIME") return !isDateWireToken(compact);
    return true;
  });
}

/**
 * Strict validation of one raw date or date-time token BEFORE ical.js
 * normalizes it (review fix 3): impossible calendar dates (Feb 30), out of
 * range clock fields and malformed offsets are refused instead of being
 * rolled into a different real instant and stored as if the feed said so.
 * Extended ISO shape is what ical.js carries in jCal; a trailing `Z` or a
 * numeric offset marks the token absolute, and a leap second `:60` stays
 * legal per RFC 5545.
 */
function validRawDateToken(token: string): boolean {
  const [datePart, timePart, ...rest] = token.split("T");
  if (datePart === undefined || rest.length > 0) return false;
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (date === null) return false;
  if (!validCalendarDate(Number(date[1]), Number(date[2]), Number(date[3])))
    return false;
  if (timePart === undefined) return true; // a plain DATE token
  const time = /^(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})?$/i.exec(
    timePart,
  );
  if (time === null) return false;
  const [, hour, minute, second, zone] = time;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 60)
    return false;
  if (zone === undefined || zone.toUpperCase() === "Z") return true;
  const offset = /^[+-](\d{2}):(\d{2})$/.exec(zone);
  if (offset === null) return false;
  return Number(offset[1]) <= 23 && Number(offset[2]) <= 59;
}

/** Whether one raw date-time token names an absolute instant on its own. */
const isAbsoluteToken = (token: string): boolean =>
  /Z$|[+-]\d{2}:\d{2}$/i.test(token);

/**
 * One DTSTART/DTEND/EXDATE/RDATE/RECURRENCE-ID value in the stored shape:
 * `YYYY-MM-DD` for date-only values, an absolute offset instant otherwise.
 * Every raw token is validated first; an impossible date is a refusal, not
 * a normalization.
 */
function storedMoment(prop: ICAL.Property): {
  value: string;
  allDay: boolean;
  tzid: string | null;
} | null {
  const raws = rawTokenValues(prop);
  if (raws === null || raws.length === 0) return null;
  if (raws.some((token) => !validRawDateToken(token))) return null;
  const time = prop.getFirstValue();
  if (!isIcsTime(time)) return null;
  const tzid = tzidOf(prop);
  if (time.isDate) return { value: dateOnly(time), allDay: true, tzid };
  const instant = instantOf(time, tzid);
  return instant === null ? null : { value: instant, allDay: false, tzid };
}

/**
 * The event's stored timezone: the IANA name when the TZID is one, the feed
 * zone's fixed offset when it is not, UTC for floating/Zulu and all-day
 * rows. `offsetMs` is the feed zone's offset at this value (from the VTIMEZONE
 * data ical.js applied), used only for the fixed-offset fallback.
 */
function storedZone(
  tzid: string | null,
  allDay: boolean,
  offsetMs: number | null,
): string {
  if (tzid === null) return "UTC";
  if (zoneFormatter(tzid)) return tzid;
  if (!allDay && offsetMs !== null) return fixedOffsetZone(offsetMs);
  return "UTC";
}

/** The VTIMEZONE offset ical.js applied to this value: wall clock − absolute. */
function feedZoneOffsetMs(time: IcsTime): number | null {
  const wall = wallOf(time);
  const asUtc =
    Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  try {
    const unixMs = (time as unknown as { toUnixTime(): number }).toUnixTime() * 1000;
    if (!Number.isFinite(unixMs)) return null;
    return asUtc - unixMs;
  } catch {
    return null;
  }
}

const textOf = (component: ICAL.Component, name: string): string => {
  const value = component.getFirstPropertyValue(name);
  return typeof value === "string" ? value : "";
};

/** ICS statuses map onto the three stored values; anything else confirms. */
function statusOf(component: ICAL.Component): EventStatus {
  const raw = textOf(component, "status").trim().toUpperCase();
  if (raw === "TENTATIVE") return "tentative";
  if (raw === "CANCELLED") return "cancelled";
  return "confirmed";
}

/**
 * EXDATE/RDATE tokens preserved in the feed's own WIRE form (review fix 3,
 * round 3), or the row is refused. Absolute tokens (trailing `Z` or an
 * explicit offset), plain DATE tokens and floating tokens whose zone the
 * event's STORED zone resolves faithfully are stored exactly as written —
 * the recurrence engine resolves a floating token in the event's zone, so
 * that is only faithful when it yields the same instant the token's own
 * TZID names (N3): a valid IANA TZID matching the stored zone, or a
 * constant-offset custom zone stored as its `Etc/GMT±H` equivalent, pass;
 * a sub-hour custom zone stored as `UTC` does NOT (its 09:00 would resolve
 * to 09:00Z instead of 03:30Z and resurrect the excluded occurrence).
 * Whenever faithfulness cannot be proven — unknown zone, offset mismatch,
 * an unreadable value — the whole row is refused: the stored exclusions are
 * never replaced by a weaker or differently-zoned list, and no canonical
 * rewrite of the feed's token is ever labelled raw.
 */
function momentList(
  props: ICAL.Property[],
  wireLines: string[][],
  storedZone: string,
): string[] | null {
  const tokens: string[] = [];
  // The wire lines and the parsed properties are the same lines in the same
  // document order; a divergence means the capture cannot be trusted.
  if (props.length !== wireLines.length) return null;
  for (let line = 0; line < props.length; line += 1) {
    const prop = props[line];
    const wireTokens = wireLines[line];
    if (wireTokens.length === 0) return null;
    const tzid = tzidOf(prop);
    // Per-token values in wire order (only needed for floating tokens).
    let values: unknown[] | null = null;
    const needValues = wireTokens.some(
      (token) => !isDateWireToken(token) && !isAbsoluteWireToken(token),
    );
    if (needValues) {
      try {
        values = prop.getValues();
      } catch {
        return null;
      }
      if (values.length !== wireTokens.length) return null;
    }
    for (let index = 0; index < wireTokens.length; index += 1) {
      const token = wireTokens[index];
      // Every token must be a shape the recurrence reader can actually
      // parse (N4) — PERIOD pairs and compact numeric offsets refuse the
      // row here rather than being stored and silently dropped during
      // expansion.
      if (!readerAccepts(token)) return null;
      // Absolute and DATE tokens carry their identity on their face.
      if (isAbsoluteWireToken(token) || isDateWireToken(token)) {
        tokens.push(token);
        continue;
      }
      // A floating token: prove the stored zone resolves it to the instant
      // its own TZID names before storing it verbatim.
      const value = values?.[index];
      if (!isIcsTime(value)) return null;
      const trueInstant = instantOf(value, tzid);
      if (trueInstant === null) return null; // unknown zone: refuse the row
      const storedInstant = wallToInstant(storedZone, wireWall(token));
      if (storedInstant === null || storedInstant !== trueInstant)
        return null; // the stored zone cannot faithfully resolve the token
      tokens.push(token);
    }
  }
  return tokens;
}

/** The inclusive end date for an all-day row from the feed's exclusive DTEND. */
function shiftDay(date: string, days: number): string {
  const at = Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
  );
  return new Date(at + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Parse one VEVENT. Returns `null` when the row cannot be placed on the
 * timeline (unreadable or unknown-zone values, an unusable RRULE, no UID) —
 * the caller counts it as skipped instead of storing a guessed row.
 */
function rowFrom(
  vevent: ICAL.Component,
  wireRecurrence: RawEventRecurrence,
): ParsedICSEvent | null {
  try {
    const uidValue = vevent.getFirstPropertyValue("uid");
    const uid =
      typeof uidValue === "string"
        ? uidValue.trim()
        : uidValue === null || uidValue === undefined
          ? ""
          : String(uidValue).trim();
    if (!uid) return null;
    const starts = vevent.getFirstProperty("dtstart");
    if (starts === null) return null;
    const start = storedMoment(starts);
    if (start === null) return null;

    let allDay = start.allDay;
    let endsAt: string;
    const dtend = vevent.getFirstProperty("dtend");
    const duration = vevent.getFirstProperty("duration");
    if (dtend !== null) {
      const end = storedMoment(dtend);
      if (end === null) return null;
      if (allDay && end.allDay) {
        // ICS all-day ends are exclusive; the stored token is the last
        // covered day (the renderers' convention).
        const inclusive = shiftDay(end.value, -1);
        endsAt = inclusive < start.value ? start.value : inclusive;
      } else {
        if (end.allDay) return null; // mismatched shapes cannot share a row
        endsAt = end.value;
      }
    } else if (duration !== null) {
      const span = duration.getFirstValue() as unknown as {
        toSeconds?: () => number;
      } | null;
      const seconds = typeof span?.toSeconds === "function" ? span.toSeconds() : Number.NaN;
      if (!Number.isFinite(seconds) || seconds < 0) return null;
      if (allDay) {
        const days = seconds / 86_400;
        endsAt = shiftDay(start.value, Math.max(0, Math.ceil(days) - 1));
      } else {
        endsAt = new Date(
          Date.parse(start.value) + Math.round(seconds * 1000),
        ).toISOString();
      }
    } else {
      endsAt = start.value;
    }

    let rrule: string | null = null;
    const rruleProp = vevent.getFirstProperty("rrule");
    if (rruleProp !== null) {
      // Parseability stays a gate (a rule the library cannot expand is not
      // importable); what is STORED is the value exactly as written on the
      // wire, captured before the library parse (review fix 3, round 3) —
      // never a canonical reconstruction of the parsed rule.
      const wireRule = wireRecurrence.rrule;
      if (wireRule === null || !wireRule.trim()) return null;
      const recur = rruleProp.getFirstValue() as unknown;
      if (recur === null || typeof recur !== "object") return null;
      rrule = wireRule;
    }

    // All-day rows keep their IANA context when the TZID names one (it is
    // unused by expansion); timed rows need a real zone on the stored shape.
    const startTzid = start.tzid;
    const offsetMs =
      startTzid !== null && ICAL.TimezoneService.has(startTzid)
        ? feedZoneOffsetMs(starts.getFirstValue() as unknown as IcsTime)
        : null;
    const timezone = storedZone(startTzid, allDay, offsetMs);

    // A present-but-unresolvable RECURRENCE-ID must never masquerade as a
    // master row: the exception's identity cannot be preserved, so the
    // whole row is refused (re-import keeps the stored master untouched).
    let recurrenceId: string | null = null;
    const recurrenceProp = vevent.getFirstProperty("recurrence-id");
    if (recurrenceProp !== null) {
      const moment = storedMoment(recurrenceProp);
      if (moment === null) return null;
      recurrenceId = moment.value;
    }

    // Exclusions/additions preserve the feed's own WIRE tokens where the
    // event's stored zone resolves them faithfully (see momentList);
    // anything unrepresentable refuses the row rather than weakening or
    // re-zoning the stored series.
    const exdates = momentList(
      vevent.getAllProperties("exdate"),
      wireRecurrence.exdates,
      timezone,
    );
    if (exdates === null) return null;
    const rdates = momentList(
      vevent.getAllProperties("rdate"),
      wireRecurrence.rdates,
      timezone,
    );
    if (rdates === null) return null;

    return {
      uid,
      title: textOf(vevent, "summary"),
      description: textOf(vevent, "description"),
      location: textOf(vevent, "location"),
      starts_at: start.value,
      ends_at: endsAt,
      all_day: allDay,
      timezone,
      rrule,
      exdates,
      rdates,
      recurrence_id: recurrenceId,
      status: statusOf(vevent),
    };
  } catch {
    return null;
  }
}

/**
 * Strict component-structure scan (calendar plan review fix 4) with
 * verbatim recurrence capture (review fix 3, round 3): ical.js pops its END
 * stack without checking names, so mismatched `END:` names, extra `END:`
 * lines, truncated components, property lines outside every component,
 * several roots and illegally nested calendar components all parse into a
 * plausible tree — and it rewrites date values into extended ISO and
 * reconstructs RRULEs, so the feed's own wire text never survives the
 * library parse. This scanner runs BEFORE the library parse, refuses
 * anything but one well-nested VCALENDAR, and returns each VEVENT's raw
 * RRULE/EXDATE/RDATE values exactly as written on the wire (folded
 * continuations undone first, which is RFC-logical, not a rewrite). The
 * property PARAMETERS stay with the parsed properties ical.js keeps
 * (identical lines), where they govern zone interpretation; the captured
 * VALUES are what the stored rows carry.
 *
 * `VCALENDAR` is legal only as THE root — a nested one is a second calendar
 * at any depth. Every other known component names the parent it may sit
 * under (review fix 4, round 2): VEVENT, VJOURNAL, VFREEBUSY and VTIMEZONE
 * under the root, VALARM under a VEVENT, STANDARD and DAYLIGHT under a
 * VTIMEZONE, and VTODO nowhere (this surface models VEVENT feeds only).
 * Unregistered names (X- and vendor components) may nest anywhere.
 */
const NEVER_A_COMPONENT = "__never__";
const COMPONENT_PARENTS: Record<string, string> = {
  VEVENT: "VCALENDAR",
  VTODO: NEVER_A_COMPONENT,
  VJOURNAL: "VCALENDAR",
  VFREEBUSY: "VCALENDAR",
  VTIMEZONE: "VCALENDAR",
  VALARM: "VEVENT",
  STANDARD: "VTIMEZONE",
  DAYLIGHT: "VTIMEZONE",
};

/** A VEVENT's recurrence data exactly as written on the wire. */
export type RawEventRecurrence = {
  /** The first RRULE value, verbatim (`FREQ=DAILY;COUNT=5`). */
  rrule: string | null;
  /** Each EXDATE line's value tokens, verbatim, in wire order. */
  exdates: string[][];
  /** Each RDATE line's value tokens, verbatim, in wire order. */
  rdates: string[][];
};

function scanStructure(text: string): RawEventRecurrence[] {
  const unfolded = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n[ \t]/g, "")
    .replace(/\n[ \t]/g, "")
    .replace(/\r[ \t]/g, "");
  const lines = unfolded.split(/\r\n|\n|\r/);
  const stack: string[] = [];
  const events: RawEventRecurrence[] = [];
  let roots = 0;
  let rootClosed = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (line === "") continue;
    const begin = /^BEGIN:(.+)$/i.exec(line);
    const end = /^END:(.+)$/i.exec(line);
    if (begin !== null) {
      const name = begin[1].trim().toUpperCase();
      if (name === "VCALENDAR") {
        // Exactly one root: a nested or repeated VCALENDAR is a second
        // calendar, not an ignorable detail.
        if (stack.length !== 0 || roots > 0 || rootClosed)
          throw new ICSFormatError();
        roots += 1;
      } else if (stack.length === 0) {
        throw new ICSFormatError(); // component outside any root
      } else {
        const requiredParent = COMPONENT_PARENTS[name];
        if (requiredParent === NEVER_A_COMPONENT)
          throw new ICSFormatError(); // e.g. a VTODO
        if (requiredParent !== undefined && stack[stack.length - 1] !== requiredParent)
          throw new ICSFormatError(); // misplaced component
      }
      if (name === "VEVENT") {
        // Document order matches `getAllSubcomponents("vevent")` later.
        events.push({ rrule: null, exdates: [], rdates: [] });
      }
      stack.push(name);
    } else if (end !== null) {
      const name = end[1].trim().toUpperCase();
      if (stack.length === 0) throw new ICSFormatError(); // extra END
      const top = stack.pop() as string;
      if (top !== name) throw new ICSFormatError(); // mismatched END
      if (stack.length === 0) rootClosed = true;
    } else if (stack.length === 0) {
      throw new ICSFormatError(); // property outside any component
    } else if (!validWireDateLine(line)) {
      throw new ICSFormatError(); // malformed date token on the wire
    } else if (stack[stack.length - 1] === "VEVENT") {
      const eventName = line.slice(0, line.indexOf(":")).split(";")[0].toUpperCase();
      if (!RECURRENCE_PROPERTIES.has(eventName)) continue;
      const value = line.slice(line.indexOf(":") + 1).trim();
      const record = events[events.length - 1];
      if (eventName === "RRULE") {
        if (record.rrule === null) record.rrule = value;
      } else if (eventName === "EXDATE") {
        record.exdates.push(
          value.split(",").map((token) => token.trim()).filter((token) => token !== ""),
        );
      } else {
        record.rdates.push(
          value.split(",").map((token) => token.trim()).filter((token) => token !== ""),
        );
      }
    }
  }
  if (stack.length !== 0 || roots !== 1) throw new ICSFormatError();
  return events;
}

/**
 * Parse an iCalendar file into stored-shape rows. Throws `ICSFormatError`
 * when the text is not one well-formed VCALENDAR; rows that cannot be
 * placed on the timeline — or whose recurrence data cannot be represented —
 * are counted in `skipped`, never silently stored or emptied. Recurrence is
 * preserved verbatim — expansion happens later in the read pipeline.
 *
 * The feed's own VTIMEZONE definitions are registered into ical.js for the
 * duration of THIS parse only and removed afterwards, so one feed's zone
 * data can never change how a later feed resolves its instants.
 */
export function parseICS(text: string): ICSFeed {
  const wireEvents = scanStructure(text);
  let jcal: unknown;
  try {
    jcal = ICAL.parse(text);
  } catch {
    throw new ICSFormatError();
  }
  const root = new ICAL.Component(jcal as never);
  if (root.name !== "vcalendar") throw new ICSFormatError();

  const registered: string[] = [];
  try {
    for (const zone of root.getAllSubcomponents("vtimezone")) {
      const tzid = zone.getFirstPropertyValue("tzid");
      if (typeof tzid !== "string" || !tzid.trim()) continue;
      if (ICAL.TimezoneService.has(tzid)) continue;
      try {
        ICAL.TimezoneService.register(new ICAL.Timezone({ component: zone, tzid }));
        registered.push(tzid);
      } catch {
        // A broken VTIMEZONE must not sink the import; its rows then fall
        // through the IANA/fixed-offset ladder (or are skipped).
      }
    }

    const events: ParsedICSEvent[] = [];
    let skipped = 0;
    const vevents = root.getAllSubcomponents("vevent");
    // The wire capture maps to parsed events by document order; the strict
    // scanner guarantees the counts agree, and a disagreement is a refusal,
    // never a mis-mapped recurrence value.
    if (vevents.length !== wireEvents.length) throw new ICSFormatError();
    for (let index = 0; index < vevents.length; index += 1) {
      const row = rowFrom(vevents[index], wireEvents[index]);
      if (row === null) skipped += 1;
      else events.push(row);
    }
    return { events, skipped };
  } finally {
    // Undo exactly the registrations this parse made: import order must
    // never change how a later feed resolves the same TZID.
    for (const tzid of registered) {
      try {
        ICAL.TimezoneService.remove(tzid);
      } catch {
        // The zone is already gone; nothing to restore.
      }
    }
  }
}

/**
 * Whether one RESOLVED address (A or AAAA answer, IPv4 or IPv6 literal) is
 * in a forbidden range — loopback, private, carrier-grade NAT, link-local,
 * unique-local, this-network, discard-only, unspecified, or an IPv4-mapped
 * IPv6 form embedding a forbidden IPv4. Unparseable input fails closed.
 * The server's DNS guard runs this over every resolved address before the
 * connector may bind to it.
 */
export function isForbiddenAddress(address: string): boolean {
  const host = address.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  const ipv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.exec(host);
  if (ipv4) {
    const parts = host.split(".").map(Number);
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    return refusedIPv4(parts);
  }
  if (host.includes(":")) {
    const mapped = /^::ffff:(.+)$/.exec(host);
    if (mapped) {
      if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(mapped[1])) {
        const parts = mapped[1].split(".").map(Number);
        if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
        return refusedIPv4(parts);
      }
      return refusedIPv6(mapped[1]);
    }
    return refusedIPv6(host);
  }
  return true; // not a parseable literal: fail closed
}

/**
 * URLs the importer will fetch: absolute http(s) only, never loopback,
 * private, link-local or otherwise non-public targets (brief Task 6). The
 * shared guard runs for the server fetch and for the demo double alike.
 */
export function assertFetchableUrl(raw: string | URL): URL {
  let url: URL;
  try {
    url = raw instanceof URL ? raw : new URL(raw.trim());
  } catch {
    throw new ICSUrlError("The feed link must be an absolute URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new ICSUrlError("Only http and https calendar feeds can be imported");
  // Trailing dots are DNS root no-ops ("localhost." resolves to loopback
  // just like "localhost"), so the literal checks see the stripped name.
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!host) throw new ICSUrlError("The feed link must name a host");
  if (host === "localhost" || host.endsWith(".localhost"))
    throw new ICSUrlError("Calendar feeds must point at a public host, not localhost");
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa"))
    throw new ICSUrlError("Calendar feeds must point at a public host");
  const ipv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.exec(host);
  if (ipv4) {
    if (refusedIPv4(host.split(".").map(Number)))
      throw new ICSUrlError("Calendar feeds must point at a public host, not a private address");
    return url;
  }
  const v6 = host.includes(":");
  if (v6) {
    const mapped = /^::ffff:(.+)$/.exec(host);
    if (mapped && /^(?:\d{1,3}\.){3}\d{1,3}$/.test(mapped[1])) {
      if (refusedIPv4(mapped[1].split(".").map(Number)))
        throw new ICSUrlError("Calendar feeds must point at a public host, not a private address");
      return url;
    }
    if (refusedIPv6(host))
      throw new ICSUrlError("Calendar feeds must point at a public host, not a private address");
  }
  return url;
}

function refusedIPv4(parts: number[]): boolean {
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255))
    throw new ICSUrlError("The feed link host is not a valid address");
  const [a, b] = parts;
  return (
    a === 0 || // this network / "any"
    a === 10 || // private
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) // private
  );
}

function refusedIPv6(host: string): boolean {
  const groups = ipv6Groups(host);
  if (groups === null) return false;
  const allZero = groups.every((g) => g === 0);
  if (allZero) return true; // unspecified ::
  if (
    groups.slice(0, 7).every((g) => g === 0) &&
    groups[7] === 1
  )
    return true; // loopback ::1
  if ((groups[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((groups[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if (groups[0] === 0x100) return true; // discard-only 100::/64
  // IPv4-mapped ::ffff:a.b.c.d — the embedded address gets IPv4 rules.
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff)
    return refusedIPv4([
      groups[6] >> 8,
      groups[6] & 255,
      groups[7] >> 8,
      groups[7] & 255,
    ]);
  return false;
}

/** The eight hextets of an (already bracket-stripped) IPv6 literal. */
function ipv6Groups(host: string): number[] | null {
  const halves = host.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] === "" ? [] : halves[0].split(":");
  const right =
    halves.length === 2 && halves[1] !== "" ? halves[1].split(":") : [];
  const groups = halves.length === 2
    ? [
        ...left,
        ...Array<string>(8 - left.length - right.length).fill("0"),
        ...right,
      ]
    : [...left, ...right];
  if (groups.length !== 8) return null;
  const numbers = groups.map((group) => parseInt(group, 16));
  if (numbers.some((n) => !Number.isFinite(n))) return null;
  return numbers;
}

/**
 * The feed address for storage, notices and logs: credentials and query
 * strings never leave the fetch, so a private feed's secret in the URL is
 * not echoed into state or error messages.
 */
export function redactUrl(url: URL): string {
  return `${url.protocol}//${url.host}${url.pathname}`;
}

/**
 * The normalized-row gates both importers run before a create or a refresh
 * (review fix 8): the parser only guarantees shape, so an empty SUMMARY, a
 * reversed range, an unrepresentable time or an unresolvable zone refuses
 * the row through the SAME shared rules the ordinary event paths enforce —
 * server-side through `Events.create`/`update`, demo-side through this
 * guard — keeping the two doubles from drifting.
 */
export function assertImportableRow(
  row: ParsedICSEvent,
  rules: Pick<
    ReturnType<typeof makeCalendarRules>,
    "requiredText" | "eventTime" | "assertEventOrder" | "timeZoneOf"
  >,
): void {
  rules.requiredText(row.title, "title");
  rules.eventTime(row.starts_at, "starts_at", row.all_day);
  rules.eventTime(row.ends_at, "ends_at", row.all_day);
  rules.assertEventOrder(row.starts_at, row.ends_at);
  rules.timeZoneOf(row.timezone);
}
