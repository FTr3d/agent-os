import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useEffect, useState } from "react";
import type { Calendar, Event, EventType } from "../../../shared/types";
import { isCalendarDate } from "../../../shared/calendar/due-date";
import { validateRRule } from "../../../shared/calendar/recurrence";
import {
  DEFAULT_EDITOR_TYPE,
  EVENT_TEMPLATES,
  typeDuration,
  type EventTemplate,
} from "./templates";

/**
 * The event editor (calendar plan Task 5, extended in Task 8): the
 * type/template section over the minimal fields a create/edit needs.
 * Templates apply to NEW events only — they fill title, type, notes and
 * duration in one tap; the applied duration (the template's, or the selected
 * type row's — whatever produced the end last) then follows the start while
 * the end is still untouched, so "duration from type/template" is the
 * default, never an override of an explicit end. Existing events keep their
 * row values verbatim: their end belongs to the stored row, and a type
 * switch never rewrites it.
 *
 * Recurrence (Task 8): NEW events pick a pattern from the visual builder
 * (daily/weekly/monthly/yearly, interval, weekdays for weekly, day-of-month
 * or the Nth weekday for monthly, COUNT or UNTIL) or switch to the Advanced
 * raw RRULE field and write the rule by hand. The built rule is validated
 * locally through the shared engine — a failing check names the token and
 * the save is refused before a roundtrip — and the server re-validates every
 * save, so the inline token error is also what a refused write surfaces.
 *
 * Series edits (Task 8): a recurring master row (or an expanded occurrence of
 * one) opens the series editor instead of the ordinary save — scope this
 * event (one exception), this and future (a split with the new tail), or all
 * occurrences (the master, including its rule). "All" never moves times from
 * an occurrence projection: the projection's times belong to the occurrence,
 * and the per-occurrence shape belongs to "this event". An untouched
 * "all" save sends no rule at all, so the server keeps the stored rule
 * byte-for-byte (review round 2); while the owning surface is still
 * fetching the series master the recurrence edit is blocked with an
 * honest loading note, and a failed fetch degrades the rule area to the
 * raw-original rule — an anchor derived from a projection can never
 * rewrite the schedule. Rows already carrying a RECURRENCE-ID but no rule
 * of their own (existing exceptions) are ordinary
 * editable rows. The component only DISPATCHES: `onSeriesSave` receives the
 * scope, the occurrence token and the normalized fields, and the owning
 * surface maps it onto the api. When the owner has not wired `onSeriesSave`,
 * the editor renders the seam notice and stays read-only.
 *
 * Rows of an imported (or otherwise read-only) calendar open READ-ONLY too
 * (calendar plan Task 6): the feed owns their fields, the API refuses the
 * write with 409, and the editor refuses it before one is attempted.
 *
 * Input validation runs before serialization: an empty, unparseable or
 * reversed date range disables save and shows an inline error, so a cleared
 * date can never reach `new Date("").toISOString()` out of a click handler.
 *
 * All state is controlled-owned by whoever renders this (the surface that
 * fetched the events) — the component holds no api calls; `onSave` receives
 * the normalized shape and reports failures back through `error`, and
 * `onEdit` fires on any field change so an owner can treat the draft as
 * unsaved work before replacing it.
 */

export type EventEditorRequest =
  { mode: "new"; startsAt: string } | { mode: "edit"; event: Event };

/** Normalized create/edit payload; the caller maps it onto the api calls. */
export type EventEditorSave = {
  calendar_id: string;
  title: string;
  type: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  description: string;
  location: string;
  /** The built (or raw) recurrence rule; null when the event does not repeat. */
  rrule?: string | null;
  timezone?: string;
};

export type SeriesScope = "this" | "future" | "all";

/**
 * The resolved-state of the series master fetch behind an occurrence
 * projection (review round 2): "loading" while `GET /events/:id` is in
 * flight, "ready" once the fetched master is in hand, "failed" after a
 * rejection, and "none" when no fetch is applicable (a plain/master row,
 * or a new event).
 */
export type SeriesMasterLoad = "none" | "loading" | "ready" | "failed";

/** The scoped series-edit payload; the caller maps it onto the api calls. */
export type SeriesEditorSave = {
  scope: SeriesScope;
  /** The occurrence token naming "this" (and the split point for "future"). */
  occurrence: string;
  title: string;
  type: string;
  description: string;
  location: string;
  /** Times ride "this"/"future" only — "all" from a projection never moves them. */
  starts_at?: string;
  ends_at?: string;
  all_day?: boolean;
  /**
   * The edited rule (scope "all"), omitted entirely when the recurrence
   * controls were never touched — the server then keeps the stored rule
   * verbatim — and null de-recurring the series (a touched edit).
   */
  rrule?: string | null;
  /**
   * Scheduled additions (`RDATE`). Sent only as an explicit empty list when
   * "Does not repeat" clears a series: the server keeps omitted rdates, and
   * a row carrying rdates still expands without a rule.
   */
  rdates?: string[];
};

const two = (value: number): string => String(value).padStart(2, "0");

/** Local wall-clock rendering of an instant, `T HH:mm` when `time`. */
const toLocalInput = (instant: string | Date, time: boolean): string => {
  const date = typeof instant === "string" ? new Date(instant) : instant;
  const ymd = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return time
    ? `${ymd}T${two(date.getHours())}:${two(date.getMinutes())}`
    : ymd;
};

/** A timed local input value shifted by whole minutes (local clock). */
const addMinutes = (local: string, minutes: number): string => {
  const date = new Date(local);
  date.setMinutes(date.getMinutes() + minutes);
  return toLocalInput(date, true);
};

const parseOk = (value: string, allDay: boolean): boolean =>
  allDay ? isCalendarDate(value) : !Number.isNaN(new Date(value).getTime());

/* ------------------------------------------------------------------ *
 * Recurrence builder (Task 8). The visual controls assemble a rule;
 * the shared engine (`validateRRule`) is the only authority on whether
 * the assembled — or raw — rule is actually usable, so nothing here
 * re-implements validation.
 * ------------------------------------------------------------------ */

const REC_FREQS = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;
type RecFreq = (typeof REC_FREQS)[number];
/** RFC weekday tokens in `BYDAY` order (Monday first). */
const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
const WEEKDAY_LABELS: Record<string, string> = {
  MO: "Mon",
  TU: "Tue",
  WE: "Wed",
  TH: "Thu",
  FR: "Fri",
  SA: "Sat",
  SU: "Sun",
};
const MONTH_NTHS = [1, 2, 3, 4, -1] as const;

type RecurrenceDraft = {
  mode: "none" | "simple" | "advanced";
  freq: RecFreq;
  interval: number;
  /** Selected `BYDAY` names for the simple weekly pattern. */
  weekdays: string[];
  /** Simple monthly: fixed day-of-month or the Nth weekday. */
  monthlyBy: "day" | "nth";
  monthlyNth: number;
  end: { kind: "never" | "count" | "until"; count: number; until: string };
  /** The Advanced raw field's text (a `RRULE:` prefix is accepted). */
  raw: string;
};

