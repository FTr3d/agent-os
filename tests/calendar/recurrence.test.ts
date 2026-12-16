/**
 * RRULE engine fixtures (calendar plan Task 7, fix round 1): frequencies and
 * rule parts, transition hours (ambiguous/gap/fold-spanning duration),
 * absolute UNTIL across folds, folded-hour exception identity, leap days,
 * the per-query budget, cross-part validation, split set-equality invariants
 * (COUNT, EXDATE, RDATE, off-pattern additions, exhausted rules, western
 * all-day dates), sibling RECURRENCE-ID suppression in ranged listings, and
 * demo/server parity through the shared pipeline.
 *
 * Expected values are hand-computed calendar facts (Jan 1 2026 is a Thursday;
 * Amsterdam shifts Mar 29 2026 CET→CEST and Oct 25 CEST→CET; the US shifts
 * Mar 8 and Nov 1 2026), verified against the library's documented behavior —
 * never against the engine under test.
 */
import { expect, test } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import {
  MAX_OCCURRENCES_PER_QUERY,
  expandEvent,
  expandEventRange,
  splitSeries,
  validateRRule,
} from "../../shared/calendar/recurrence";
import type { Event } from "../../shared/types";
import { createApp } from "../../domain/app.js";
import {
  createDemoCalendarSurface,
  type DemoCalendarState,
} from "../../src/client/demo-calendar";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";

/** A window covering the Amsterdam 2026 fixtures below. */
const FROM = "2026-01-01T00:00:00Z";
const TO = "2026-06-30T00:00:00Z";

const base = {
  id: "event-1",
  calendar_id: "cal-1",
  uid: "uid-1",
  title: "Series",
  description: "",
  location: "",
  starts_at: "2026-03-09T09:00:00+01:00",
  ends_at: "2026-03-09T10:00:00+01:00",
  all_day: false,
  timezone: "Europe/Amsterdam",
  rrule: null as string | null,
  exdates: [] as string[],
  rdates: [] as string[],
  recurrence_id: null as string | null,
  status: "confirmed" as const,
  type: "meeting",
  source: "local",
  etag: null as string | null,
  revision: 1,
  task_id: null as string | null,
  note_path: null as string | null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const event = (over: Partial<typeof base>): Event =>
  ({ ...base, ...over }) as Event;

const spans = (occurrences: ReturnType<typeof expandEvent>): string[] =>
  occurrences.map((o) => `${o.starts_at} → ${o.ends_at}`);

test("the four basic frequencies expand to their expected date spans", () => {
  expect(
    spans(expandEvent(event({ rrule: "FREQ=DAILY;COUNT=3" }), FROM, TO)),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-03-10T09:00:00+01:00 → 2026-03-10T10:00:00+01:00",
    "2026-03-11T09:00:00+01:00 → 2026-03-11T10:00:00+01:00",
  ]);
  // Every other Monday from the anchor; CEST (+02:00) begins on Mar 29.
  expect(
    spans(
      expandEvent(
        event({ rrule: "FREQ=WEEKLY;INTERVAL=2;COUNT=3;BYDAY=MO" }),
        FROM,
        TO,
      ),
    ),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
    "2026-04-06T09:00:00+02:00 → 2026-04-06T10:00:00+02:00",
  ]);
  // Day 31 skips short months entirely (never clamped into them).
  expect(
    spans(
      expandEvent(
        event({
          starts_at: "2026-01-31T09:00:00+01:00",
          ends_at: "2026-01-31T10:00:00+01:00",
          rrule: "FREQ=MONTHLY;COUNT=3",
        }),
        FROM,
        TO,
      ),
    ),
  ).toEqual([
    "2026-01-31T09:00:00+01:00 → 2026-01-31T10:00:00+01:00",
    "2026-03-31T09:00:00+02:00 → 2026-03-31T10:00:00+02:00",
    "2026-05-31T09:00:00+02:00 → 2026-05-31T10:00:00+02:00",
  ]);
  // Negative BYMONTHDAY is the month's last day: Feb lands on real Feb 28.
  expect(
    spans(
      expandEvent(
        event({
          starts_at: "2026-01-31T09:00:00+01:00",
          ends_at: "2026-01-31T10:00:00+01:00",
          rrule: "FREQ=MONTHLY;COUNT=3;BYMONTHDAY=-1",
        }),
        FROM,
        TO,
      ),
    ),
  ).toEqual([
    "2026-01-31T09:00:00+01:00 → 2026-01-31T10:00:00+01:00",
    "2026-02-28T09:00:00+01:00 → 2026-02-28T10:00:00+01:00",
    "2026-03-31T09:00:00+02:00 → 2026-03-31T10:00:00+02:00",
  ]);
  // An implicit YEARLY series is anchored on its DTSTART month/day, so a
  // leap-day anchor skips non-leap years instead of rolling into March, and
  // matches the explicit BYMONTH/BYMONTHDAY form exactly.
  const leap = {
    all_day: true,
    starts_at: "2024-02-29",
    ends_at: "2024-02-29",
  } as const;
  for (const rule of [
    "FREQ=YEARLY;COUNT=3",
    "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;COUNT=3",
  ]) {
    expect(
      spans(
        expandEvent(
          event({ ...leap, rrule: rule }),
          "2024-01-01",
          "2033-01-01",
        ),
      ),
    ).toEqual([
      "2024-02-29 → 2024-02-29",
      "2028-02-29 → 2028-02-29",
      "2032-02-29 → 2032-02-29",
    ]);
  }
  // An ordinary implicit YEARLY stays on the anchored date.
  expect(
    spans(
      expandEvent(
        event({
          starts_at: "2026-03-09T09:00:00+01:00",
          ends_at: "2026-03-09T10:00:00+01:00",
          rrule: "FREQ=YEARLY;COUNT=3",
        }),
        "2026-01-01T00:00:00Z",
        "2028-12-31T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2027-03-09T09:00:00+01:00 → 2027-03-09T10:00:00+01:00",
    "2028-03-09T09:00:00+01:00 → 2028-03-09T10:00:00+01:00",
  ]);
});

test("interval, COUNT and UNTIL cap the series exactly", () => {
  expect(
    spans(
      expandEvent(event({ rrule: "FREQ=DAILY;INTERVAL=3;COUNT=3" }), FROM, TO),
    ),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-03-12T09:00:00+01:00 → 2026-03-12T10:00:00+01:00",
    "2026-03-15T09:00:00+01:00 → 2026-03-15T10:00:00+01:00",
  ]);
  // 20260310T230000Z is 2026-03-11T00:00 Amsterdam wall clock; the Mar 11
  // instance (09:00) is past it, Mar 9 and 10 are in.
  expect(
    spans(
      expandEvent(
        event({ rrule: "FREQ=DAILY;UNTIL=20260310T230000Z" }),
        FROM,
        TO,
      ),
    ),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-03-10T09:00:00+01:00 → 2026-03-10T10:00:00+01:00",
  ]);
  // Date-form UNTIL includes the named day (all-day rule).
  expect(
    spans(
      expandEvent(
        event({
          all_day: true,
          starts_at: "2026-02-27",
          ends_at: "2026-02-27",
          rrule: "FREQ=DAILY;UNTIL=20260228",
        }),
        "2026-01-01",
        "2026-06-30",
      ),
    ),
  ).toEqual(["2026-02-27 → 2026-02-27", "2026-02-28 → 2026-02-28"]);
});

test("BYDAY ordinals, BYSETPOS, BYMONTH and WKST select their documented dates", () => {
  // Second Monday: Mar 9, Apr 13, May 11.
  expect(
    spans(
      expandEvent(event({ rrule: "FREQ=MONTHLY;COUNT=3;BYDAY=2MO" }), FROM, TO),
    ),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-04-13T09:00:00+02:00 → 2026-04-13T10:00:00+02:00",
    "2026-05-11T09:00:00+02:00 → 2026-05-11T10:00:00+02:00",
  ]);
  // Last weekday of the month: Mar 31 (Tue), Apr 30 (Thu), May 29 (Fri).
  expect(
    spans(
      expandEvent(
        event({
          rrule: "FREQ=MONTHLY;COUNT=3;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
        }),
        FROM,
        TO,
      ),
    ),
  ).toEqual([
    "2026-03-31T09:00:00+02:00 → 2026-03-31T10:00:00+02:00",
    "2026-04-30T09:00:00+02:00 → 2026-04-30T10:00:00+02:00",
    "2026-05-29T09:00:00+02:00 → 2026-05-29T10:00:00+02:00",
  ]);
  // Second weekday of the month anchored on one: Jan 2 (Fri), Feb 3, Mar 3.
  expect(
    spans(
      expandEvent(
        event({
          starts_at: "2026-01-02T09:00:00+01:00",
          ends_at: "2026-01-02T10:00:00+01:00",
          rrule: "FREQ=MONTHLY;COUNT=3;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=2",
        }),
        FROM,
        TO,
      ),
    ),
  ).toEqual([
    "2026-01-02T09:00:00+01:00 → 2026-01-02T10:00:00+01:00",
    "2026-02-03T09:00:00+01:00 → 2026-02-03T10:00:00+01:00",
    "2026-03-03T09:00:00+01:00 → 2026-03-03T10:00:00+01:00",
  ]);
  // BYMONTH restricts a YEARLY series to March of each year.
  expect(
    spans(
      expandEvent(
        event({ rrule: "FREQ=YEARLY;BYMONTH=3;COUNT=3" }),
        "2026-01-01T00:00:00Z",
        "2028-12-31T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2027-03-09T09:00:00+01:00 → 2027-03-09T10:00:00+01:00",
    "2028-03-09T09:00:00+01:00 → 2028-03-09T10:00:00+01:00",
  ]);
  // WKST changes which Sunday/Monday pairs a two-week grid carries:
  // Jan 4 2026 is a Sunday and Jan 5 the Monday after.
  const wkstCase = (wkst: string): string[] =>
    spans(
      expandEvent(
        event({
          starts_at: "2026-01-04T09:00:00+01:00",
          ends_at: "2026-01-04T10:00:00+01:00",
          rrule: `FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO;WKST=${wkst};COUNT=4`,
        }),
        FROM,
        TO,
      ),
    );
  expect(wkstCase("SU")).toEqual([
    "2026-01-04T09:00:00+01:00 → 2026-01-04T10:00:00+01:00",
    "2026-01-05T09:00:00+01:00 → 2026-01-05T10:00:00+01:00",
    "2026-01-18T09:00:00+01:00 → 2026-01-18T10:00:00+01:00",
    "2026-01-19T09:00:00+01:00 → 2026-01-19T10:00:00+01:00",
  ]);
  expect(wkstCase("MO")).toEqual([
    "2026-01-04T09:00:00+01:00 → 2026-01-04T10:00:00+01:00",
    "2026-01-12T09:00:00+01:00 → 2026-01-12T10:00:00+01:00",
    "2026-01-18T09:00:00+01:00 → 2026-01-18T10:00:00+01:00",
    "2026-01-26T09:00:00+01:00 → 2026-01-26T10:00:00+01:00",
  ]);
});