const initialDraft = (): RecurrenceDraft => ({
  mode: "none",
  freq: "WEEKLY",
  interval: 1,
  weekdays: [],
  monthlyBy: "day",
  monthlyNth: 1,
  end: { kind: "never", count: 1, until: "" },
  raw: "",
});

/** Naive tokenization of a stored rule (case-insensitive, `;`-separated). */
function ruleParts(rule: string): Map<string, string> | null {
  const body = rule.trim().replace(/^RRULE:/i, "");
  if (!body) return null;
  const tokens = new Map<string, string>();
  for (const part of body.split(";")) {
    if (!part.trim()) continue;
    const eq = part.indexOf("=");
    if (eq < 0) return null;
    tokens.set(
      part.slice(0, eq).trim().toUpperCase(),
      part
        .slice(eq + 1)
        .trim()
        .toUpperCase(),
    );
  }
  return tokens;
}

/** The builder expresses only these selection parts. */
const BY_PART_KEYS = new Set([
  "BYDAY",
  "BYMONTH",
  "BYMONTHDAY",
  "BYYEARDAY",
  "BYWEEKNO",
  "BYSETPOS",
]);

/**
 * Whether rebuilding on the builder's controls keeps the rule's occurrence
 * set: same tokens and values (BYDAY order-insensitive), plus the one
 * sanctioned addition — a stored rule with NO BY* parts at all iterates its
 * anchor's phase (the engine derives exactly the parts the builder writes
 * for that case), so the explicit anchor-derived selection is equivalent.
 * Anything else (dropped, changed or foreign parts) is not a round-trip and
 * the draft must fall back to the raw field.
 */
function sameRuleSemantics(
  before: Map<string, string> | null,
  after: Map<string, string> | null,
): boolean {
  if (!before || !after || before === after) return before === after;
  const normalize = (key: string, value: string): string =>
    key === "BYDAY"
      ? value.split(",").sort().join(",")
      : value.trim().toUpperCase();
  const beforeKeys = [...before.keys()];
  const afterKeys = [...after.keys()];
  const added = afterKeys.filter((key) => !before.has(key));
  if (beforeKeys.some((key) => !after.has(key))) return false;
  if (added.length > 0) {
    if (added.some((key) => !BY_PART_KEYS.has(key))) return false;
    if (beforeKeys.some((key) => BY_PART_KEYS.has(key))) return false;
  }
  for (const key of afterKeys) {
    if (!before.has(key)) continue;
    if (
      normalize(key, after.get(key) as string) !==
      normalize(key, before.get(key) as string)
    )
      return false;
  }
  return true;
}

/**
 * Wall fields of the rule's anchor: the instant's or date's fields in the
 * event zone (UTC for new events, which store a default-UTC row). These are
 * the fields the `BY*` parts must be written against — the rule iterates the
 * stored wall clock, never the browser's.
 */
function anchorFields(
  startsAt: string,
  allDay: boolean,
  zone: string,
): {
  weekdayIndex: number;
  monthday: number;
  month: number;
  year: number;
  wall: [number, number, number];
} | null {
  if (allDay) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(startsAt)) return null;
    const [y, m, d] = [
      Number(startsAt.slice(0, 4)),
      Number(startsAt.slice(5, 7)),
      Number(startsAt.slice(8, 10)),
    ];
    return {
      weekdayIndex: (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7,
      monthday: d,
      month: m,
      year: y,
      wall: [y, m, d],
    };
  }
  const at = Date.parse(startsAt);
  if (Number.isNaN(at)) return null;
  const readable =
    zone === "UTC"
      ? new Date(at)
      : new Intl.DateTimeFormat("en-US", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hourCycle: "h23",
        }).formatToParts(new Date(at));
  const part = (type: string): number => {
    if (readable instanceof Date) {
      // UTC fast path: the getters read the zone's own wall clock.
      const map: Record<string, () => number> = {
        year: () => readable.getUTCFullYear(),
        month: () => readable.getUTCMonth() + 1,
        day: () => readable.getUTCDate(),
        hour: () => readable.getUTCHours(),
        minute: () => readable.getUTCMinutes(),
        second: () => readable.getUTCSeconds(),
      };
      return map[type]?.() ?? 0;
    }
    return Number(readable.find((entry) => entry.type === type)?.value ?? "0");
  };
  const [y, m, d] = [part("year"), part("month"), part("day")];
  const weekdayIndex = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return { weekdayIndex, monthday: d, month: m, year: y, wall: [y, m, d] };
}

/** The Nth position of the anchor's weekday inside its month (`-back` for last). */
function monthlyOrdinal(year: number, month: number, day: number): number {
  const first = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const pos = Math.floor((day - 1) / 7) + 1;
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const back = Math.floor((length - day) / 7) + 1;
  return back < pos ? -back : pos;
}

/** Wall time in `zone` → absolute epoch ms (two-pass offset resolution). */
function wallToInstant(
  zone: string,
  y: number,
  m: number,
  d: number,
  h: number,
  mi: number,
  s: number,
): number {
  const naive = Date.UTC(y, m - 1, d, h, mi, s);
  if (zone === "UTC") return naive;
  let instant = naive;
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  for (let pass = 0; pass < 2; pass += 1) {
    const parts = format.formatToParts(new Date(instant));
    const value = (type: string): number =>
      Number(parts.find((p) => p.type === type)?.value ?? "0");
    // Some ICU builds render midnight as "24:00" — hour mod 24 keeps it h00.
    const wallUtc = Date.UTC(
      value("year"),
      value("month") - 1,
      value("day"),
      value("hour") % 24,
      value("minute"),
      value("second"),
    );
    instant += naive - wallUtc;
  }
  return instant;
}

/** `UNTIL` in the standards-compatible stored form: UTC datetime, or date. */
export function buildUntilToken(
  until: string,
  allDay: boolean,
  timezone: string,
): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(until.trim());
  if (!match) return null;
  if (allDay) return `${match[1]}${match[2]}${match[3]}`;
  const instant = wallToInstant(
    timezone,
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    23,
    59,
    59,
  );
  return Number.isNaN(instant)
    ? null
    : new Date(instant)
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(".000Z", "Z");
}

/** The visual controls' rule string (no `RRULE:` prefix). A selected
 * constraint with an unusable value blocks serialization (null) rather than
 * being silently dropped — an omitted COUNT/UNTIL would build an unlimited
 * series from a draft the user capped. */
export function ruleFromDraft(
  draft: RecurrenceDraft,
  startsAt: string,
  allDay: boolean,
  timezone: string,
): string | null {
  if (draft.mode === "advanced") return draft.raw.trim() || null;
  if (draft.mode === "none") return null;
  if (
    !Number.isSafeInteger(draft.interval) ||
    draft.interval < 1 ||
    draft.interval > 999
  )
    return null;
  if (
    draft.end.kind === "count" &&
    (!Number.isSafeInteger(draft.end.count) ||
      draft.end.count < 1 ||
      draft.end.count > 1_000_000)
  )
    return null;
  if (
    draft.end.kind === "until" &&
    buildUntilToken(draft.end.until, allDay, timezone) === null
  )
    return null;
  const fields = anchorFields(startsAt, allDay, timezone);
  const parts: string[] = [`FREQ=${draft.freq}`];
  if (draft.interval > 1)
    parts.push(`INTERVAL=${String(Math.floor(draft.interval))}`);
  if (draft.freq === "WEEKLY" && draft.weekdays.length > 0)
    parts.push(
      `BYDAY=${WEEKDAYS.filter((d) => draft.weekdays.includes(d)).join(",")}`,
    );
  if (draft.freq === "MONTHLY" && fields) {
    if (draft.monthlyBy === "day")
      parts.push(`BYMONTHDAY=${String(fields.monthday)}`);
    else
      parts.push(
        `BYDAY=${String(draft.monthlyNth)}${WEEKDAYS[fields.weekdayIndex]}`,
      );
  }
  if (draft.freq === "YEARLY" && fields)
    parts.push(
      `BYMONTH=${String(fields.month)}`,
      `BYMONTHDAY=${String(fields.monthday)}`,
    );
  if (draft.end.kind === "count")
    parts.push(`COUNT=${String(Math.floor(draft.end.count))}`);
  if (draft.end.kind === "until")
    parts.push(`UNTIL=${buildUntilToken(draft.end.until, allDay, timezone)}`);
  return parts.join(";");
}

/**
 * Seed the visual controls from a stored rule — but only when the rule is
 * losslessly expressible: the seeded draft is rebuilt in the rule's own
 * anchor context and compared semantically against the original, and any
 * rule the controls cannot reproduce (dropped or changed parts, a cutoff
 * the builder's end-of-day/date `UNTIL` cannot express) falls back to the
 * Advanced raw field holding the rule verbatim. COUNT/UNTIL map onto the
 * end options; the anchor's fields drive the weekday/day defaults.
 */
export function draftFromRule(
  rule: string | null | undefined,
  startsAt: string,
  allDay: boolean,
  timezone: string,
): RecurrenceDraft {
  const fallback = (): RecurrenceDraft => ({
    ...initialDraft(),
    mode: "advanced",
    raw: rule ?? "",
  });
  if (typeof rule !== "string" || !rule.trim()) return initialDraft();
  const tokens = ruleParts(rule);
  if (!tokens) return fallback();
  const freq = tokens.get("FREQ");
  if (!freq || !(REC_FREQS as readonly string[]).includes(freq))
    return fallback();
  if (
    tokens.has("WKST") ||
    tokens.has("BYWEEKNO") ||
    tokens.has("BYYEARDAY") ||
    tokens.has("BYSETPOS") ||
    tokens.has("BYHOUR") ||
    tokens.has("BYMINUTE") ||
    tokens.has("BYSECOND")
  )
    return fallback();
  const intervalRaw = tokens.get("INTERVAL");
  const interval = intervalRaw === undefined ? 1 : Number(intervalRaw);
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > 999)
    return fallback();
  const countRaw = tokens.get("COUNT");
  const untilRaw = tokens.get("UNTIL");
  if (countRaw !== undefined && untilRaw !== undefined) return fallback();
  let end: RecurrenceDraft["end"] = { kind: "never", count: 1, until: "" };
  if (countRaw !== undefined) {
    const count = Number(countRaw);
    if (!Number.isSafeInteger(count) || count < 1) return fallback();
    end = { kind: "count", count, until: "" };
  } else if (untilRaw !== undefined) {
    const digits = /^(\d{4})(\d{2})(\d{2})/.exec(untilRaw.replace(/[-:]/g, ""));
    if (!digits) return fallback();
    end = {
      kind: "until",
      count: 1,
      until: `${digits[1]}-${digits[2]}-${digits[3]}`,
    };
  }
  const fields = anchorFields(startsAt, allDay, timezone);
  const byday = tokens.get("BYDAY");
  const bymonthday = tokens.get("BYMONTHDAY");
  const bymonth = tokens.get("BYMONTH");
  const seed = (over: Partial<RecurrenceDraft>): RecurrenceDraft => ({
    ...initialDraft(),
    mode: "simple",
    freq: freq as RecFreq,
    interval,
    end,
    ...over,
  });
  let candidate: RecurrenceDraft;
  if (freq === "DAILY") {
    if (byday || bymonthday || bymonth) return fallback();
    candidate = seed({});
  } else if (freq === "WEEKLY") {
    if (!byday)
      candidate = seed({
        weekdays: fields ? [WEEKDAYS[fields.weekdayIndex]] : [],
      });
    else {
      const names = byday.split(",");
      if (
        names.length === 0 ||
        !names.every((name) => (WEEKDAYS as readonly string[]).includes(name))
      )
        return fallback();
      candidate = seed({ weekdays: names });
    }
  } else if (freq === "MONTHLY") {
    if (byday && !bymonthday && !bymonth) {
      const match = /^([+-]?\d{1,2})([A-Z]{2})$/.exec(byday);
      if (!match || !WEEKDAYS.includes(match[2] as (typeof WEEKDAYS)[number]))
        return fallback();
      const nth = Number(match[1]);
      if (!MONTH_NTHS.includes(nth as (typeof MONTH_NTHS)[number]))
        return fallback();
      candidate = seed({ monthlyBy: "nth", monthlyNth: nth });
    } else if (!byday && !bymonth && bymonthday !== undefined) {
      const day = Number(bymonthday);
      // The builder writes the anchor's own day: a rule pointing elsewhere
      // (the master's anchor moved after the rule was written) is Advanced.
      if (
        !Number.isSafeInteger(day) ||
        day <= 0 ||
        (fields && day !== fields.monthday)
      )
        return fallback();
      candidate = seed({ monthlyBy: "day" });
    } else {
      return fallback();
    }
  } else {
    // YEARLY: the builder's form is "annually on the anchor date"; an
    // explicit BYMONTH/BYMONTHDAY pair must match the anchor and carry no
    // BYDAY on top.
    if (byday || !fields) return fallback();
    candidate = seed({});
  }
  // Round-trip proof: rebuild and compare semantics; a rule the two-step
  // cannot reproduce verbatim-in-semantics keeps the raw field.
  const rebuilt = ruleFromDraft(candidate, startsAt, allDay, timezone);
  if (!rebuilt || !sameRuleSemantics(tokens, ruleParts(rebuilt)))
    return fallback();
  return candidate;
}

/** Form state as the inputs hold it (local strings, mode-dependent shape). */
type EditorState = {
  calendarId: string;
  title: string;
  type: string;
  /** `YYYY-MM-DD` when all-day, otherwise a `datetime-local` value. */
  starts: string;
  ends: string;
  allDay: boolean;
  description: string;
  location: string;
  /**
   * The duration currently derived into the form: the applied template's
   * minutes or the selected type row's — whatever produced the end last.
   * Moving the start keeps this interval; only a type switch or a fresh
   * template application replaces it.
   */
  duration: number;
  /**
   * True while the end time is still a derived default (fresh event or a
   * just-applied template/type) — the only window in which a start move or
   * type switch re-derives the end. An edit lands here false.
   */
  durationDefaulted: boolean;
};

/**
 * A recurring-series member (a master with a rule or scheduled additions)
 * opens the series editor; rows already carrying a RECURRENCE-ID without a
 * rule of their own are the stored exceptions and edit like plain rows.
 */