test("wall-clock time survives both DST transitions at any hour", () => {
  // Europe/Amsterdam springs forward on Sun 2026-03-29 (02:00 → 03:00): a
  // 09:00 series keeps its wall clock and shifts offset.
  expect(
    spans(
      expandEvent(
        event({
          starts_at: "2026-03-27T09:00:00+01:00",
          ends_at: "2026-03-27T10:00:00+01:00",
          rrule: "FREQ=DAILY;COUNT=3",
        }),
        "2026-01-01T00:00:00Z",
        "2026-06-30T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-03-27T09:00:00+01:00 → 2026-03-27T10:00:00+01:00",
    "2026-03-28T09:00:00+01:00 → 2026-03-28T10:00:00+01:00",
    "2026-03-29T09:00:00+02:00 → 2026-03-29T10:00:00+02:00",
  ]);
  // America/New_York falls back on Sun 2026-11-01 (02:00 → 01:00).
  expect(
    spans(
      expandEvent(
        event({
          timezone: "America/New_York",
          starts_at: "2026-10-31T09:00:00-04:00",
          ends_at: "2026-10-31T10:00:00-04:00",
          rrule: "FREQ=DAILY;COUNT=3",
        }),
        "2026-01-01T00:00:00Z",
        "2026-12-31T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-10-31T09:00:00-04:00 → 2026-10-31T10:00:00-04:00",
    "2026-11-01T09:00:00-05:00 → 2026-11-01T10:00:00-05:00",
    "2026-11-02T09:00:00-05:00 → 2026-11-02T10:00:00-05:00",
  ]);
});

test("ambiguous wall clocks resolve to their earliest instant everywhere", () => {
  // 02:30 on Amsterdam's fall-back day occurs twice (00:30Z and 01:30Z);
  // the earliest-occurrence policy picks +02:00 in every zone.
  expect(
    spans(
      expandEvent(
        event({
          timezone: "Europe/Amsterdam",
          starts_at: "2026-10-24T02:30:00+02:00",
          ends_at: "2026-10-24T03:30:00+02:00",
          rrule: "FREQ=DAILY;COUNT=3",
        }),
        "2026-10-01T00:00:00Z",
        "2026-11-05T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-10-24T02:30:00+02:00 → 2026-10-24T03:30:00+02:00",
    "2026-10-25T02:30:00+02:00 → 2026-10-25T02:30:00+01:00",
    "2026-10-26T02:30:00+01:00 → 2026-10-26T03:30:00+01:00",
  ]);
  expect(
    spans(
      expandEvent(
        event({
          timezone: "America/New_York",
          starts_at: "2026-10-31T01:30:00-04:00",
          ends_at: "2026-10-31T02:30:00-04:00",
          rrule: "FREQ=DAILY;COUNT=3",
        }),
        "2026-10-01T00:00:00Z",
        "2026-11-05T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-10-31T01:30:00-04:00 → 2026-10-31T02:30:00-04:00",
    "2026-11-01T01:30:00-04:00 → 2026-11-01T01:30:00-05:00",
    "2026-11-02T01:30:00-05:00 → 2026-11-02T02:30:00-05:00",
  ]);
});

test("spring-forward gaps skip the instance without spending COUNT", () => {
  // 02:30 never occurs on Mar 29 in Amsterdam; the instance is dropped and
  // the third occurrence is Mar 31 — not a shifted or invented time.
  expect(
    spans(
      expandEvent(
        event({
          timezone: "Europe/Amsterdam",
          starts_at: "2026-03-28T02:30:00+01:00",
          ends_at: "2026-03-28T03:30:00+01:00",
          rrule: "FREQ=DAILY;COUNT=3",
        }),
        "2026-01-01T00:00:00Z",
        "2026-06-30T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-03-28T02:30:00+01:00 → 2026-03-28T03:30:00+01:00",
    "2026-03-30T02:30:00+02:00 → 2026-03-30T03:30:00+02:00",
    "2026-03-31T02:30:00+02:00 → 2026-03-31T03:30:00+02:00",
  ]);
});

test("a duration spanning the fall-back transition stays a 30-minute interval", () => {
  // The master interval 00:45Z → 01:15Z is ordered absolutely; the next
  // instance preserves the absolute duration on an unshifted day and never
  // collapses to zero length.
  expect(
    spans(
      expandEvent(
        event({
          starts_at: "2026-10-25T02:45:00+02:00",
          ends_at: "2026-10-25T02:15:00+01:00",
          rrule: "FREQ=DAILY;COUNT=2",
        }),
        "2026-10-01T00:00:00Z",
        "2026-11-05T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-10-25T02:45:00+02:00 → 2026-10-25T02:15:00+01:00",
    "2026-10-26T02:45:00+01:00 → 2026-10-26T03:15:00+01:00",
  ]);
});

test("UNTIL filters on actual instants, inclusively, across folds", () => {
  // 06:15Z sits between the two 01:30s of Nov 1: the first (05:30Z) is in.
  expect(
    spans(
      expandEvent(
        event({
          timezone: "America/New_York",
          starts_at: "2026-10-31T01:30:00-04:00",
          ends_at: "2026-10-31T02:30:00-04:00",
          rrule: "FREQ=DAILY;UNTIL=20261101T061500Z",
        }),
        "2026-10-25T00:00:00Z",
        "2026-11-10T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-10-31T01:30:00-04:00 → 2026-10-31T02:30:00-04:00",
    "2026-11-01T01:30:00-04:00 → 2026-11-01T01:30:00-05:00",
  ]);
  // An UNTIL exactly equal to an instance includes it.
  expect(
    spans(
      expandEvent(
        event({
          timezone: "America/New_York",
          starts_at: "2026-10-31T01:30:00-04:00",
          ends_at: "2026-10-31T02:30:00-04:00",
          rrule: "FREQ=DAILY;UNTIL=20261101T053000Z",
        }),
        "2026-10-25T00:00:00Z",
        "2026-11-10T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-10-31T01:30:00-04:00 → 2026-10-31T02:30:00-04:00",
    "2026-11-01T01:30:00-04:00 → 2026-11-01T01:30:00-05:00",
  ]);
});

test("folded-hour additions keep their own instant identity", () => {
  // The rule's Nov 1 instance is 05:30Z (the earliest 01:30); the EST
  // addition names a different instant and both must appear.
  const folded = {
    timezone: "America/New_York",
    starts_at: "2026-10-31T01:30:00-04:00",
    ends_at: "2026-10-31T02:30:00-04:00",
    rrule: "FREQ=DAILY;COUNT=2",
    rdates: ["2026-11-01T01:30:00-05:00"] as string[],
  } as const;
  expect(
    spans(
      expandEvent(
        event({ ...folded }),
        "2026-10-01T00:00:00Z",
        "2026-11-10T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-10-31T01:30:00-04:00 → 2026-10-31T02:30:00-04:00",
    "2026-11-01T01:30:00-04:00 → 2026-11-01T01:30:00-05:00",
    "2026-11-01T01:30:00-05:00 → 2026-11-01T02:30:00-05:00",
  ]);
  // An offset-bearing EXDATE names one instant, not a wall label: excluding
  // the rule's occurrence leaves the addition untouched.
  expect(
    spans(
      expandEvent(
        event({ ...folded, exdates: ["2026-11-01T01:30:00-04:00"] }),
        "2026-10-01T00:00:00Z",
        "2026-11-10T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-10-31T01:30:00-04:00 → 2026-10-31T02:30:00-04:00",
    "2026-11-01T01:30:00-05:00 → 2026-11-01T02:30:00-05:00",
  ]);
});

test("EXDATE removes instances (and still spends COUNT), in every saved shape", () => {
  const weekly = { rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=4" };
  // ISO with an offset.
  expect(
    spans(
      expandEvent(
        event({ ...weekly, exdates: ["2026-03-16T09:00:00+01:00"] }),
        FROM,
        TO,
      ),
    ),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
    "2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00",
  ]);
  // RFC compact UTC form for the same instant (09:00 CET = 08:00Z).
  expect(
    spans(
      expandEvent(
        event({ ...weekly, exdates: ["20260316T080000Z"] }),
        FROM,
        TO,
      ),
    ),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
    "2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00",
  ]);
  // A plain date on a timed series is the lenient import form: every
  // instance with that wall date is excluded.
  expect(
    spans(expandEvent(event({ ...weekly, exdates: ["2026-03-16"] }), FROM, TO)),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
    "2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00",
  ]);
  // Date token on an all-day series.
  expect(
    spans(
      expandEvent(
        event({
          all_day: true,
          starts_at: "2026-01-31",
          ends_at: "2026-01-31",
          rrule: "FREQ=MONTHLY;COUNT=3",
          exdates: ["2026-03-31"],
        }),
        "2026-01-01",
        "2026-06-30",
      ),
    ),
  ).toEqual(["2026-01-31 → 2026-01-31", "2026-05-31 → 2026-05-31"]);
});

test("RDATE additions merge into the series in order", () => {
  expect(
    spans(
      expandEvent(
        event({
          rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=2",
          rdates: ["2026-03-13T09:00:00+01:00"],
        }),
        FROM,
        TO,
      ),
    ),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-03-13T09:00:00+01:00 → 2026-03-13T10:00:00+01:00",
    "2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00",
  ]);
  expect(
    spans(
      expandEvent(
        event({
          all_day: true,
          starts_at: "2026-01-31",
          ends_at: "2026-01-31",
          rrule: "FREQ=MONTHLY;COUNT=3",
          rdates: ["2026-04-30"],
        }),
        "2026-01-01",
        "2026-06-30",
      ),
    ),
  ).toEqual([
    "2026-01-31 → 2026-01-31",
    "2026-03-31 → 2026-03-31",
    "2026-04-30 → 2026-04-30",
    "2026-05-31 → 2026-05-31",
  ]);
});

test("only occurrences overlapping the query range are returned", () => {
  const weekly = event({ rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=4" });
  expect(
    spans(expandEvent(weekly, "2026-03-18T00:00:00Z", "2026-04-01T00:00:00Z")),
  ).toEqual([
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
    "2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00",
  ]);
  // A range starting mid-meeting still shows the occurrence it slices through.
  expect(
    spans(expandEvent(weekly, "2026-03-23T08:30:00Z", "2026-03-24T00:00:00Z")),
  ).toEqual(["2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00"]);
  // A dated window before the series anchor returns nothing, never a
  // re-anchored restart of the pattern.
  expect(
    expandEvent(
      event({ rrule: "FREQ=DAILY;COUNT=400" }),
      FROM,
      "2026-02-01T00:00:00Z",
    ),
  ).toEqual([]);
});

test(`expansion caps at ${MAX_OCCURRENCES_PER_QUERY} occurrences per series query`, () => {
  expect(MAX_OCCURRENCES_PER_QUERY).toBe(1000);
  const occurrences = expandEvent(
    event({
      timezone: "UTC",
      starts_at: "2020-01-01T00:00:00Z",
      ends_at: "2020-01-01T01:00:00Z",
      rrule: "FREQ=DAILY",
    }),
    "2020-01-01T00:00:00Z",
    "2030-01-01T00:00:00Z",
  );
  expect(occurrences).toHaveLength(1000);
  expect(occurrences[0].starts_at).toBe("2020-01-01T00:00:00Z");
  expect(occurrences[0].ends_at).toBe("2020-01-01T01:00:00Z");
  expect(occurrences[999].starts_at).toBe("2022-09-26T00:00:00Z");
  expect(occurrences[999].ends_at).toBe("2022-09-26T01:00:00Z");
});

test("a MINUTELY series answers a recent window instead of draining history", () => {
  const started = Date.now();
  const occurrences = expandEvent(
    event({
      timezone: "UTC",
      starts_at: "2026-01-01T09:00:00Z",
      ends_at: "2026-01-01T10:00:00Z",
      rrule: "FREQ=MINUTELY",
    }),
    "2026-04-01T00:00:00Z",
    "2026-04-02T00:00:00Z",
  );
  // The first instance that reaches into the window (its end touches Apr 1).
  expect(occurrences[0].starts_at).toBe("2026-03-31T23:00:00Z");
  expect(occurrences[0].ends_at).toBe("2026-04-01T00:00:00Z");
  expect(occurrences).toHaveLength(1000);
  // Well under the suite's budget: the previous guard burned 26 seconds
  // returning zero rows for exactly this query.
  expect(Date.now() - started).toBeLessThan(5000);
});

test("expansion is defensive about unusable rows", () => {
  // Additions-only rows (no rule) expand to their own start instance.
  expect(spans(expandEvent(event({ rrule: null }), FROM, TO))).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
  ]);
  expect(expandEvent(event({ rrule: "FREQ=NOPE" }), FROM, TO)).toEqual([]);
  expect(
    expandEvent(
      event({
        rrule: "FREQ=DAILY;COUNT=3",
        all_day: false,
        starts_at: "not-a-date",
      }),
      FROM,
      TO,
    ),
  ).toEqual([]);
});

test("validateRRule accepts valid rules in any case and prefix", () => {
  for (const rule of [
    "FREQ=DAILY;COUNT=3",
    "RRULE:FREQ=DAILY",
    "freq=weekly;count=2;byday=mo",
    "FREQ=MONTHLY;BYDAY=2MO",
    "FREQ=MONTHLY;BYDAY=-1FR",
    "FREQ=YEARLY;BYMONTH=3;BYDAY=2MO",
    "FREQ=WEEKLY;BYDAY=MO,WE;WKST=MO",
    "FREQ=MONTHLY;BYMONTHDAY=-1;BYSETPOS=-1",
    "FREQ=DAILY;UNTIL=20260310T230000Z",
    // Library-executable legal combinations: plain BYMONTHDAY filters
    // day-scan frequencies, BYYEARDAY is a YEARLY-only filter, and the
    // leap-day intersection stays satisfiable.
    "FREQ=DAILY;BYMONTHDAY=15",
    "FREQ=HOURLY;BYMONTHDAY=15",
    "FREQ=YEARLY;BYYEARDAY=1",
    "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29",
    "FREQ=YEARLY;BYYEARDAY=-1",
    // Context-free validation judges grammar/RFC/satisfiability only — a
    // phase-dependent rule (weekday reachability) is deferred to
    // event-aware validation, where the real DTSTART decides.
    "FREQ=DAILY;INTERVAL=7;BYDAY=MO",
  ])
    expect(validateRRule(rule)).toEqual({ ok: true });
});

test("validateRRule rejects invalid rules naming the failing token", () => {
  const cases: [string, string[]][] = [
    ["FREQ=NOPE", ["FREQ", "NOPE"]],
    ["NOPE=BAR", ["NOPE"]],
    ["BYDAY", ["BYDAY"]],
    ["FREQ=WEEKLY;BYDAY=XY", ["BYDAY", "XY"]],
    ["FREQ=WEEKLY;BYDAY=2MO", ["BYDAY", "2MO"]],
    ["FREQ=WEEKLY;BYDAY=54MO", ["BYDAY", "54MO"]],
    ["FREQ=DAILY;COUNT=0", ["COUNT"]],
    ["FREQ=DAILY;COUNT=abc", ["COUNT"]],
    ["FREQ=DAILY;COUNT=1000001", ["COUNT"]],
    ["FREQ=DAILY;INTERVAL=0", ["INTERVAL"]],
    ["FREQ=DAILY;INTERVAL=1000001", ["INTERVAL"]],
    ["INTERVAL=2", ["FREQ"]],
    ["FREQ=DAILY;UNTIL=20260230", ["UNTIL"]],
    ["FREQ=DAILY;COUNT=3;UNTIL=20260301T090000Z", ["COUNT", "UNTIL"]],
    ["FREQ=DAILY;FREQ=WEEKLY", ["duplicate", "FREQ"]],
    ["FREQ=DAILY;WKST=XX", ["WKST", "XX"]],
    ["FREQ=MONTHLY;BYMONTH=13", ["BYMONTH", "13"]],
    ["FREQ=MONTHLY;BYMONTHDAY=32", ["BYMONTHDAY", "32"]],
    ["", ["rrule"]],
    // RFC 5545 hard cross-part restrictions (restored in fix round 3 — a
    // combination the library happens to execute is still prohibited).
    ["FREQ=YEARLY;BYWEEKNO=1;BYDAY=1MO", ["BYDAY", "1MO", "RFC 5545"]],
    ["FREQ=MONTHLY;BYSETPOS=1", ["BYSETPOS", "RFC 5545"]],
    ["FREQ=DAILY;BYSETPOS=-1", ["BYSETPOS", "RFC 5545"]],
    ["FREQ=WEEKLY;BYMONTHDAY=1", ["BYMONTHDAY", "RFC 5545"]],
    ["FREQ=DAILY;BYYEARDAY=1", ["BYYEARDAY", "RFC 5545"]],
    ["FREQ=WEEKLY;BYYEARDAY=1", ["BYYEARDAY", "RFC 5545"]],
    ["FREQ=MONTHLY;BYYEARDAY=1", ["BYYEARDAY", "RFC 5545"]],
    ["FREQ=MONTHLY;BYMONTHDAY=1;BYWEEKNO=1", ["BYWEEKNO"]],
  ];
  for (const [rule, tokens] of cases) {
    const verdict = validateRRule(rule);
    expect(verdict.ok).toBe(false);
    for (const token of tokens)
      expect(verdict.error?.includes(token)).toBe(true);
  }
});

test("BYWEEKNO is rejected for every non-YEARLY frequency", () => {
  for (const rule of [
    "FREQ=SECONDLY;BYWEEKNO=1",
    "FREQ=MINUTELY;BYWEEKNO=2",
    "FREQ=HOURLY;BYWEEKNO=1",
    "FREQ=DAILY;BYWEEKNO=1",
    "FREQ=WEEKLY;BYWEEKNO=-1",
    "FREQ=WEEKLY;BYWEEKNO=1;BYDAY=MO",
    "FREQ=MONTHLY;BYWEEKNO=1",
    "FREQ=MONTHLY;BYMONTHDAY=1;BYWEEKNO=1",
  ]) {
    const verdict = validateRRule(rule);
    expect(verdict.ok).toBe(false);
    expect(verdict.error?.includes("BYWEEKNO")).toBe(true);
  }
  // The library's non-YEARLY BYWEEKNO paths do not terminate inside a
  // single iterator step (probed WEEKLY/SECONDLY hang forever), which is
  // why the gate runs at token level, before any iterator exists.
  expect(validateRRule("FREQ=DAILY;BYWEEKNO=1").error).toMatch(/FREQ=YEARLY/);
  // A plain weekday name alongside YEARLY BYWEEKNO is legal (RFC forbids
  // only the numeric form).
  expect(validateRRule("FREQ=YEARLY;BYWEEKNO=1;BYDAY=MO")).toEqual({
    ok: true,
  });
  expect(validateRRule("FREQ=YEARLY;BYWEEKNO=-1;BYDAY=MO")).toEqual({
    ok: true,
  });
});

test("negative BYMONTHDAY under day-scan frequencies is rejected before any iterator", () => {
  for (const rule of [
    "FREQ=DAILY;BYMONTHDAY=-1",
    "FREQ=HOURLY;BYMONTHDAY=-1",
    "FREQ=MINUTELY;BYMONTHDAY=-1",
    "FREQ=SECONDLY;BYMONTHDAY=-1",
    "FREQ=DAILY;BYMONTHDAY=5,-1",
  ]) {
    const verdict = validateRRule(rule);
    expect(verdict.ok).toBe(false);
    expect(verdict.error?.includes("BYMONTHDAY")).toBe(true);
  }
  // MONTHLY and YEARLY handle negative month days natively.
  expect(validateRRule("FREQ=MONTHLY;BYMONTHDAY=-1")).toEqual({ ok: true });
});

test("library-unsupported but RFC-legal rules fail with a scoped library error", () => {
  // RFC-legal combinations the installed expansion library cannot execute
  // (probed: each throws from the library itself) are reported as library
  // limitations, never dressed up as RFC prohibitions — and never crash a
  // read later. The RFC-forbidden ones (WEEKLY BYMONTHDAY, DAILY/WEEKLY/
  // MONTHLY BYYEARDAY, ordinal BYDAY with YEARLY+BYWEEKNO, lone BYSETPOS)
  // are hard rejections above. Library support is judged with an event
  // context (the write path always supplies one); context-free validation
  // defers these rules and returns ok.
  const context = {
    starts_at: "2026-03-05T09:00:00+01:00",
    ends_at: "2026-03-05T10:00:00+01:00",
    timezone: "Europe/Amsterdam",
    all_day: false,
  } as const;
  for (const [rule, part] of [
    ["FREQ=SECONDLY;BYYEARDAY=1", "BYYEARDAY"],
    ["FREQ=MINUTELY;BYYEARDAY=1", "BYYEARDAY"],
    ["FREQ=HOURLY;BYYEARDAY=1", "BYYEARDAY"],
    ["FREQ=YEARLY;BYYEARDAY=1;BYMONTH=1", "BYYEARDAY"],
    ["FREQ=YEARLY;BYWEEKNO=1;BYMONTHDAY=1", "BYMONTHDAY"],
    ["FREQ=MONTHLY;BYDAY=6MO", "BYDAY"],
  ] as const) {
    const verdict = validateRRule(rule, context);
    expect(verdict.ok).toBe(false);
    expect(verdict.error?.includes(part)).toBe(true);
    expect(verdict.error).toMatch(/the recurrence library rejected this rule/);
    // The same rule context-free is deferred, not judged.
    expect(validateRRule(rule)).toEqual({ ok: true });
  }
});

test("provably empty date selections reject before any iterator runs", () => {
  // The library's iterator never terminates inside a single `next()` call
  // when the BYMONTH/BYMONTHDAY/BYYEARDAY intersection is empty (probed:
  // DAILY;BYMONTH=2;BYMONTHDAY=30); the satisfiability gate decides it
  // first, generically over real month lengths. Each call is fast by
  // construction — no iterator is ever constructed.
  for (const [rule, part] of [
    ["FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30", "BYMONTHDAY"],
    ["FREQ=MINUTELY;BYMONTH=2;BYMONTHDAY=30", "BYMONTHDAY"],
    ["FREQ=HOURLY;BYMONTH=4;BYMONTHDAY=31", "BYMONTHDAY"],
    ["FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30,31", "BYMONTHDAY"],
    ["FREQ=MONTHLY;BYMONTH=2;BYMONTHDAY=-30", "BYMONTHDAY"],
    ["FREQ=MONTHLY;BYMONTH=4;BYMONTHDAY=-31", "BYMONTHDAY"],
    ["FREQ=YEARLY;BYMONTH=3;BYYEARDAY=1;BYMONTHDAY=1", "BYYEARDAY"],
    ["FREQ=YEARLY;BYMONTH=2;BYYEARDAY=61", "BYYEARDAY"],
  ] as const) {
    const verdict = validateRRule(rule);
    expect(verdict.ok).toBe(false);
    expect(verdict.error?.includes(part)).toBe(true);
    expect(verdict.error).toMatch(/no Gregorian calendar date/);
  }
  // Satisfiable intersections still validate — February's 29th exists in
  // leap years, so a Feb 29 selection is never provably empty.
  expect(validateRRule("FREQ=DAILY;BYMONTH=2;BYMONTHDAY=28,29")).toEqual({
    ok: true,
  });
  expect(validateRRule("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29")).toEqual({
    ok: true,
  });
  expect(validateRRule("FREQ=YEARLY;BYYEARDAY=-1")).toEqual({ ok: true });
  expect(
    validateRRule("FREQ=DAILY;BYMONTHDAY=1;BYMONTH=1,3,5,7,8,10,12"),
  ).toEqual({ ok: true });
});

test("an additions-only row is range-filtered like every other candidate", () => {
  // R1: the base occurrence of a rule-less row (the readable exhausted-rule
  // tail shape) must pass the same overlap gate as rule-generated and
  // addition candidates.
  const additions = event({
    rrule: null,
    timezone: "UTC",
    starts_at: "2026-03-13T09:00:00Z",
    ends_at: "2026-03-13T10:00:00Z",
    rdates: ["2026-03-20T09:00:00Z"],
  });
  // A window excluding the base but including the later addition.
  expect(
    spans(
      expandEvent(additions, "2026-03-19T00:00:00Z", "2026-03-21T23:59:59Z"),
    ),
  ).toEqual(["2026-03-20T09:00:00Z → 2026-03-20T10:00:00Z"]);
  // Before the series: nothing.
  expect(
    expandEvent(additions, "2026-03-01T00:00:00Z", "2026-03-05T23:59:59Z"),
  ).toEqual([]);
  // After the series: nothing.
  expect(
    expandEvent(additions, "2026-03-22T00:00:00Z", "2026-03-31T23:59:59Z"),
  ).toEqual([]);
  // In a window covering both, both appear, in order.
  expect(
    spans(
      expandEvent(additions, "2026-03-13T00:00:00Z", "2026-03-21T23:59:59Z"),
    ),
  ).toEqual([
    "2026-03-13T09:00:00Z → 2026-03-13T10:00:00Z",
    "2026-03-20T09:00:00Z → 2026-03-20T10:00:00Z",
  ]);
  // A single accepted-result slot goes to the in-range addition, never to
  // the out-of-range base.
  expect(
    spans(
      expandEvent(additions, "2026-03-19T00:00:00Z", "2026-03-21T23:59:59Z", 1),
    ),
  ).toEqual(["2026-03-20T09:00:00Z → 2026-03-20T10:00:00Z"]);
  const rows = expandEventRange([additions], {
    from: Date.parse("2026-03-19T00:00:00Z"),
    to: Date.parse("2026-03-21T23:59:59Z"),
    budget: 1,
  });
  expect(rows.map((row) => `${row.starts_at} → ${row.ends_at}`)).toEqual([
    "2026-03-20T09:00:00Z → 2026-03-20T10:00:00Z",
  ]);
});

test("a stored impossible-date row reads as empty while neighbors list", () => {
  // The review's exact hang repro, now gated: the stored row expands to
  // nothing (defensively), the refusal is reported, and a healthy neighbor
  // is untouched — without any hanging call running.
  const bad = event({
    id: "bad",
    timezone: "UTC",
    starts_at: "2026-01-01T09:00:00Z",
    ends_at: "2026-01-01T10:00:00Z",
    rrule: "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30",
  });
  const healthy = event({
    id: "good",
    timezone: "UTC",
    starts_at: "2026-03-04T09:00:00Z",
    ends_at: "2026-03-04T10:00:00Z",
    rrule: "FREQ=DAILY;COUNT=3",
  });
  const skipped: string[] = [];
  const rows = expandEventRange(
    [bad, healthy],
    {
      from: Date.parse("2026-03-01T00:00:00Z"),
      to: Date.parse("2026-04-30T00:00:00Z"),
    },
    undefined,
    (row, message) => skipped.push(`${row.id}: ${message}`),
  );
  expect(
    rows.map((row) => `${row.id} ${row.starts_at} → ${row.ends_at}`),
  ).toEqual([
    "good 2026-03-04T09:00:00Z → 2026-03-04T10:00:00Z",
    "good 2026-03-05T09:00:00Z → 2026-03-05T10:00:00Z",
    "good 2026-03-06T09:00:00Z → 2026-03-06T10:00:00Z",
  ]);
  expect(rows.some((row) => row.id === "bad")).toBe(false);
  expect(skipped).toHaveLength(1);
  expect(skipped[0]).toContain("bad");
  expect(skipped[0]).toContain("BYMONTHDAY");
  expect(skipped[0]).toMatch(/no Gregorian calendar date/);
});

test("validateRRule uses the event shape when one is given", () => {
  const timed = {
    starts_at: "2026-03-05T09:00:00+01:00",
    ends_at: "2026-03-05T10:00:00+01:00",
    timezone: "Europe/Amsterdam",
    all_day: false,
  };
  const allDay = {
    starts_at: "2026-03-09",
    ends_at: "2026-03-09",
    timezone: "Europe/Amsterdam",
    all_day: true,
  };
  // Without a context no iterator is constructed: library support is
  // deferred and the rule stays ok, while the event-aware call judges it.
  expect(validateRRule("FREQ=MINUTELY")).toEqual({ ok: true });
  expect(validateRRule("FREQ=MONTHLY;BYDAY=6MO")).toEqual({ ok: true });
  expect(validateRRule("FREQ=MONTHLY;BYDAY=6MO", timed).ok).toBe(false);
  expect(validateRRule("FREQ=DAILY;COUNT=3", timed)).toEqual({ ok: true });
});

test("the context trial still catches library refusals of every kind", () => {
  const timed = {
    starts_at: "2026-03-05T09:00:00+01:00",
    ends_at: "2026-03-05T10:00:00+01:00",
    timezone: "Europe/Amsterdam",
    all_day: false,
  };
  const allDay = {
    starts_at: "2026-03-09",
    ends_at: "2026-03-09",
    timezone: "Europe/Amsterdam",
    all_day: true,
  };
  // The library refuses monthly ordinals past ±5 while iterating.
  const malformed = validateRRule("FREQ=MONTHLY;BYDAY=6MO", timed);
  expect(malformed.ok).toBe(false);
  expect(malformed.error?.includes("BYDAY")).toBe(true);
  // Sub-daily frequencies cannot drive an all-day series (the library's
  // all-day iterator throws "same occurrence found twice" or hangs).
  const alldayMinutely = validateRRule("FREQ=MINUTELY", allDay);
  expect(alldayMinutely.ok).toBe(false);
  expect(alldayMinutely.error?.includes("FREQ")).toBe(true);
  const alldayHourPart = validateRRule("FREQ=DAILY;BYHOUR=9", allDay);
  expect(alldayHourPart.ok).toBe(false);
  expect(alldayHourPart.error?.includes("BYHOUR")).toBe(true);
});

test("context-free validation stays prompt on phase-dependent rules", () => {
  // R3's exact counterexample: the rule is legal; the round-3 synthetic
  // Sunday anchor made a 7-day cycle never reach Monday and hung the trial
  // inside a single library `next()`. Context-free validation no longer
  // constructs any iterator, so this call must return deferred-ok promptly.
  expect(validateRRule("FREQ=DAILY;INTERVAL=7;BYDAY=MO")).toEqual({ ok: true });
  expect(validateRRule("FREQ=DAILY;INTERVAL=7;BYDAY=MO,TU")).toEqual({
    ok: true,
  });
});

test("the daily phase gate refuses unreachable weekday selections from the real anchor", () => {
  const sunday = {
    starts_at: "2026-03-08T09:00:00+01:00",
    ends_at: "2026-03-08T10:00:00+01:00",
    timezone: "Europe/Amsterdam",
    all_day: false,
  } as const;
  const monday = {
    starts_at: "2026-03-09T09:00:00+01:00",
    ends_at: "2026-03-09T10:00:00+01:00",
    timezone: "Europe/Amsterdam",
    all_day: false,
  } as const;
  const verdict = validateRRule("FREQ=DAILY;INTERVAL=7;BYDAY=MO", sunday);
  expect(verdict.ok).toBe(false);
  expect(verdict.error?.includes("BYDAY")).toBe(true);
  expect(verdict.error).toMatch(/library does not terminate/);
  // The anchored weekday is named in the message (weekday code, e.g. SU).
  expect(verdict.error).toMatch(/always lands on SU\b/);
  expect(verdict.error).toMatch(/MO\b/);
  expect(verdict.error).toMatch(/not an RFC prohibition/);
  // The same rule on its reachable phase is valid and expands its Mondays.
  expect(validateRRule("FREQ=DAILY;INTERVAL=7;BYDAY=MO", monday)).toEqual({
    ok: true,
  });
  expect(
    spans(
      expandEvent(
        event({
          timezone: "Europe/Amsterdam",
          starts_at: "2026-03-09T09:00:00+01:00",
          ends_at: "2026-03-09T10:00:00+01:00",
          rrule: "FREQ=DAILY;INTERVAL=7;BYDAY=MO;COUNT=3",
        }),
        "2026-01-01T00:00:00Z",
        "2026-06-30T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00",
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
  ]);
  // A selection containing the anchor's own class is never empty.
  expect(validateRRule("FREQ=DAILY;INTERVAL=7;BYDAY=SU,MO", sunday)).toEqual({
    ok: true,
  });
  // Weeks are not day-scan grids: any BYDAY entry is reachable.
  expect(validateRRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", sunday)).toEqual({
    ok: true,
  });
});

test("a phase-contradictory stored row reads as empty while neighbors list", () => {
  const bad = event({
    id: "bad",
    timezone: "Europe/Amsterdam",
    starts_at: "2026-03-08T09:00:00+01:00", // Sunday
    ends_at: "2026-03-08T10:00:00+01:00",
    rrule: "FREQ=DAILY;INTERVAL=7;BYDAY=MO",
  });
  const healthy = event({
    id: "good",
    timezone: "UTC",
    starts_at: "2026-03-04T09:00:00Z",
    ends_at: "2026-03-04T10:00:00Z",
    rrule: "FREQ=DAILY;COUNT=3",
  });
  const skipped: string[] = [];
  const rows = expandEventRange(
    [bad, healthy],
    {
      from: Date.parse("2026-03-01T00:00:00Z"),
      to: Date.parse("2026-04-30T00:00:00Z"),
    },
    undefined,
    (row, message) => skipped.push(`${row.id}: ${message}`),
  );
  expect(
    rows.map((row) => `${row.id} ${row.starts_at} → ${row.ends_at}`),
  ).toEqual([
    "good 2026-03-04T09:00:00Z → 2026-03-04T10:00:00Z",
    "good 2026-03-05T09:00:00Z → 2026-03-05T10:00:00Z",
    "good 2026-03-06T09:00:00Z → 2026-03-06T10:00:00Z",
  ]);
  expect(rows.some((row) => row.id === "bad")).toBe(false);
  expect(skipped).toHaveLength(1);
  expect(skipped[0]).toContain("bad");
  expect(skipped[0]).toMatch(/never reachable|does not terminate/);
});

test("splitSeries closes the head with a UTC UNTIL and re-anchors the tail", () => {
  const master = event({ rrule: "FREQ=WEEKLY;COUNT=5" });
  const { head, tail } = splitSeries(master, "2026-03-23T09:00:00+01:00");

  // The cut sits one second before the tail's anchor (Mar 23 09:00+01),
  // serialized UTC; the head renders every instance before the anchor.
  expect(head.rrule).toContain("UNTIL=20260323T075959Z");
  expect(head.rrule).not.toContain("COUNT");
  expect(head.starts_at).toBe(master.starts_at);
  expect(head.id).toBe(master.id);
  expect(validateRRule(head.rrule)).toEqual({ ok: true });
  expect(spans(expandEvent(head, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
    "2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00",
  ]);

  // Tail: new UID, first rule occurrence at the anchor, remaining COUNT.
  expect(tail.rrule).toContain("COUNT=3");
  expect(tail.uid).not.toBe(head.uid);
  expect(tail.id).not.toBe(head.id);
  expect(tail.recurrence_id).toBe(null);
  expect(tail.starts_at).toBe("2026-03-23T09:00:00+01:00");
  expect(tail.ends_at).toBe("2026-03-23T10:00:00+01:00");
  expect(spans(expandEvent(tail, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
    "2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00",
    "2026-04-06T09:00:00+02:00 → 2026-04-06T10:00:00+02:00",
  ]);

  // The split never mutates the stored master.
  expect(master.rrule).toBe("FREQ=WEEKLY;COUNT=5");
  expect(master.revision).toBe(1);
});

test("splitSeries preserves duration and partitions exceptions", () => {
  // The Mar 30 exception is written exactly as expansion renders the
  // occurrence: the wall clock 09:00 carried the post-shift CEST offset.
  const { head, tail } = splitSeries(
    event({
      rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5",
      exdates: ["2026-03-16T09:00:00+01:00", "2026-03-30T09:00:00+02:00"],
    }),
    "2026-03-23T09:00:00+01:00",
  );
  expect(head.exdates).toEqual(["2026-03-16T09:00:00+01:00"]);
  expect(tail.exdates).toEqual(["2026-03-30T09:00:00+02:00"]);
  expect(spans(expandEvent(head, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
  ]);
  expect(spans(expandEvent(tail, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
    "2026-04-06T09:00:00+02:00 → 2026-04-06T10:00:00+02:00",
  ]);
});

test("splitSeries honors UNTIL-bounded series", () => {
  const { head, tail } = splitSeries(
    event({ rrule: "FREQ=DAILY;UNTIL=20260311T000000" }),
    "2026-03-10T09:00:00+01:00",
  );
  // The head closes at the anchor's own instant (UTC), one second before it.
  expect(head.rrule).toContain("UNTIL=20260310T075959Z");
  expect(spans(expandEvent(head, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
  ]);
  expect(tail.rrule).toContain("UNTIL=");
  expect(spans(expandEvent(tail, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-10T09:00:00+01:00 → 2026-03-10T10:00:00+01:00",
  ]);
});

test("splitSeries splits all-day series on dates, west included", () => {
  // Amsterdam (positive offset). The cut is one day before the anchor date.
  const amsterdam = splitSeries(
    event({
      all_day: true,
      starts_at: "2026-01-31",
      ends_at: "2026-01-31",
      rrule: "FREQ=MONTHLY;COUNT=3",
    }),
    "2026-03-31",
  );
  expect(amsterdam.head.rrule).toContain("UNTIL=20260330");
  expect(
    spans(expandEvent(amsterdam.head, "2026-01-01", "2026-06-30")),
  ).toEqual(["2026-01-31 → 2026-01-31"]);
  expect(amsterdam.tail.starts_at).toBe("2026-03-31");
  expect(amsterdam.tail.ends_at).toBe("2026-03-31");
  expect(amsterdam.tail.rrule).toContain("COUNT=2");
  expect(
    spans(expandEvent(amsterdam.tail, "2026-01-01", "2026-06-30")),
  ).toEqual(["2026-03-31 → 2026-03-31", "2026-05-31 → 2026-05-31"]);

  // New York (negative offset): a date-only split point is the calendar
  // date itself, never folded through an absolute midnight.
  const newYork = splitSeries(
    event({
      timezone: "America/New_York",
      all_day: true,
      starts_at: "2026-03-09",
      ends_at: "2026-03-09",
      rrule: "FREQ=DAILY;COUNT=4",
    }),
    "2026-03-11",
  );
  expect(newYork.head.rrule).toContain("UNTIL=20260310");
  expect(spans(expandEvent(newYork.head, "2026-01-01", "2026-06-30"))).toEqual([
    "2026-03-09 → 2026-03-09",
    "2026-03-10 → 2026-03-10",
  ]);
  expect(newYork.tail.starts_at).toBe("2026-03-11");
  expect(spans(expandEvent(newYork.tail, "2026-01-01", "2026-06-30"))).toEqual([
    "2026-03-11 → 2026-03-11",
    "2026-03-12 → 2026-03-12",
  ]);
});

test("splitting at an addition preserves the rule's whole schedule", () => {
  // Plain weekly + Friday addition: the tail re-anchors on the rule's own
  // next Monday and the addition rides as its rdate.
  const plain = splitSeries(
    event({
      rrule: "FREQ=WEEKLY;COUNT=3",
      rdates: ["2026-03-13T09:00:00+01:00"],
    }),
    "2026-03-13T09:00:00+01:00",
  );
  expect(plain.head.rrule).toContain("UNTIL=20260316T075959Z");
  expect(spans(expandEvent(plain.head, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
  ]);
  expect(plain.tail.starts_at).toBe("2026-03-16T09:00:00+01:00");
  expect(plain.tail.rrule).toContain("COUNT=2");
  expect(plain.tail.rdates).toEqual(["2026-03-13T09:00:00+01:00"]);
  expect(spans(expandEvent(plain.tail, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-13T09:00:00+01:00 → 2026-03-13T10:00:00+01:00",
    "2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00",
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
  ]);
  // Head ∪ tail reproduces the original set exactly.
  const original = expandEvent(
    event({
      rrule: "FREQ=WEEKLY;COUNT=3",
      rdates: ["2026-03-13T09:00:00+01:00"],
    }),
    FROM,
    "2026-06-30T00:00:00Z",
  ).map((o) => o.starts_at);
  expect(
    [
      ...expandEvent(plain.head, FROM, "2026-06-30T00:00:00Z"),
      ...expandEvent(plain.tail, FROM, "2026-06-30T00:00:00Z"),
    ]
      .map((o) => o.starts_at)
      .sort(),
  ).toEqual(original.sort());

  // Interval + explicit BYDAY: the on-grid anchor keeps the two-week phase.
  const intervalled = splitSeries(
    event({
      starts_at: "2026-01-05T09:00:00+01:00",
      ends_at: "2026-01-05T10:00:00+01:00",
      rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;COUNT=4",
      rdates: ["2026-01-14T09:00:00+01:00"],
    }),
    "2026-01-14T09:00:00+01:00",
  );
  expect(intervalled.tail.rrule).toContain("INTERVAL=2");
  expect(intervalled.tail.rrule).toContain("BYDAY=MO");
  expect(intervalled.tail.rrule).toContain("COUNT=3");
  expect(intervalled.tail.starts_at).toBe("2026-01-19T09:00:00+01:00");
  expect(
    spans(
      expandEvent(
        intervalled.tail,
        "2026-01-01T00:00:00Z",
        "2026-06-30T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-01-14T09:00:00+01:00 → 2026-01-14T10:00:00+01:00",
    "2026-01-19T09:00:00+01:00 → 2026-01-19T10:00:00+01:00",
    "2026-02-02T09:00:00+01:00 → 2026-02-02T10:00:00+01:00",
    "2026-02-16T09:00:00+01:00 → 2026-02-16T10:00:00+01:00",
  ]);

  // Plain weekly + interval with an addition before the first instance: the
  // whole rule moves into the tail and the head is honestly empty.
  const beforeFirst = splitSeries(
    event({
      starts_at: "2026-01-30T09:00:00+01:00",
      ends_at: "2026-01-30T10:00:00+01:00",
      rrule: "FREQ=WEEKLY;INTERVAL=2;COUNT=4",
      rdates: ["2026-01-14T09:00:00+01:00"],
    }),
    "2026-01-14T09:00:00+01:00",
  );
  expect(
    expandEvent(
      beforeFirst.head,
      "2026-01-01T00:00:00Z",
      "2026-06-30T00:00:00Z",
    ),
  ).toEqual([]);
  expect(beforeFirst.tail.rrule).toContain("COUNT=4");
  expect(beforeFirst.tail.rdates).toEqual(["2026-01-14T09:00:00+01:00"]);
  expect(
    expandEvent(
      beforeFirst.tail,
      "2026-01-01T00:00:00Z",
      "2026-06-30T00:00:00Z",
    )
      .map((o) => o.starts_at)
      .sort(),
  ).toEqual([
    "2026-01-14T09:00:00+01:00",
    "2026-01-30T09:00:00+01:00",
    "2026-02-13T09:00:00+01:00",
    "2026-02-27T09:00:00+01:00",
    "2026-03-13T09:00:00+01:00",
  ]);
});

test("an exhausted rule with later additions splits into a readable tail", () => {
  const { head, tail } = splitSeries(
    event({
      rrule: "FREQ=DAILY;COUNT=1",
      rdates: ["2026-03-13T09:00:00+01:00", "2026-03-20T09:00:00+01:00"],
    }),
    "2026-03-13T09:00:00+01:00",
  );
  // The head keeps the original rule verbatim: its whole set predates it.
  expect(head.rrule).toBe("FREQ=DAILY;COUNT=1");
  expect(spans(expandEvent(head, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
  ]);
  // The tail is additions-only and every addition stays reachable.
  expect(tail.rrule).toBe(null);
  expect(tail.starts_at).toBe("2026-03-13T09:00:00+01:00");
  expect(tail.rdates).toEqual([
    "2026-03-13T09:00:00+01:00",
    "2026-03-20T09:00:00+01:00",
  ]);
  expect(spans(expandEvent(tail, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-13T09:00:00+01:00 → 2026-03-13T10:00:00+01:00",
    "2026-03-20T09:00:00+01:00 → 2026-03-20T10:00:00+01:00",
  ]);
  expect(() =>
    splitSeries(
      event({ rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5" }),
      "2027-06-01T00:00:00Z",
    ),
  ).toThrow(/no occurrence/);
  expect(() =>
    splitSeries(event({ rrule: null }), "2026-03-09T09:00:00+01:00"),
  ).toThrow(/recurring/);
  expect(() =>
    splitSeries(event({ rrule: "FREQ=WEEKLY;BYDAY=MO" }), "not-a-date"),
  ).toThrow(/parseable/);
});

test("snap-forward and excluded-first splits keep one consistent boundary", () => {
  // A Tuesday split point snaps to the following Monday occurrence; the
  // head closes one second before it.
  const snapped = splitSeries(
    event({ rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5" }),
    "2026-03-18T00:00:00Z",
  );
  expect(snapped.head.rrule).toContain("UNTIL=20260323T075959Z");
  expect(snapped.tail.starts_at).toBe("2026-03-23T09:00:00+01:00");

  // Splitting at the first instance empties the head, not the tail.
  const firstSplit = splitSeries(
    event({ rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5" }),
    "2026-03-09T09:00:00+01:00",
  );
  expect(
    spans(expandEvent(firstSplit.head, FROM, "2027-01-01T00:00:00Z")),
  ).toEqual([]);
  expect(firstSplit.tail.starts_at).toBe("2026-03-09T09:00:00+01:00");

  // The split point excluded by an EXDATE stays excluded: the exclusion
  // remains with the head, whose instance it masks.
  const excludedFirst = splitSeries(
    event({
      rrule: "FREQ=WEEKLY;COUNT=3",
      exdates: ["2026-03-09T09:00:00+01:00"],
    }),
    "2026-03-09T09:00:00+01:00",
  );
  expect(excludedFirst.head.exdates).toEqual(["2026-03-09T09:00:00+01:00"]);
  expect(excludedFirst.tail.exdates).toEqual([]);
  expect(expandEvent(excludedFirst.head, FROM, "2026-06-30T00:00:00Z")).toEqual(
    [],
  );
  expect(
    spans(expandEvent(excludedFirst.tail, FROM, "2026-06-30T00:00:00Z")),
  ).toEqual([
    "2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00",
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
  ]);

  // Several excluded leading instances: every one stays with the head.
  const multiExcluded = splitSeries(
    event({
      rrule: "FREQ=WEEKLY;COUNT=4",
      exdates: ["2026-03-09T09:00:00+01:00", "2026-03-16T09:00:00+01:00"],
    }),
    "2026-03-09T09:00:00+01:00",
  );
  expect(multiExcluded.head.exdates).toEqual([
    "2026-03-09T09:00:00+01:00",
    "2026-03-16T09:00:00+01:00",
  ]);
  expect(multiExcluded.tail.starts_at).toBe("2026-03-23T09:00:00+01:00");
  expect(expandEvent(multiExcluded.head, FROM, "2026-06-30T00:00:00Z")).toEqual(
    [],
  );
  // COUNT=4 minus the two excluded instances leaves the tail two more.
  expect(
    spans(expandEvent(multiExcluded.tail, FROM, "2026-06-30T00:00:00Z")),
  ).toEqual([
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
    "2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00",
  ]);
});

/**
 * Full-span ordered equality across a split: the head's rows followed by the
 * tail's, with no de-duplication that could hide an extra row, must be
 * exactly the master's occurrence set (starts and ends both compared).
 */
function expectSplitEquality(
  master: Event,
  split: { head: Event; tail: Event },
  from = FROM,
  to = "2026-06-30T00:00:00Z",
): void {
  const rows = (e: Event): string[] =>
    expandEvent(e, from, to).map((o) => `${o.starts_at} → ${o.ends_at}`);
  expect([...rows(split.head), ...rows(split.tail)].sort()).toEqual(
    rows(master).sort(),
  );
}

test("a duplicate excluded RDATE keeps the head's exclusion on both sides", () => {
  // The review's exact residual: an RDATE duplicating the excluded first
  // instance. The exclusion must stay with the head (whose rule instance it
  // masks) AND ride the tail (whose duplicated addition it masks) — with
  // old first-match routing the head resurrected the masked occurrence.
  const master = event({
    rrule: "FREQ=WEEKLY;COUNT=3",
    exdates: ["2026-03-09T09:00:00+01:00"],
    rdates: ["2026-03-09T09:00:00+01:00"],
  });
  const atTheExclusion = splitSeries(master, "2026-03-09T09:00:00+01:00");
  expect(atTheExclusion.head.exdates).toEqual(["2026-03-09T09:00:00+01:00"]);
  expect(atTheExclusion.tail.exdates).toEqual(["2026-03-09T09:00:00+01:00"]);
  expect(atTheExclusion.tail.rdates).toEqual(["2026-03-09T09:00:00+01:00"]);
  expect(
    expandEvent(atTheExclusion.head, FROM, "2026-06-30T00:00:00Z"),
  ).toEqual([]);
  expect(
    spans(expandEvent(atTheExclusion.tail, FROM, "2026-06-30T00:00:00Z")),
  ).toEqual([
    "2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00",
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
  ]);
  expectSplitEquality(master, atTheExclusion);

  // The same boundary reached snapped, not at the occurrence itself.
  const snapped = splitSeries(master, "2026-03-10T09:00:00+01:00");
  expect(expandEvent(snapped.head, FROM, "2026-06-30T00:00:00Z")).toEqual([]);
  expect(
    spans(expandEvent(snapped.tail, FROM, "2026-06-30T00:00:00Z")),
  ).toEqual([
    "2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00",
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
  ]);
  expectSplitEquality(master, snapped);
});

test("a wall-date exclusion survives splits as date coverage on every side", () => {
  // N1: a date token excludes every candidate carrying that wall date. When
  // the split lands between a masked rule instance (head) and a masked
  // afternoon addition (tail), BOTH sides need the raw date token — the
  // tail's addition otherwise resurrects.
  const master = event({
    rrule: "FREQ=WEEKLY;COUNT=3",
    exdates: ["2026-03-09"],
    rdates: ["2026-03-09T15:00:00+01:00"],
  });
  const atNoon = splitSeries(master, "2026-03-09T12:00:00+01:00");
  expect(atNoon.head.exdates).toEqual(["2026-03-09"]);
  expect(atNoon.tail.exdates).toEqual(["2026-03-09"]);
  expect(atNoon.tail.rdates).toEqual(["2026-03-09T15:00:00+01:00"]);
  expect(expandEvent(atNoon.head, FROM, "2026-06-30T00:00:00Z")).toEqual([]);
  expect(spans(expandEvent(atNoon.tail, FROM, "2026-06-30T00:00:00Z"))).toEqual(
    [
      "2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00",
      "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
    ],
  );
  expectSplitEquality(master, atNoon);

  // Same defect shape on a later date, reached snapped: the covered Mar 16
  // rule instance is head-side, the covered 15:00 addition tail-side.
  const later = splitSeries(
    event({
      rrule: "FREQ=WEEKLY;COUNT=4;BYDAY=MO",
      exdates: ["2026-03-16"],
      rdates: ["2026-03-16T15:00:00+01:00"],
    }),
    "2026-03-12T09:00:00+01:00",
  );
  expect(later.head.exdates).toEqual(["2026-03-16"]);
  expect(later.tail.exdates).toEqual(["2026-03-16"]);
  expect(later.tail.starts_at).toBe("2026-03-23T09:00:00+01:00");
  expect(spans(expandEvent(later.head, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00",
  ]);
  expect(spans(expandEvent(later.tail, FROM, "2026-06-30T00:00:00Z"))).toEqual([
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00",
    "2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00",
  ]);
  expectSplitEquality(
    event({
      rrule: "FREQ=WEEKLY;COUNT=4;BYDAY=MO",
      exdates: ["2026-03-16"],
      rdates: ["2026-03-16T15:00:00+01:00"],
    }),
    later,
  );

  // Splitting inside a wholly covered block: the head keeps the verbatim
  // rule (its COUNT is spent inside the block) and every masked candidate
  // stays masked; the tail is the readable additions-only row.
  const exhausted = splitSeries(
    event({
      rrule: "FREQ=HOURLY;COUNT=10",
      starts_at: "2026-03-09T08:00:00+01:00",
      ends_at: "2026-03-09T09:00:00+01:00",
      exdates: ["2026-03-09"],
      rdates: ["2026-03-10T09:00:00+01:00"],
    }),
    "2026-03-09T12:00:00+01:00",
  );
  expect(exhausted.head.rrule).toBe("FREQ=HOURLY;COUNT=10");
  expect(exhausted.head.exdates).toEqual(["2026-03-09"]);
  expect(expandEvent(exhausted.head, FROM, "2026-06-30T00:00:00Z")).toEqual([]);
  expect(exhausted.tail.rrule).toBe(null);
  expect(exhausted.tail.rdates).toEqual(["2026-03-10T09:00:00+01:00"]);
  expectSplitEquality(
    event({
      rrule: "FREQ=HOURLY;COUNT=10",
      starts_at: "2026-03-09T08:00:00+01:00",
      ends_at: "2026-03-09T09:00:00+01:00",
      exdates: ["2026-03-09"],
      rdates: ["2026-03-10T09:00:00+01:00"],
    }),
    exhausted,
  );
});

test("RFC-legal combinations the library can execute expand from matching DTSTARTs", () => {
  // Probed against the installed library, not the engine under test:
  // these RFC-legal combinations execute and expand from a DTSTART that
  // matches their filters. (The round-2 fixtures for ordinal
  // YEARLY-BYDAY+BYWEEKNO and lone BYSETPOS were removed in round 3:
  // RFC 5545 forbids both, and those validations now assert named-token
  // rejections instead.)
  expect(
    spans(
      expandEvent(
        event({
          starts_at: "2026-01-01T09:00:00+01:00",
          ends_at: "2026-01-01T10:00:00+01:00",
          rrule: "FREQ=YEARLY;BYYEARDAY=1;COUNT=3",
        }),
        "2026-01-01T00:00:00Z",
        "2030-01-01T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-01-01T09:00:00+01:00 → 2026-01-01T10:00:00+01:00",
    "2027-01-01T09:00:00+01:00 → 2027-01-01T10:00:00+01:00",
    "2028-01-01T09:00:00+01:00 → 2028-01-01T10:00:00+01:00",
  ]);
  // Plain BYMONTHDAY limits day-scan frequencies.
  expect(
    spans(
      expandEvent(
        event({
          starts_at: "2026-03-15T09:00:00+01:00",
          ends_at: "2026-03-15T10:00:00+01:00",
          rrule: "FREQ=DAILY;BYMONTHDAY=15;COUNT=3",
        }),
        "2026-01-01T00:00:00Z",
        "2026-12-31T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-03-15T09:00:00+01:00 → 2026-03-15T10:00:00+01:00",
    "2026-04-15T09:00:00+02:00 → 2026-04-15T10:00:00+02:00",
    "2026-05-15T09:00:00+02:00 → 2026-05-15T10:00:00+02:00",
  ]);
  expect(
    spans(
      expandEvent(
        event({
          starts_at: "2026-03-16T09:00:00+01:00",
          ends_at: "2026-03-16T10:00:00+01:00",
          rrule: "FREQ=HOURLY;BYMONTHDAY=16;COUNT=3",
        }),
        "2026-03-01T00:00:00Z",
        "2026-04-30T00:00:00Z",
      ),
    ),
  ).toEqual([
    "2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00",
    "2026-03-16T10:00:00+01:00 → 2026-03-16T11:00:00+01:00",
    "2026-03-16T11:00:00+01:00 → 2026-03-16T12:00:00+01:00",
  ]);
});

test("sibling exception rows suppress their master occurrence in listings", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-recurrence-"));
  seedReviewedPolicySync(root);
  const server: Server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) =>
    server.once("listening", () => resolve()),
  );
  const base2 = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const api = async (
    path: string,
    method: string,
    body?: unknown,
  ): Promise<unknown> => {
    const response = await fetch(base2 + "/api" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return response.json();
  };
  try {
    const calendar = (await api("/calendars", "POST", { name: "Work" })) as {
      id: string;
    };
    const create = async (body: unknown) =>
      (await api("/events", "POST", body)) as Event;
    await create({
      calendar_id: calendar.id,
      uid: "series-a",
      title: "Daily standup",
      starts_at: "2026-03-09T09:00:00+01:00",
      ends_at: "2026-03-09T10:00:00+01:00",
      timezone: "Europe/Amsterdam",
      rrule: "FREQ=DAILY;COUNT=3",
    });
    const moved = await create({
      calendar_id: calendar.id,
      uid: "series-a",
      title: "Moved review",
      recurrence_id: "2026-03-09T09:00:00+01:00",
      starts_at: "2026-03-09T12:00:00+01:00",
      ends_at: "2026-03-09T13:00:00+01:00",
      timezone: "Europe/Amsterdam",
    });
    expect(moved.recurrence_id).toBe("2026-03-09T09:00:00+01:00");

    const ranged = (await api(
      "/events?from=2026-03-01T00:00:00Z&to=2026-03-31T00:00:00Z",
      "GET",
    )) as Event[];
    expect(
      ranged.map(
        (row) => `${row.starts_at} → ${row.ends_at} ${row.recurrence_id ?? ""}`,
      ),
    ).toEqual([
      "2026-03-09T12:00:00+01:00 → 2026-03-09T13:00:00+01:00 2026-03-09T09:00:00+01:00",
      "2026-03-10T09:00:00+01:00 → 2026-03-10T10:00:00+01:00 2026-03-10T09:00:00+01:00",
      "2026-03-11T09:00:00+01:00 → 2026-03-11T10:00:00+01:00 2026-03-11T09:00:00+01:00",
    ]);

    // A replacement moved out of the window still suppresses its original.
    await api(`/events/${moved.id}`, "PATCH", {
      revision: moved.revision,
      recurrence_id: "2026-03-09T09:00:00+01:00",
      starts_at: "2026-04-20T12:00:00+02:00",
      ends_at: "2026-04-20T13:00:00+02:00",
      title: "Moved far",
    });
    const narrowed = (await api(
      "/events?from=2026-03-01T00:00:00Z&to=2026-03-31T00:00:00Z",
      "GET",
    )) as Event[];
    expect(narrowed.map((row) => `${row.starts_at} → ${row.ends_at}`)).toEqual([
      "2026-03-10T09:00:00+01:00 → 2026-03-10T10:00:00+01:00",
      "2026-03-11T09:00:00+01:00 → 2026-03-11T10:00:00+01:00",
    ]);

    // Filters: the original stays suppressed while the replacement only
    // shows when the caller's text search admits it.
    const byOldTitle = (await api(
      "/events?from=2026-03-01T00:00:00Z&to=2026-04-30T00:00:00Z&q=standup",
      "GET",
    )) as Event[];
    expect(byOldTitle.map((row) => row.title)).toEqual([
      "Daily standup",
      "Daily standup",
    ]);
    const byNewTitle = (await api(
      "/events?from=2026-03-01T00:00:00Z&to=2026-04-30T00:00:00Z&q=moved",
      "GET",
    )) as Event[];
    expect(byNewTitle.map((row) => row.title)).toEqual(["Moved far"]);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(root, { recursive: true, force: true });
  }
});

test("the expansion budget is shared across series in one query", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-recurrence-"));
  seedReviewedPolicySync(root);
  const server: Server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) =>
    server.once("listening", () => resolve()),
  );
  const base2 = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const api = async (
    path: string,
    method: string,
    body?: unknown,
  ): Promise<unknown> => {
    const response = await fetch(base2 + "/api" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return response.json();
  };
  try {
    const calendar = (await api("/calendars", "POST", { name: "Work" })) as {
      id: string;
    };
    const create = async (body: unknown) =>
      (await api("/events", "POST", body)) as Event;
    // Two 600-instance series: 1,200 candidates, 1,000 returned, stored-row
    // order decides which series is truncated.
    const first = await create({
      calendar_id: calendar.id,
      title: "Series one",
      starts_at: "2026-03-09T09:00:00+01:00",
      ends_at: "2026-03-09T10:00:00+01:00",
      timezone: "Europe/Amsterdam",
      rrule: "FREQ=DAILY;COUNT=600",
    });
    const second = await create({
      calendar_id: calendar.id,
      title: "Series two",
      starts_at: "2026-03-09T11:00:00+01:00",
      ends_at: "2026-03-09T12:00:00+01:00",
      timezone: "Europe/Amsterdam",
      rrule: "FREQ=DAILY;COUNT=600",
    });
    const ranged = (await api(
      "/events?from=2026-03-01T00:00:00Z&to=2027-12-31T00:00:00Z",
      "GET",
    )) as Event[];
    expect(ranged).toHaveLength(MAX_OCCURRENCES_PER_QUERY);
    expect(ranged.filter((row) => row.id === first.id)).toHaveLength(600);
    expect(ranged.filter((row) => row.id === second.id)).toHaveLength(400);
    // Deterministic ordering: the listing stays sorted by start.
    const starts = ranged.map((row) => Date.parse(row.starts_at));
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    // Both shapes asserted: the series-openers carry real ends too.
    expect(ranged[0].starts_at.endsWith("09:00:00+01:00")).toBe(true);
    expect(ranged[0].ends_at.endsWith("10:00:00+01:00")).toBe(true);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(root, { recursive: true, force: true });
  }
});

test("suppressed originals never consume the expansion budget", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-recurrence-"));
  seedReviewedPolicySync(root);
  const server: Server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) =>
    server.once("listening", () => resolve()),
  );
  const base2 = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const api = async (
    path: string,
    method: string,
    body?: unknown,
  ): Promise<unknown> => {
    const response = await fetch(base2 + "/api" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return response.json();
  };
  try {
    const calendar = (await api("/calendars", "POST", { name: "Work" })) as {
      id: string;
    };
    const create = async (body: unknown) =>
      (await api("/events", "POST", body)) as Event;
    // A 1,001-instance daily series whose first instance is overridden: the
    // suppressed original must not take the series' last accepted slot.
    const master = await create({
      calendar_id: calendar.id,
      uid: "series-a",
      title: "Morning walk",
      starts_at: "2026-01-01T09:00:00Z",
      ends_at: "2026-01-01T10:00:00Z",
      timezone: "UTC",
      rrule: "FREQ=DAILY;COUNT=1001",
    });
    const moved = await create({
      calendar_id: calendar.id,
      uid: "series-a",
      title: "Morning walk (moved)",
      recurrence_id: "2026-01-01T09:00:00Z",
      starts_at: "2035-01-01T09:00:00Z",
      ends_at: "2035-01-01T10:00:00Z",
      timezone: "UTC",
    });
    expect(moved.recurrence_id).toBe("2026-01-01T09:00:00Z");
    const ranged = (await api(
      "/events?from=2026-01-01T00:00:00Z&to=2030-01-01T00:00:00Z",
      "GET",
    )) as Event[];
    const masterRows = ranged.filter((row) => row.id === master.id);
    // Exactly 1,000 accepted results: Jan 2 2026 through Sep 27 2028, the
    // 1,000th accepted occurrence (Jan 1 2026 + 1,000 days).
    expect(masterRows).toHaveLength(1000);
    expect(masterRows[0].starts_at).toBe("2026-01-02T09:00:00Z");
    expect(masterRows[0].ends_at).toBe("2026-01-02T10:00:00Z");
    const expectedLast = new Date(Date.UTC(2026, 0, 1 + 1000));
    expect(masterRows[999].starts_at).toBe(
      `${expectedLast.toISOString().slice(0, 10)}T09:00:00Z`,
    );
    expect(masterRows[999].ends_at).toBe(
      `${expectedLast.toISOString().slice(0, 10)}T10:00:00Z`,
    );
    expect(
      masterRows.some((row) => row.recurrence_id === "2026-01-01T09:00:00Z"),
    ).toBe(false);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(root, { recursive: true, force: true });
  }
});

test("override-heavy series leave the budget for the next series", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-recurrence-"));
  seedReviewedPolicySync(root);
  const server: Server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) =>
    server.once("listening", () => resolve()),
  );
  const base2 = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const api = async (
    path: string,
    method: string,
    body?: unknown,
  ): Promise<unknown> => {
    const response = await fetch(base2 + "/api" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return response.json();
  };
  try {
    const calendar = (await api("/calendars", "POST", { name: "Work" })) as {
      id: string;
    };
    const create = async (body: unknown) =>
      (await api("/events", "POST", body)) as Event;
    const first = await create({
      calendar_id: calendar.id,
      uid: "series-a",
      title: "Series one",
      starts_at: "2026-01-01T09:00:00Z",
      ends_at: "2026-01-01T10:00:00Z",
      timezone: "UTC",
      rrule: "FREQ=DAILY;COUNT=1001",
    });
    // Fifty of series one's instances move far outside the window.
    for (let day = 0; day < 50; day++) {
      const date = new Date(Date.UTC(2026, 0, 1 + day))
        .toISOString()
        .slice(0, 10);
      await create({
        calendar_id: calendar.id,
        uid: "series-a",
        title: `One moved ${date}`,
        recurrence_id: `${date}T09:00:00Z`,
        starts_at: "2035-01-01T09:00:00Z",
        ends_at: "2035-01-01T10:00:00Z",
        timezone: "UTC",
      });
    }
    const second = await create({
      calendar_id: calendar.id,
      title: "Series two",
      starts_at: "2026-01-01T11:00:00Z",
      ends_at: "2026-01-01T12:00:00Z",
      timezone: "UTC",
      rrule: "FREQ=DAILY;COUNT=600",
    });
    const ranged = (await api(
      "/events?from=2026-01-01T00:00:00Z&to=2030-01-01T00:00:00Z",
      "GET",
    )) as Event[];
    // 1,001 candidates - 50 suppressed = 951 accepted from series one; the
    // remaining 49 budget slots go to series two (its first 49 instances).
    expect(ranged).toHaveLength(MAX_OCCURRENCES_PER_QUERY);
    expect(ranged.filter((row) => row.id === first.id)).toHaveLength(951);
    expect(ranged.filter((row) => row.id === second.id)).toHaveLength(49);
    const fromFirst = ranged.filter((row) => row.id === first.id);
    expect(
      fromFirst.some((row) => row.starts_at === "2026-01-01T09:00:00Z"),
    ).toBe(false);
    // The suppressed block runs Jan 1..Feb 19, so the first accepted
    // instance of series one is Feb 20.
    expect(fromFirst[0].starts_at).toBe("2026-02-20T09:00:00Z");
    expect(fromFirst[0].ends_at).toBe("2026-02-20T10:00:00Z");
    const sortedStarts = ranged.map((row) => Date.parse(row.starts_at));
    expect(sortedStarts).toEqual([...sortedStarts].sort((a, b) => a - b));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(root, { recursive: true, force: true });
  }
});

test("a stored rule the library refuses does not fail a listing", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-recurrence-"));
  seedReviewedPolicySync(root);
  const server: Server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) =>
    server.once("listening", () => resolve()),
  );
  const base2 = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const api = async (
    path: string,
    method: string,
    body?: unknown,
  ): Promise<unknown> => {
    const response = await fetch(base2 + "/api" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return response.json();
  };
  try {
    const calendar = (await api("/calendars", "POST", { name: "Work" })) as {
      id: string;
    };
    // A neighboring valid event plus two rules whose library iterator
    // rejects ("Malformed values in BYDAY part", an all-day sub-daily rule)
    // — unreadable only at expansion, which is the read policy's domain.
    // Task 8's save-time validation refuses such rules on the write path,
    // so they land here as stored-state reality, exactly as an older
    // version (or a feed) could have left them behind.
    const healthy = (await api("/events", "POST", {
      calendar_id: calendar.id,
      title: "Healthy series",
      starts_at: "2026-03-04T09:00:00+01:00",
      ends_at: "2026-03-04T10:00:00+01:00",
      timezone: "Europe/Amsterdam",
      rrule: "FREQ=DAILY;COUNT=3",
    })) as Event;
    await mkdir(join(root, "state"), { recursive: true });
    await writeFile(
      join(root, "state", "events.json"),
      JSON.stringify([
        healthy,
        event({
          id: "broken",
          calendar_id: calendar.id,
          title: "Broken series",
          starts_at: "2026-03-05T09:00:00+01:00",
          ends_at: "2026-03-05T10:00:00+01:00",
          rrule: "FREQ=MONTHLY;BYDAY=6MO",
        }),
        event({
          id: "unstable",
          calendar_id: calendar.id,
          title: "Unstable shape",
          all_day: true,
          starts_at: "2026-03-09",
          ends_at: "2026-03-09",
          rrule: "FREQ=MINUTELY",
        }),
      ]),
    );
    const ranged = (await api(
      "/events?from=2026-03-01T00:00:00Z&to=2026-04-30T00:00:00Z",
      "GET",
    )) as Event[];
    expect(
      ranged.map((row) => `${row.title} ${row.starts_at} → ${row.ends_at}`),
    ).toEqual([
      "Healthy series 2026-03-04T09:00:00+01:00 → 2026-03-04T10:00:00+01:00",
      "Healthy series 2026-03-05T09:00:00+01:00 → 2026-03-05T10:00:00+01:00",
      "Healthy series 2026-03-06T09:00:00+01:00 → 2026-03-06T10:00:00+01:00",
    ]);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(root, { recursive: true, force: true });
  }
});

test("expandEventRange reports library-refused rows through onSkipped", () => {
  const healthy = event({
    id: "healthy",
    rrule: "FREQ=DAILY;COUNT=3",
    timezone: "UTC",
    starts_at: "2026-03-04T09:00:00Z",
    ends_at: "2026-03-04T10:00:00Z",
  });
  const malformed = event({
    id: "broken",
    rrule: "FREQ=MONTHLY;BYDAY=6MO",
    timezone: "UTC",
    starts_at: "2026-03-05T09:00:00Z",
    ends_at: "2026-03-05T10:00:00Z",
  });
  const unstable = event({
    id: "unstable",
    all_day: true,
    timezone: "UTC",
    starts_at: "2026-03-09",
    ends_at: "2026-03-09",
    rrule: "FREQ=MINUTELY",
  });
  const skipped: string[] = [];
  const rows = expandEventRange(
    [malformed, unstable, healthy],
    {
      from: Date.parse("2026-03-01T00:00:00Z"),
      to: Date.parse("2026-04-30T00:00:00Z"),
    },
    undefined,
    (row, message) => skipped.push(`${row.id}: ${message}`),
  );
  expect(rows.map((row) => row.id)).toEqual(["healthy", "healthy", "healthy"]);
  expect(rows.map((row) => `${row.starts_at} → ${row.ends_at}`)).toEqual([
    "2026-03-04T09:00:00Z → 2026-03-04T10:00:00Z",
    "2026-03-05T09:00:00Z → 2026-03-05T10:00:00Z",
    "2026-03-06T09:00:00Z → 2026-03-06T10:00:00Z",
  ]);
  expect(skipped).toHaveLength(2);
  expect(skipped[0]).toContain("broken");
  expect(skipped[0]).toContain("BYDAY");
  expect(skipped[1]).toContain("unstable");
  expect(skipped[1]).toContain("FREQ");
});

test("an additions-only row lists every addition in range", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-recurrence-"));
  seedReviewedPolicySync(root);
  const server: Server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) =>
    server.once("listening", () => resolve()),
  );
  const base2 = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const api = async (
    path: string,
    method: string,
    body?: unknown,
  ): Promise<unknown> => {
    const response = await fetch(base2 + "/api" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return response.json();
  };
  try {
    const calendar = (await api("/calendars", "POST", { name: "Work" })) as {
      id: string;
    };
    await api("/events", "POST", {
      calendar_id: calendar.id,
      title: "Ad hoc series",
      starts_at: "2026-03-13T09:00:00+01:00",
      ends_at: "2026-03-13T10:00:00+01:00",
      timezone: "Europe/Amsterdam",
      rdates: ["2026-03-13T09:00:00+01:00", "2026-03-20T09:00:00+01:00"],
    });
    const ranged = (await api(
      "/events?from=2026-03-01T00:00:00Z&to=2026-03-31T00:00:00Z",
      "GET",
    )) as Event[];
    expect(ranged.map((row) => `${row.starts_at} → ${row.ends_at}`)).toEqual([
      "2026-03-13T09:00:00+01:00 → 2026-03-13T10:00:00+01:00",
      "2026-03-20T09:00:00+01:00 → 2026-03-20T10:00:00+01:00",
    ]);
    // Without a range the stored row returns as-is, like any other master.
    const unfiltered = (await api("/events", "GET")) as Event[];
    expect(unfiltered).toHaveLength(1);
    expect(unfiltered[0].rrule).toBe(null);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(root, { recursive: true, force: true });
  }
});

test("the demo double expands, suppresses and budgets like the server", async () => {
  let counter = 0;
  let state: DemoCalendarState = {
    calendars: [
      {
        id: "cal-1",
        name: "Work",
        color: "#34d399",
        kind: "local",
        revision: 1,
        read_only: false,
        settings: { deadlinePosition: "end", deadlineMinutes: 30 },
      },
    ],
    events: [
      {
        ...base,
        id: "master-1",
        uid: "series-a",
        rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=3",
      },
      {
        ...base,
        id: "override-1",
        uid: "series-a",
        title: "Moved review",
        rrule: null,
        recurrence_id: "2026-03-16T09:00:00+01:00",
        starts_at: "2026-03-16T14:00:00+01:00",
        ends_at: "2026-03-16T15:00:00+01:00",
      },
    ] as Event[],
    tasks: [],
  };
  const demo = createDemoCalendarSurface<DemoCalendarState>({
    readState: () => state,
    writeState: (next) => {
      state = next;
    },
    fail: (status, message) => {
      throw new Error(`${status} ${message}`);
    },
    newId: () => `demo-${counter++}`,
    stamp: () => "2026-03-01T00:00:00Z",
  });

  const rows = await demo.listEvents({
    from: "2026-03-01T00:00:00Z",
    to: "2026-03-31T00:00:00Z",
  });
  const shape = (row: {
    starts_at: string;
    ends_at: string;
    recurrence_id: string | null;
    title: string;
  }): string =>
    `${row.starts_at} → ${row.ends_at} ${row.recurrence_id ?? ""} ${row.title}`;
  expect(rows.map(shape)).toEqual([
    "2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00 2026-03-09T09:00:00+01:00 Series",
    "2026-03-16T14:00:00+01:00 → 2026-03-16T15:00:00+01:00 2026-03-16T09:00:00+01:00 Moved review",
    "2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00 2026-03-23T09:00:00+01:00 Series",
  ]);
  // Parity is structural: both callers run the same shared pipeline, so the
  // server-shaped output for the same state matches row for row.
  expect(
    expandEventRange(state.events as Event[], {
      from: Date.parse("2026-03-01T00:00:00Z"),
      to: Date.parse("2026-03-31T00:00:00Z"),
    }).map(shape),
  ).toEqual(rows.map(shape));
});

test("all-day offset endpoints keep their written dates through expansion", () => {
  const master = event({
    starts_at: "2026-12-14T00:00:00+14:00",
    ends_at: "2026-12-15T23:00:00-08:00",
    all_day: true,
    timezone: "UTC",
    rrule: "FREQ=DAILY;COUNT=1",
  });
  const result = expandEvent(
    master,
    "2026-12-15T12:00:00Z",
    "2026-12-15T13:00:00Z",
  );
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({
    starts_at: "2026-12-14",
    ends_at: "2026-12-15",
  });
  expect(expandEvent(master, "2026-12-16", "2026-12-17")).toEqual([]);
});