const seriesMember = (request: EventEditorRequest): boolean =>
  request.mode === "edit" &&
  (request.event.rrule !== null ||
    (Array.isArray(request.event.rdates) && request.event.rdates.length > 0));

/**
 * An imported (or otherwise read-only) calendar's row is feed-owned: the
 * editor opens it read-only with its own explanation (Task 6). Rows whose
 * flags are absent (a bare id/name pair) never lock.
 */
const readOnlyLocked = (
  request: EventEditorRequest,
  calendars: (Pick<Calendar, "id"> &
    Partial<Pick<Calendar, "kind" | "read_only">>)[],
): boolean =>
  request.mode === "edit" &&
  calendars.some(
    (calendar) =>
      calendar.id === request.event.calendar_id &&
      (calendar.kind === "imported" || calendar.read_only === true),
  );

const editorFromEvent = (
  event: Event,
  eventTypes: EventType[],
): EditorState => ({
  calendarId: event.calendar_id,
  title: event.title,
  type: event.type,
  starts: event.all_day
    ? event.starts_at.slice(0, 10)
    : toLocalInput(event.starts_at, true),
  ends: event.all_day
    ? event.ends_at.slice(0, 10)
    : toLocalInput(event.ends_at, true),
  allDay: event.all_day,
  description: event.description,
  location: event.location,
  duration: typeDuration(eventTypes, event.type),
  durationDefaulted: false,
});

export function EventEditor({
  request,
  calendars,
  eventTypes,
  busy,
  error,
  onCancel,
  onSave,
  onSeriesSave,
  seriesMaster,
  seriesMasterLoad,
  onEdit,
}: {
  request: EventEditorRequest;
  /**
   * Calendar rows backing the selector and the read-only gate: a NEW event
   * lands in one of them, an edit keeps its row's calendar and locks when
   * that calendar is imported or read-only (Task 6). The kind/read-only
   * flags are optional so a bare id/name list still renders — it just never
   * locks.
   */
  calendars: (Pick<Calendar, "id" | "name"> &
    Partial<Pick<Calendar, "kind" | "read_only">>)[];
  /** The seeded + custom rows backing the type selector and durations. */
  eventTypes: EventType[];
  busy?: boolean;
  error?: string;
  onCancel: () => void;
  onSave: (value: EventEditorSave) => void | Promise<void>;
  /**
   * The scoped series-edit seam (Task 8). When the owner wires it, series
   * members open the scope dialog; otherwise they stay read-only with the
   * standing seam notice.
   */
  onSeriesSave?: (value: SeriesEditorSave) => void | Promise<void>;
  /**
   * The stored MASTER row for a series edit (Task 8): an expanded
   * occurrence projection shares the master's rule and static fields but
   * carries one occurrence's times, and the recurrence builder anchors on
   * the master's own DTSTART/zone/kind. The owning surface fetches it and
   * re-seeds the untouched builder when it arrives (Task 8, review round
   * 2): while the fetch is in flight recurrence editing is BLOCKED, and
   * after a failure it degrades to the raw-original rule — an anchor
   * derived from an occurrence projection can never rewrite the schedule.
   */
  seriesMaster?: Event | null;
  /**
   * The master fetch's lifecycle behind `seriesMaster` (review round 2).
   * While "loading" the recurrence edit is blocked with an honest note —
   * the projection's date must never seed an anchor-derived rule rewrite.
   * On "failed" the rule area degrades to the raw-original rule (no visual
   * reconstruction, grammar-only validation). "none" is the default when
   * no fetch is applicable; an occurrence projection rendered without the
   * lifecycle is treated as degraded rather than trusted.
   */
  seriesMasterLoad?: SeriesMasterLoad;
  /** Any field changed — lets the owner treat the draft as unsaved work. */
  onEdit?: () => void;
}) {
  const seriesMode = seriesMember(request);
  const wired = seriesMode && typeof onSeriesSave === "function";
  const feedLocked = readOnlyLocked(request, calendars);
  /**
   * New events land only in WRITABLE local calendars (review fix 10): an
   * imported (or otherwise read-only) calendar never appears as a
   * destination or default, so a create can never start as a guaranteed
   * 409. The full list still backs the edit-mode read-only lock.
   */
  const writableCalendars = calendars.filter(
    (calendar) =>
      calendar.read_only !== true &&
      calendar.kind !== "imported" &&
      calendar.kind !== "deadline",
  );
  const initial: EditorState =
    request.mode === "edit"
      ? editorFromEvent(request.event, eventTypes)
      : {
          calendarId: writableCalendars[0]?.id ?? "",
          title: "",
          type: DEFAULT_EDITOR_TYPE,
          starts: toLocalInput(request.startsAt, true),
          ends: addMinutes(
            toLocalInput(request.startsAt, true),
            typeDuration(eventTypes, DEFAULT_EDITOR_TYPE),
          ),
          allDay: false,
          description: "",
          location: "",
          duration: typeDuration(eventTypes, DEFAULT_EDITOR_TYPE),
          durationDefaulted: true,
        };

  const [state, setState] = useState<EditorState>(initial);
  // The recurrence builder needs the stored rule and the row's anchor. A
  // series edit anchors on the FETCHED MASTER (the projection's fields are
  // one occurrence's shape — review round 1): the master arrives through
  // the owning surface, and the builder re-seeds on it until the user has
  // touched the recurrence controls. A NEW event anchors on its form.
  const seriesEvent = request.mode === "edit" ? request.event : null;
  /**
   * The master fetch lifecycle (review round 2): the owning surface passes
   * it; without one, a projection whose master did not arrive degrades
   * rather than trusting its own date as the rule anchor (a matched
   * `seriesMaster` prop reads as resolved). A plain or master row, and
   * every new event, need no fetch.
   */
  const masterLoad: SeriesMasterLoad =
    seriesMasterLoad ??
    (seriesEvent && seriesEvent.recurrence_id !== null
      ? seriesMaster && seriesMaster.id === seriesEvent.id
        ? "ready"
        : "failed"
      : "none");
  const seriesContext =
    seriesMaster && seriesEvent && seriesMaster.id === seriesEvent.id
      ? seriesMaster
      : seriesEvent;
  // The rule area's two degraded modes: blocked while the master is in
  // flight, raw-original-only when the fetch failed (review round 2).
  const recLoading = seriesMode && masterLoad === "loading";
  const recDegraded = seriesMode && masterLoad === "failed";
  /**
   * Seed the builder from the anchor context. With an unreachable master
   * (failed fetch) the projection's date must not seed an anchor-derived
   * reconstruction — the raw field holds the ORIGINAL rule verbatim.
   */
  const seedDraft = (context: Event | null): RecurrenceDraft => {
    if (!context) return initialDraft();
    if (recDegraded && context.recurrence_id !== null)
      return {
        ...initialDraft(),
        mode: "advanced",
        raw: context.rrule ?? "",
      };
    return draftFromRule(
      context.rrule,
      context.starts_at,
      context.all_day,
      context.timezone,
    );
  };
  const [draft, setDraft] = useState<RecurrenceDraft>(() =>
    seedDraft(seriesContext),
  );
  // Only RECURRENCE-control edits re-seed-block: a title or time edit must
  // not freeze the builder before its real anchor (the fetched master)
  // lands.
  const [builderTouched, setBuilderTouched] = useState(false);
  const seriesAnchorKey = seriesContext
    ? `${masterLoad}|${seriesContext.rrule ?? ""}|${seriesContext.starts_at}|${seriesContext.all_day}|${seriesContext.timezone}|${seriesContext.id}`
    : masterLoad;
  useEffect(() => {
    if (!seriesContext || builderTouched) return;
    setDraft(seedDraft(seriesContext));
    // The dependency list is deliberate: re-seed only when the anchor
    // context (the fetched master), its load lifecycle or the untouched
    // state changes.
  }, [seriesAnchorKey, seriesContext, builderTouched]);
  const [scope, setScope] = useState<SeriesScope>(() => {
    if (!seriesEvent) return "this";
    return seriesEvent.recurrence_id !== null ? "this" : "all";
  });
  const patch = (changes: Partial<EditorState>): void => {
    setState((previous) => ({ ...previous, ...changes }));
    onEdit?.();
  };
  const patchDraft = (changes: Partial<RecurrenceDraft>): void => {
    setBuilderTouched(true);
    setDraft((previous) => ({ ...previous, ...changes }));
    onEdit?.();
  };

  /**
   * A new type re-derives the end from its own duration — and adopts that
   * duration as the form's derived interval — only while the end is still
   * an untouched default.
   */
  const changeType = (id: string): void => {
    const nextDuration = typeDuration(eventTypes, id);
    patch({
      type: id,
      duration: nextDuration,
      ...(state.allDay || !state.durationDefaulted
        ? {}
        : { ends: addMinutes(state.starts, nextDuration) }),
    });
  };

  /** Templates fill title, type, notes and duration (new events only). */
  const applyTemplate = (template: EventTemplate): void => {
    patch({
      title: template.title,
      type: template.type,
      description: template.notes,
      duration: template.duration,
      ...(state.allDay
        ? {}
        : {
            ends: addMinutes(state.starts, template.duration),
            durationDefaulted: true,
          }),
    });
  };

  const toggleAllDay = (next: boolean): void => {
    if (next === state.allDay) return;
    if (next) {
      // Timed → all-day keeps the local dates; a trailing end clamps up.
      const startDay = state.starts.slice(0, 10);
      const endDay =
        state.ends.slice(0, 10) < startDay ? startDay : state.ends.slice(0, 10);
      patch({ allDay: true, starts: startDay, ends: endDay });
      return;
    }
    // All-day → timed re-derives the shape from the applied duration.
    const startLocal = `${state.starts.slice(0, 10)}T09:00`;
    patch({
      allDay: false,
      starts: startLocal,
      ends: parseOk(startLocal, false)
        ? addMinutes(startLocal, state.duration)
        : state.ends,
      durationDefaulted: true,
    });
  };

  // datetime-local drops seconds and cannot distinguish repeated DST minutes.
  // Resolve each endpoint separately, including for single-occurrence edits.
  const serializeTime = (input: string, field: "starts_at" | "ends_at") => {
    if (state.allDay) return input.slice(0, 10);
    if (request.mode === "edit" && !request.event.all_day) {
      const original = request.event[field];
      if (input === toLocalInput(original, true)) return original;
    }
    return parseOk(input, false) ? new Date(input).toISOString() : "";
  };
  const startsAt = serializeTime(state.starts, "starts_at");
  const endsAt = serializeTime(state.ends, "ends_at");

  /** Presence, parseability and ordering — checked BEFORE serialization so
   * a cleared or reversed range can never throw inside the save handler. */
  const draftError = ((): string | null => {
    if (state.starts.trim() === "") return "The start time is required.";
    if (state.ends.trim() === "") return "The end time is required.";
    if (!parseOk(state.starts, state.allDay))
      return "The start time is not a valid date.";
    if (!parseOk(state.ends, state.allDay))
      return "The end time is not a valid date.";
    if (Date.parse(endsAt) < Date.parse(startsAt))
      return "The end time must not be before the start time.";
    return null;
  })();

  // The builder anchor: a NEW event repeats in the browser zone with the
  // form's serialized start; a series edit anchors on the FETCHED MASTER's
  // stored values — the projection's own times belong to the occurrence,
  // not the rule (review round 1). Serialization is guarded: a half-typed
  // draft must render (the draft error below blocks the save), never throw
  // from .toISOString().
  const anchorStartsOk = parseOk(state.starts, state.allDay);
  const anchorEndsOk = parseOk(state.ends, state.allDay);
  const anchor = {
    startsAt:
      request.mode === "new"
        ? state.allDay
          ? anchorStartsOk
            ? `${state.starts.slice(0, 10)}T00:00:00Z`
            : ""
          : anchorStartsOk
            ? new Date(state.starts).toISOString()
            : ""
        : (seriesContext?.starts_at ?? ""),
    allDay:
      request.mode === "new" ? state.allDay : (seriesContext?.all_day ?? false),
    timezone:
      request.mode === "new"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
        : (seriesContext?.timezone ?? "UTC"),
    endsAt:
      request.mode === "new"
        ? state.allDay
          ? anchorEndsOk
            ? `${state.ends.slice(0, 10)}T00:00:00Z`
            : ""
          : anchorEndsOk
            ? new Date(state.ends).toISOString()
            : ""
        : (seriesContext?.ends_at ?? ""),
  };
  const frequency =
    draft.mode === "none"
      ? "none"
      : draft.mode === "advanced"
        ? "custom"
        : draft.freq;
  const recurrenceVisible =
    request.mode === "new" || (seriesMode && wired && scope === "all");
  const ruleDraft =
    recurrenceVisible && draft.mode !== "none"
      ? ruleFromDraft(draft, anchor.startsAt, anchor.allDay, anchor.timezone)
      : null;
  /**
   * Whether the anchor fields are the REAL stored context: the form (new
   * events), a plain row, a row that IS its series master, or the fetched
   * master. A projection awaiting (or missing) its master validates
   * anchor-free: grammar and RFC checks still run, but anchor
   * satisfiability defers to the stored row rather than blessing or
   * condemning a rule against one occurrence's day (review round 2).
   */
  const anchorIsReal =
    request.mode === "new" ||
    !seriesEvent ||
    seriesEvent.recurrence_id === null ||
    (seriesMaster !== undefined &&
      seriesMaster !== null &&
      seriesContext === seriesMaster);
  const ruleError = ((): string | null => {
    if (!recurrenceVisible || draft.mode === "none" || recLoading) return null;
    // Selected constraints whose values are unusable BLOCK the save with
    // their own message — they are never silently dropped from the rule.
    if (draft.mode === "simple") {
      if (
        !Number.isSafeInteger(draft.interval) ||
        draft.interval < 1 ||
        draft.interval > 999
      )
        return "The repeat interval must be a whole number of 1 or more (up to 999).";
      if (
        draft.end.kind === "count" &&
        (!Number.isSafeInteger(draft.end.count) ||
          draft.end.count < 1 ||
          draft.end.count > 1_000_000)
      )
        return "Occurrences must be a whole number of 1 or more (up to 1,000,000).";
      if (draft.end.kind === "until") {
        if (!draft.end.until.trim())
          return "Choose the date the series repeats until.";
        if (
          buildUntilToken(draft.end.until, anchor.allDay, anchor.timezone) ===
          null
        )
          return "The repeat-until date is not a valid calendar date.";
      }
    }
    if (!ruleDraft) return "The recurrence rule is not complete.";
    // With an unresolved or degraded anchor only grammar/RFC checks run —
    // the stored row answers for satisfiability.
    const verdict = anchorIsReal
      ? validateRRule(ruleDraft, {
          starts_at: anchor.startsAt,
          ends_at: anchor.endsAt,
          all_day: anchor.allDay,
          timezone: anchor.timezone,
        })
      : validateRRule(ruleDraft);
    return verdict.ok
      ? null
      : (verdict.error ?? "The recurrence rule is not valid.");
  })();

  const canSave =
    !busy &&
    !seriesMode &&
    !feedLocked &&
    draftError === null &&
    ruleError === null &&
    state.title.trim().length > 0 &&
    (request.mode === "edit" || state.calendarId !== "");

  const save = (): void => {
    if (!canSave || draftError !== null || ruleError !== null) return;
    const value: EventEditorSave = {
      calendar_id:
        request.mode === "edit" ? request.event.calendar_id : state.calendarId,
      title: state.title.trim(),
      type: state.type,
      starts_at: startsAt,
      ends_at: endsAt,
      all_day: state.allDay,
      description: state.description,
      location: state.location,
      // A repeated NEW event carries its built rule; "does not repeat"
      // saves nothing (a create with no rule is the same stored shape), so
      // the plain payload stays key-for-key the Task 5 shape.
      ...(request.mode === "new" && draft.mode !== "none" && ruleDraft
        ? { rrule: ruleDraft, timezone: anchor.timezone }
        : {}),
    };
    void onSave(value);
  };

  /**
   * "All" keeps each occurrence's shape unless the row IS the master's own
   * stored row (no projected occurrence): then its times ride the save. On
   * an occurrence projection the times AND the day-kind belong to "this
   * event" — the kind toggle locks with the same reason (review round 1).
   */
  const seriesTimesRide = (candidate: SeriesScope): boolean =>
    candidate !== "all" || seriesEvent?.recurrence_id === null;
  const timesLocked = seriesMode && wired && !seriesTimesRide(scope);
  const timesTitle = timesLocked
    ? "Times stay with each occurrence — save 'this event' to move one."
    : undefined;
  const seriesOccurrence = seriesEvent
    ? (seriesEvent.recurrence_id ?? seriesEvent.starts_at)
    : "";
  const canScope = (
    candidate: SeriesScope,
  ): { ok: boolean; reason?: string } => {
    if (feedLocked)
      return {
        ok: false,
        reason: "This event belongs to an imported (read-only) calendar.",
      };
    if (busy) return { ok: false, reason: "Saving…" };
    if (draftError !== null) return { ok: false, reason: draftError };
    if (state.title.trim().length === 0)
      return { ok: false, reason: "Give the event a title first." };
    if (candidate === "this" && seriesEvent?.recurrence_id === null)
      return {
        ok: false,
        reason:
          "Open an occurrence of the series to edit just one — or save all occurrences.",
      };
    if (candidate === "future" && seriesEvent?.rrule === null)
      return {
        ok: false,
        reason:
          "This series has no recurrence rule to split (scheduled additions cannot split).",
      };
    if (candidate === "all" && masterLoad === "loading")
      return {
        ok: false,
        reason: "Loading the series before editing its recurrence…",
      };
    if (candidate === "all" && ruleError !== null)
      return { ok: false, reason: ruleError };
    return { ok: true };
  };
  const canSeriesSave = seriesEvent !== null && canScope(scope).ok;
  const saveSeries = (): void => {
    if (!seriesEvent || !onSeriesSave || !canScope(scope).ok) return;
    const riding = seriesTimesRide(scope);
    const shape = riding
      ? {
          all_day: state.allDay,
          starts_at: startsAt,
          ends_at: endsAt,
        }
      : {}; // a locked projection sends neither times nor its day kind.
    void onSeriesSave({
      scope,
      occurrence: seriesOccurrence,
      title: state.title.trim(),
      type: state.type,
      description: state.description,
      location: state.location,
      ...shape,
      ...(scope === "all" && builderTouched
        ? // An untouched recurrence (review round 2) sends NO rule at all —
          // the server keeps the stored rule byte-for-byte — so an implicit
          // or otherwise anchor-derived reconstruction can never rewrite
          // the schedule from an occurrence projection. A DE-RECURRING
          // series (mode "none") is a touched, deliberate edit.
          {
            rrule: draft.mode === "none" ? null : ruleDraft,
            // De-recurring must also clear scheduled additions: the server
            // preserves omitted rdates, and a row with rdates expands on.
            ...(draft.mode === "none" ? { rdates: [] } : {}),
          }
        : {}),
    });
  };

  const disableInput = busy || feedLocked || (seriesMode && !wired);

  return (
    <section
      className="calendar-viewpanel event-editor"
      data-testid="event-editor"
      aria-label={request.mode === "edit" ? "Edit event" : "New event"}
    >
      <h3>{request.mode === "edit" ? "Edit event" : "New event"}</h3>
      {seriesMode && !wired ? (
        <p
          className="notice muted"
          role="status"
          data-testid="event-editor-series-lock"
        >
          This event is part of a recurring series. Series edits — this event,
          this and future, or all — arrive with the recurrence editor in a later
          step; saving a single occurrence here would rewrite the master.
        </p>
      ) : null}
      {seriesMode && wired && seriesEvent ? (
        <section
          data-testid="event-editor-series"
          aria-label="Series edits"
          className="view-builder-field"
        >
          <span>Edit all occurrences or just this one</span>
          <div
            className="view-builder-seg"
            role="group"
            aria-label="Series edit scope"
            data-testid="event-editor-series-scope"
          >
            <button
              type="button"
              data-testid="series-scope-this"
              aria-pressed={scope === "this"}
              disabled={disableInput}
              title={canScope("this").reason}
              onClick={() => setScope("this")}
            >
              This event
            </button>
            <button
              type="button"
              data-testid="series-scope-future"
              aria-pressed={scope === "future"}
              disabled={disableInput}
              title={canScope("future").reason}
              onClick={() => setScope("future")}
            >
              This and future
            </button>
            <button
              type="button"
              data-testid="series-scope-all"
              aria-pressed={scope === "all"}
              disabled={disableInput}
              onClick={() => setScope("all")}
            >
              All occurrences
            </button>
          </div>
          <p
            className="muted view-builder-hint"
            data-testid="event-editor-series-hint"
          >
            {scope === "this"
              ? "Saving replaces just this occurrence; the series keeps its shape."
              : scope === "future"
                ? "Saving splits the series here: occurrences up to this one keep the series, a new series continues from this one onward."
                : "Saving updates the whole series, including its recurrence rule."}
          </p>
          <button
            type="button"
            data-testid="event-editor-series-save"
            disabled={busy || !canSeriesSave}
            title={canScope(scope).reason}
            onClick={saveSeries}
          >
            {scope === "this"
              ? "Save this event"
              : scope === "future"
                ? "Save this and future"
                : "Save all occurrences"}
          </button>
        </section>
      ) : null}
      {feedLocked ? (
        <p
          className="notice muted"
          role="status"
          data-testid="event-editor-readonly-lock"
        >
          This event belongs to an imported (read-only) calendar. It follows its
          feed, so it cannot be edited or deleted here.
        </p>
      ) : null}
      {request.mode === "new" && (
        <div
          className="view-builder-field"
          role="group"
          aria-label="Event templates"
          data-testid="event-templates"
        >
          <span>Templates</span>
          <div className="view-builder-seg">
            {EVENT_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                data-testid={`event-template-${template.id}`}
                disabled={disableInput}
                title={`Prefills title, ${template.type}, notes and ${template.duration} minutes`}
                onClick={() => applyTemplate(template)}
              >
                {template.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {error ? (
        <p
          className="notice error"
          role="alert"
          data-testid="event-editor-error"
        >
          {error}
        </p>
      ) : null}
      {draftError ? (
        <p
          className="notice error"
          role="alert"
          data-testid="event-editor-invalid"
        >
          {draftError}
        </p>
      ) : null}
      {!recLoading && ruleError ? (
        <p
          className="notice error"
          role="alert"
          data-testid="event-editor-rrule-error"
        >
          {ruleError}
        </p>
      ) : null}
      <div className="view-builder-grid">
        <label className="view-builder-field">
          <span>Title</span>
          <input
            type="text"
            data-testid="event-editor-title"
            aria-label="Event title"
            value={state.title}
            disabled={disableInput}
            onChange={(e) => patch({ title: e.target.value })}
          />
        </label>

        {request.mode === "new" && (
          <label className="view-builder-field">
            <span>Calendar</span>
            {calendars.length === 0 ? (
              <p className="muted">Create a calendar first.</p>
            ) : writableCalendars.length === 0 ? (
              <p
                className="muted"
                data-testid="event-editor-no-writable-calendar"
              >
                Every calendar here is read-only (imported feeds). Create a
                local calendar to hold new events.
              </p>
            ) : (
              <Select
                value={state.calendarId}
                disabled={disableInput}
                onValueChange={(next) => patch({ calendarId: next })}
              >
                <SelectTrigger
                  data-testid="event-editor-calendar"
                  aria-label="Event calendar"
                  value={state.calendarId}
                  className="w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {writableCalendars.map((calendar) => (
                    <SelectItem key={calendar.id} value={calendar.id}>
                      {calendar.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </label>
        )}

        <label className="view-builder-field">
          <span>Type</span>
          <Select
            value={state.type}
            disabled={disableInput}
            onValueChange={(next) => changeType(next)}
          >
            <SelectTrigger
              data-testid="event-editor-type"
              aria-label="Event type"
              value={state.type}
              className="w-full min-w-0"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {/* An opaque id the vocabulary never learned (a legacy or
                  imported row) stays selectable as itself. */}
              {eventTypes.some((row) => row.id === state.type) ? null : (
                <SelectItem value={state.type}>{state.type}</SelectItem>
              )}
              {eventTypes.map((row) => (
                <SelectItem key={row.id} value={row.id}>
                  {row.glyph} {row.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <label className="view-builder-field view-builder-check">
          <Checkbox
            data-testid="event-editor-all-day"
            aria-label="All day"
            checked={state.allDay}
            disabled={disableInput || timesLocked}
            title={timesTitle}
            onCheckedChange={(checked) => toggleAllDay(checked === true)}
          />
          <span>All day</span>
        </label>

        <label className="view-builder-field">
          <span>Start</span>
          <input
            type={state.allDay ? "date" : "datetime-local"}
            data-testid="event-editor-start"
            aria-label="Event start"
            value={state.starts}
            disabled={disableInput || timesLocked}
            title={timesTitle}
            onChange={(e) => {
              const next = e.target.value;
              patch({
                starts: next,
                ...(state.allDay ||
                !state.durationDefaulted ||
                !parseOk(next, state.allDay)
                  ? {}
                  : { ends: addMinutes(next, state.duration) }),
              });
            }}
          />
        </label>

        <label className="view-builder-field">
          <span>End</span>
          <input
            type={state.allDay ? "date" : "datetime-local"}
            data-testid="event-editor-end"
            aria-label="Event end"
            value={state.ends}
            disabled={disableInput || timesLocked}
            title={timesTitle}
            onChange={(e) =>
              patch({ ends: e.target.value, durationDefaulted: false })
            }
          />
        </label>

        {recurrenceVisible ? (
          <div
            className="view-builder-field"
            role="group"
            aria-label="Recurrence"
            data-testid="event-editor-recurrence"
          >
            <span>Repeats</span>
            {recLoading ? (
              <p
                className="muted view-builder-hint"
                role="status"
                data-testid="event-editor-rec-loading"
              >
                Loading the series before editing its recurrence…
              </p>
            ) : (
              <>
                {recDegraded ? (
                  <p
                    className="notice muted"
                    role="status"
                    data-testid="event-editor-rec-unresolved"
                  >
                    The series details could not be loaded. Recurrence edits
                    stay raw: the stored rule is preserved unless you change it
                    here.
                  </p>
                ) : (
                  <Select
                    value={frequency}
                    disabled={disableInput}
                    onValueChange={(next) => {
                      if (next === "none") return patchDraft({ mode: "none" });
                      if (next === "custom")
                        return patchDraft({
                          mode: "advanced",
                          raw: ruleDraft ?? draft.raw,
                        });
                      const freq = next as RecFreq;
                      const fields = anchorFields(
                        anchor.startsAt,
                        anchor.allDay,
                        anchor.timezone,
                      );
                      patchDraft({
                        mode: "simple",
                        freq,
                        ...(freq === "WEEKLY" &&
                        draft.weekdays.length === 0 &&
                        fields
                          ? { weekdays: [WEEKDAYS[fields.weekdayIndex]] }
                          : {}),
                      });
                    }}
                  >
                    <SelectTrigger
                      data-testid="event-editor-rec-freq"
                      aria-label="Repeat pattern"
                      value={frequency}
                      className="w-full min-w-0"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Does not repeat</SelectItem>
                      <SelectItem value="DAILY">Daily</SelectItem>
                      <SelectItem value="WEEKLY">Weekly</SelectItem>
                      <SelectItem value="MONTHLY">Monthly</SelectItem>
                      <SelectItem value="YEARLY">Yearly</SelectItem>
                      <SelectItem value="custom">
                        Advanced (raw RRULE)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                )}
                {draft.mode === "simple" ? (
                  <>
                    <label className="view-builder-field">
                      <span>Every</span>
                      <input
                        type="number"
                        min={1}
                        max={999}
                        data-testid="event-editor-rec-interval"
                        aria-label="Repeat interval"
                        value={draft.interval}
                        disabled={disableInput}
                        onChange={(e) =>
                          patchDraft({
                            interval: Number.isFinite(Number(e.target.value))
                              ? Number(e.target.value)
                              : draft.interval,
                          })
                        }
                      />
                      <span>
                        {draft.freq === "DAILY"
                          ? "day(s)"
                          : draft.freq === "WEEKLY"
                            ? "week(s)"
                            : draft.freq === "MONTHLY"
                              ? "month(s)"
                              : "year(s)"}
                      </span>
                    </label>
                    {draft.freq === "WEEKLY" ? (
                      <div
                        className="view-builder-seg"
                        role="group"
                        aria-label="Weekdays"
                      >
                        {WEEKDAYS.map((day) => (
                          <button
                            key={day}
                            type="button"
                            data-testid={`event-editor-rec-wd-${day}`}
                            aria-pressed={draft.weekdays.includes(day)}
                            disabled={disableInput}
                            onClick={() =>
                              patchDraft({
                                weekdays: draft.weekdays.includes(day)
                                  ? draft.weekdays.filter(
                                      (entry) => entry !== day,
                                    )
                                  : [...draft.weekdays, day],
                              })
                            }
                          >
                            {WEEKDAY_LABELS[day]}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {draft.freq === "MONTHLY" ? (
                      <div
                        className="view-builder-seg"
                        role="group"
                        aria-label="Monthly pattern"
                      >
                        <button
                          type="button"
                          data-testid="event-editor-rec-monthly-day"
                          aria-pressed={draft.monthlyBy === "day"}
                          disabled={disableInput}
                          onClick={() => patchDraft({ monthlyBy: "day" })}
                        >
                          {anchor
                            ? `On day ${anchorFields(anchor.startsAt, anchor.allDay, anchor.timezone)?.monthday ?? ""}`
                            : "Day of month"}
                        </button>
                        <button
                          type="button"
                          data-testid="event-editor-rec-monthly-weekday"
                          aria-pressed={draft.monthlyBy === "nth"}
                          disabled={disableInput}
                          onClick={() => patchDraft({ monthlyBy: "nth" })}
                        >
                          The Nth weekday
                        </button>
                      </div>
                    ) : null}
                    {draft.freq === "MONTHLY" && draft.monthlyBy === "nth" ? (
                      <label className="view-builder-field">
                        <span>Which</span>
                        <Select
                          value={String(draft.monthlyNth)}
                          disabled={disableInput}
                          onValueChange={(next) =>
                            patchDraft({ monthlyNth: Number(next) })
                          }
                        >
                          <SelectTrigger
                            data-testid="event-editor-rec-monthly-nth"
                            aria-label="Weekday position"
                            value={String(draft.monthlyNth)}
                            className="w-full min-w-0"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {MONTH_NTHS.map((nth) => (
                              <SelectItem key={nth} value={String(nth)}>
                                {nth === -1
                                  ? "Last"
                                  : `${nth}${nth === 1 ? "st" : "th"}`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </label>
                    ) : null}
                    {draft.freq === "YEARLY" ? (
                      <p className="muted view-builder-hint">
                        Repeats on the event's own date each year.
                      </p>
                    ) : null}
                  </>
                ) : null}
                {!recDegraded ? (
                  <>
                    <div
                      className="view-builder-seg"
                      role="group"
                      aria-label="Ends"
                    >
                      <button
                        type="button"
                        data-testid="event-editor-rec-end-never"
                        aria-pressed={draft.end.kind === "never"}
                        disabled={disableInput}
                        onClick={() =>
                          patchDraft({ end: { ...draft.end, kind: "never" } })
                        }
                      >
                        Never ends
                      </button>
                      <button
                        type="button"
                        data-testid="event-editor-rec-end-count"
                        aria-pressed={draft.end.kind === "count"}
                        disabled={disableInput}
                        onClick={() =>
                          patchDraft({ end: { ...draft.end, kind: "count" } })
                        }
                      >
                        After
                      </button>
                      <button
                        type="button"
                        data-testid="event-editor-rec-end-until"
                        aria-pressed={draft.end.kind === "until"}
                        disabled={disableInput}
                        onClick={() =>
                          patchDraft({ end: { ...draft.end, kind: "until" } })
                        }
                      >
                        On date
                      </button>
                    </div>
                    {draft.end.kind === "count" ? (
                      <label className="view-builder-field">
                        <span>Occurrences</span>
                        <input
                          type="number"
                          min={1}
                          data-testid="event-editor-rec-count"
                          aria-label="Number of occurrences"
                          value={draft.end.count}
                          disabled={disableInput}
                          onChange={(e) =>
                            patchDraft({
                              end: {
                                ...draft.end,
                                count: Number(e.target.value),
                              },
                            })
                          }
                        />
                      </label>
                    ) : null}
                    {draft.end.kind === "until" ? (
                      <label className="view-builder-field">
                        <span>Until</span>
                        <input
                          type="date"
                          data-testid="event-editor-rec-until"
                          aria-label="Repeats until"
                          value={draft.end.until}
                          disabled={disableInput}
                          onChange={(e) =>
                            patchDraft({
                              end: { ...draft.end, until: e.target.value },
                            })
                          }
                        />
                      </label>
                    ) : null}
                  </>
                ) : null}
                {draft.mode === "advanced" ? (
                  <label className="view-builder-field">
                    <span>Advanced: raw RRULE</span>
                    <input
                      type="text"
                      data-testid="event-editor-rec-raw"
                      aria-label="Raw recurrence rule"
                      placeholder="FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE"
                      value={draft.raw}
                      disabled={disableInput}
                      onChange={(e) => patchDraft({ raw: e.target.value })}
                    />
                    <span className="muted">
                      Rule parts: FREQ, INTERVAL, COUNT/UNTIL, BYDAY, BYMONTH,
                      BYMONTHDAY…
                    </span>
                  </label>
                ) : null}
                <code
                  className="muted view-builder-hint"
                  data-testid="event-editor-rec-rule"
                >
                  {ruleDraft ?? "—"}
                </code>
              </>
            )}
          </div>
        ) : null}

        <label className="view-builder-field">
          <span>Location</span>
          <input
            type="text"
            data-testid="event-editor-location"
            aria-label="Event location"
            value={state.location}
            disabled={disableInput}
            onChange={(e) => patch({ location: e.target.value })}
          />
        </label>

        <label className="view-builder-field">
          <span>Notes</span>
          <textarea
            data-testid="event-editor-notes"
            aria-label="Event notes"
            rows={4}
            value={state.description}
            disabled={disableInput}
            onChange={(e) => patch({ description: e.target.value })}
          />
        </label>
      </div>
      {!seriesMode && (
        <p className="muted view-builder-hint">
          The end follows the applied template or type duration until you edit
          it directly.
        </p>
      )}
      {eventTypes.length === 0 && (
        <p className="muted view-builder-hint">
          The event-type list could not be loaded; this event saves with its raw
          type id and 60 default minutes until the list recovers.
        </p>
      )}
      <div className="view-builder-actions">
        <button
          type="button"
          data-testid="event-editor-cancel"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
        {!seriesMode && !feedLocked && (
          <button
            type="button"
            data-testid="event-editor-save"
            disabled={!canSave}
            title={
              state.title.trim() === ""
                ? "Give the event a title first"
                : undefined
            }
            onClick={save}
          >
            {request.mode === "edit" ? "Save changes" : "Create event"}
          </button>
        )}
      </div>
    </section>
  );
}
