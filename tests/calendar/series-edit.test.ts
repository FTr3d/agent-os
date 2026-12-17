/**
 * Series edits (calendar plan Task 8): "this event" files a RECURRENCE-ID
 * exception row on the master's UID without touching the master's
 * recurrence data (the series revision still rolls); "this and future"
 * splits with a new UID and the old-series UNTIL boundary; "this" on an
 * occurrence already excepted is refused as a non-member write; the split
 * preserves existing exception rows by re-pointing the ones at or after the
 * boundary to the tail; invalid rules are refused on save with the failing
 * token; the demo double runs the exact same operations over the shared
 * `shared/calendar/series-edit.ts` algebra.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import {
  createDemoCalendarSurface,
  type DemoCalendarState,
} from "../../src/client/demo-calendar";
import { validateRRule, expandEvent } from "../../shared/calendar/recurrence";
import {
  applySeriesSplit,
  findOccurrence,
  findExceptionSibling,
} from "../../shared/calendar/series-edit";
import type { Event } from "../../shared/types";

let root: string, server: Server, base: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-series-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  // The runner's /tmp churn has raced the recursive removal before
  // (transient ENOTEMPTY right after close); retries make the teardown
  // wait out a straggler write instead of failing the whole file.
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 20,
    retryDelay: 50,
  });
});
async function api(path: string, method = "GET", body?: unknown) {
  const res = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

/** A weekly Monday series in Amsterdam: Mar 9, 16, 23 (+01) → 30, Apr 6 (+02). */
const SERIES = {
  title: "Weekly review",
  starts_at: "2026-03-09T09:00:00+01:00",
  ends_at: "2026-03-09T10:00:00+01:00",
  timezone: "Europe/Amsterdam",
  rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5",
};

const shapeOf = (row: {
  title: string;
  starts_at: string;
  ends_at: string;
  recurrence_id: string | null;
}): string =>
  `${row.title} ${row.starts_at} → ${row.ends_at} ${row.recurrence_id ?? ""}`;

async function seededSeries() {
  const calendar = (await api("/calendars", "POST", { name: "Work" })).data as {
    id: string;
  };
  const master = (
    await api("/events", "POST", { calendar_id: calendar.id, ...SERIES })
  ).data as Event;
  return { calendar, master };
}

const ICS_FEED_LINES = (...rows: string[]) => rows.join("\r\n") + "\r\n";
const FEED_VEVENT = (uid: string, summary: string, rrule: string) =>
  ICS_FEED_LINES(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//test//EN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    "DTSTAMP:20261201T000000Z",
    "DTSTART:20260309T090000Z",
    "DTEND:20260309T100000Z",
    "SUMMARY:" + summary,
    "RRULE:" + rrule,
    "END:VEVENT",
    "END:VCALENDAR",
  );

/** The unit-level Event fixture for direct row-algebra tests. */
const unitBase = {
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
const unitEvent = (overrides: Partial<typeof unitBase>): Event =>
  ({ ...unitBase, ...overrides }) as Event;

test("dense series resolve an exact occurrence beyond the listing cap", () => {
  const master = unitEvent({
    starts_at: "2026-01-01T00:00:00Z",
    ends_at: "2026-01-02T00:00:00Z",
    timezone: "UTC",
    rrule: "FREQ=MINUTELY;COUNT=5000",
  });
  const match = findOccurrence(master, "2026-01-03T01:00:00+01:00");
  expect(match?.starts_at).toBe("2026-01-03T00:00:00Z");
  expect(findOccurrence(master, "2026-01-03T00:00:30Z")).toBeNull();
});

test('"this event" files an exception row on the master\'s UID, suppressing that occurrence', async () => {
  const { master } = await seededSeries();

  const ranged = (await api(
    "/events?from=2026-03-01T00:00:00Z&to=2026-04-30T00:00:00Z",
  )) as { data: Event[] };
  const mar16 = ranged.data.find(
    (row) => row.recurrence_id === "2026-03-16T09:00:00+01:00",
  );
  expect(mar16).toBeTruthy();

  const created = await api(`/events/${master.id}/exception`, "POST", {
    revision: master.revision,
    occurrence: "2026-03-16T09:00:00+01:00",
    title: "Moved review",
    starts_at: "2026-03-16T14:00:00+01:00",
    ends_at: "2026-03-16T15:00:00+01:00",
  });
  expect(created.status).toBe(201);
  const exception = created.data as Event;
  expect(exception.uid).toBe(master.uid);
  expect(exception.id).not.toBe(master.id);
  expect(exception.recurrence_id).toBe("2026-03-16T09:00:00+01:00");
  expect(exception.starts_at).toBe("2026-03-16T14:00:00+01:00");
  expect(exception.title).toBe("Moved review");
  expect(exception.rrule).toBe(null);
  expect(exception.revision).toBe(1);
  // The master's rule is untouched; the series itself changed, so its
  // revision rolled for the next write's revision check.
  const refreshed = (await api(`/events/${master.id}`)).data as Event;
  expect(refreshed.rrule).toBe(SERIES.rrule);
  expect(refreshed.revision).toBe(2);

  const listed = (await api(
    "/events?from=2026-03-01T00:00:00Z&to=2026-04-30T00:00:00Z",
  )) as { data: Event[] };
  expect(listed.data.map(shapeOf)).toEqual([
    "Weekly review 2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00 2026-03-09T09:00:00+01:00",
    "Moved review 2026-03-16T14:00:00+01:00 → 2026-03-16T15:00:00+01:00 2026-03-16T09:00:00+01:00",
    "Weekly review 2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00 2026-03-23T09:00:00+01:00",
    "Weekly review 2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00 2026-03-30T09:00:00+02:00",
    "Weekly review 2026-04-06T09:00:00+02:00 → 2026-04-06T10:00:00+02:00 2026-04-06T09:00:00+02:00",
  ]);
});

test("an exception outside the series, a stale revision and a plain event are refused", async () => {
  const { master, calendar } = await seededSeries();

  const ghost = await api(`/events/${master.id}/exception`, "POST", {
    revision: master.revision,
    occurrence: "2026-03-18T09:00:00+01:00",
  });
  expect(ghost.status).toBe(400);
  expect((ghost.data as { error: string }).error).toContain(
    "occurrence is not part of this series",
  );

  const missing = await api(`/events/${master.id}/exception`, "POST", {
    revision: master.revision,
  });
  expect(missing.status).toBe(400);

  const stale = await api(`/events/${master.id}/exception`, "POST", {
    revision: 999,
    occurrence: "2026-03-16T09:00:00+01:00",
  });
  expect(stale.status).toBe(409);
  expect((stale.data as { code: string }).code).toBe("event-changed");

  const single = (
    await api("/events", "POST", {
      calendar_id: calendar.id,
      title: "One-off",
      starts_at: "2026-03-20T09:00:00+01:00",
      ends_at: "2026-03-20T10:00:00+01:00",
      timezone: "Europe/Amsterdam",
    })
  ).data as Event;
  const plain = await api(`/events/${single.id}/exception`, "POST", {
    revision: single.revision,
    occurrence: "2026-03-20T09:00:00+01:00",
  });
  expect(plain.status).toBe(400);
  expect((plain.data as { error: string }).error).toContain(
    "not part of a recurring series",
  );
});

test("saving an invalid recurrence rule answers 400 with the failing token", async () => {
  const { calendar, master } = await seededSeries();

  const badCreate = await api("/events", "POST", {
    calendar_id: calendar.id,
    title: "Broken rule",
    starts_at: "2026-03-20T09:00:00+01:00",
    ends_at: "2026-03-20T10:00:00+01:00",
    timezone: "Europe/Amsterdam",
    rrule: "FREQ=WEEKLY;BYDAY=XY",
  });
  expect(badCreate.status).toBe(400);
  expect((badCreate.data as { error: string }).error).toContain("BYDAY");

  // The demo double refuses the same way (same engine, same message).
  let state: DemoCalendarState = { calendars: [], events: [], tasks: [] };
  const demo = createDemoCalendarSurface<DemoCalendarState>({
    readState: () => state,
    writeState: (next) => {
      state = next;
    },
    fail: (status, message) => {
      throw new Error(`${status} ${message}`);
    },
    newId: () => "demo-id",
    stamp: () => "2026-03-01T00:00:00Z",
  });
  await demo.createCalendar({ name: "Work" } as never);
  await expect(
    demo.createEvent({
      calendar_id: (state.calendars as { id: string }[])[0].id,
      title: "Broken rule",
      starts_at: "2026-03-20T09:00:00+01:00",
      ends_at: "2026-03-20T10:00:00+01:00",
      timezone: "Europe/Amsterdam",
      rrule: "FREQ=WEEKLY;BYDAY=XY",
    } as never),
  ).rejects.toThrow(/BYDAY/);

  // "all" (the ordinary master patch) validates the merged rule too.
  const staleRule = await api(`/events/${master.id}`, "PATCH", {
    revision: master.revision,
    rrule: "FREQ=WEEKLY;COUNT=2;UNTIL=20260401T000000Z",
  });
  expect(staleRule.status).toBe(400);
  expect((staleRule.data as { error: string }).error).toContain("COUNT");
  // A legal rule lands through the same path.
  const all = await api(`/events/${master.id}`, "PATCH", {
    revision: master.revision,
    rrule: "FREQ=WEEKLY;BYDAY=MO,TU;COUNT=5",
  });
  expect(all.status).toBe(200);
  expect((all.data as Event).rrule).toBe("FREQ=WEEKLY;BYDAY=MO,TU;COUNT=5");
  expect(validateRRule((all.data as Event).rrule, all.data as Event).ok).toBe(
    true,
  );
});

test('"this and future" splits with a new UID and the old-series UNTIL boundary', async () => {
  const { calendar, master } = await seededSeries();
  // One earlier exception, filed before the split (it must survive it on
  // the head side) and one at Mar 30 (it must ride the tail's UID).
  await api(`/events/${master.id}/exception`, "POST", {
    revision: master.revision,
    occurrence: "2026-03-16T09:00:00+01:00",
    title: "Moved review",
  });
  const afterException = (await api(`/events/${master.id}`)).data as Event;
  await api(`/events/${master.id}/exception`, "POST", {
    revision: afterException.revision,
    occurrence: "2026-03-30T09:00:00+02:00",
    title: "Moved twice",
  });
  const beforeSplit = (await api(`/events/${master.id}`)).data as Event;
  expect(beforeSplit.revision).toBe(3);

  const split = await api(`/events/${master.id}/split`, "POST", {
    revision: beforeSplit.revision,
    occurrence: "2026-03-23T09:00:00+01:00",
    title: "Late review",
  });
  expect(split.status).toBe(200);
  const { head, tail } = split.data as { head: Event; tail: Event };
  // The head keeps the id and shape, closes with the boundary UNTIL…
  expect(head.id).toBe(master.id);
  expect(head.starts_at).toBe(master.starts_at);
  expect(head.rrule).toBe("FREQ=WEEKLY;UNTIL=20260323T075959Z;BYDAY=MO");
  expect(head.revision).toBe(beforeSplit.revision + 1);
  // …and the tail is a NEW series: new id, new UID, remaining COUNT.
  expect(tail.id).not.toBe(head.id);
  expect(tail.uid).not.toBe(head.uid);
  expect(tail.rrule).toBe("FREQ=WEEKLY;COUNT=3;BYDAY=MO");
  expect(tail.starts_at).toBe("2026-03-23T09:00:00+01:00");
  expect(tail.title).toBe("Late review");
  expect(tail.recurrence_id).toBe(null);
  expect(tail.revision).toBe(1);
  expect(
    validateRRule(tail.rrule as string, tail).ok &&
      validateRRule(head.rrule as string, head).ok,
  ).toBe(true);

  // Exception rows ride the side that still holds their occurrences:
  // Mar 16 stays with the head's UID, Mar 30 is re-pointed to the tail's.
  const rows = ((await api("/events")).data as Event[]).filter(
    (row) => row.calendar_id === calendar.id,
  );
  const mar16 = rows.find((row) => row.title === "Moved review");
  const mar30 = rows.find((row) => row.title === "Moved twice");
  expect(mar16?.uid).toBe(head.uid);
  expect(mar30?.uid).toBe(tail.uid);

  // The listed sequence across the boundary reads: head instances, the
  // moved Mar 16 replacement, tail instances from the anchor, the Mar 30
  // exception suppressing the tail's own Mar 30 instance.
  const listed = (await api(
    "/events?from=2026-03-01T00:00:00Z&to=2026-04-30T00:00:00Z",
  )) as { data: Event[] };
  expect(listed.data.map(shapeOf)).toEqual([
    "Weekly review 2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00 2026-03-09T09:00:00+01:00",
    "Moved review 2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00 2026-03-16T09:00:00+01:00",
    "Late review 2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00 2026-03-23T09:00:00+01:00",
    "Moved twice 2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00 2026-03-30T09:00:00+02:00",
    "Late review 2026-04-06T09:00:00+02:00 → 2026-04-06T10:00:00+02:00 2026-04-06T09:00:00+02:00",
  ]);
});

test("split refuses a stale revision, a point beyond the series and a rule-less row", async () => {
  const { master, calendar } = await seededSeries();

  const stale = await api(`/events/${master.id}/split`, "POST", {
    revision: 999,
    occurrence: "2026-03-23T09:00:00+01:00",
  });
  expect(stale.status).toBe(409);
  expect((stale.data as { code: string }).code).toBe("event-changed");

  const beyond = await api(`/events/${master.id}/split`, "POST", {
    revision: master.revision,
    occurrence: "2027-06-01T09:00:00+02:00",
  });
  expect(beyond.status).toBe(400);
  expect((beyond.data as { error: string }).error).toContain(
    "not part of the series",
  );

  const garbage = await api(`/events/${master.id}/split`, "POST", {
    revision: master.revision,
    occurrence: "not-a-date",
  });
  expect(garbage.status).toBe(400);

  // An additions-only row (rrule null, rdates set) cannot split.
  const additions = (
    await api("/events", "POST", {
      calendar_id: calendar.id,
      title: "Ad hoc",
      starts_at: "2026-03-13T09:00:00+01:00",
      ends_at: "2026-03-13T10:00:00+01:00",
      timezone: "Europe/Amsterdam",
      rdates: ["2026-03-13T09:00:00+01:00", "2026-03-20T09:00:00+01:00"],
    })
  ).data as Event;
  const noRule = await api(`/events/${additions.id}/split`, "POST", {
    revision: additions.revision,
    occurrence: "2026-03-20T09:00:00+01:00",
  });
  expect(noRule.status).toBe(400);
  expect((noRule.data as { error: string }).error).toContain(
    "no recurrence rule to split",
  );
  // …but "this event" still works on it.
  const except = await api(`/events/${additions.id}/exception`, "POST", {
    revision: additions.revision,
    occurrence: "2026-03-20T09:00:00+01:00",
    title: "Ad hoc moved",
  });
  expect(except.status).toBe(201);
  expect((except.data as Event).recurrence_id).toBe(
    "2026-03-20T09:00:00+01:00",
  );
});

test("an all-day series splits on dates and keeps date-identity exceptions", async () => {
  const { calendar, master } = await seededSeries();
  await api(`/events/${master.id}`, "PATCH", {
    revision: master.revision,
    all_day: true,
    starts_at: "2026-03-09",
    ends_at: "2026-03-09",
    rrule: "FREQ=DAILY;COUNT=4",
  });
  const fresh = (await api(`/events/${master.id}`)).data as Event;
  await api(`/events/${master.id}/exception`, "POST", {
    revision: fresh.revision,
    occurrence: "2026-03-11",
    title: "Skipped",
  });
  const ready = (await api(`/events/${master.id}`)).data as Event;
  const split = await api(`/events/${master.id}/split`, "POST", {
    revision: ready.revision,
    occurrence: "2026-03-12",
    title: "Tail",
  });
  expect(split.status).toBe(200);
  const { head, tail } = split.data as { head: Event; tail: Event };
  // The head closes one DAY before the anchor; the tail's COUNT is what
  // remains (Mar 12 only): three rule instances were before the split.
  expect(head.rrule).toBe("FREQ=DAILY;UNTIL=20260311");
  expect(tail.rrule).toBe("FREQ=DAILY;COUNT=1");
  expect(tail.uid).not.toBe(head.uid);
  // The date-identity exception (Mar 11) stays with the head — before the
  // boundary — and still suppresses the head's own Mar 11 instance.
  const rows = ((await api("/events")).data as Event[]).filter(
    (row) => row.calendar_id === calendar.id,
  );
  const skipped = rows.find((row) => row.title === "Skipped");
  expect(skipped?.uid).toBe(head.uid);
  expect(skipped?.recurrence_id).toBe("2026-03-11");
  const listed = (await api(
    "/events?from=2026-03-01T00:00:00Z&to=2026-04-01T00:00:00Z",
  )) as { data: Event[] };
  expect(listed.data.map(shapeOf)).toEqual([
    "Weekly review 2026-03-09 → 2026-03-09 2026-03-09",
    "Weekly review 2026-03-10 → 2026-03-10 2026-03-10",
    "Skipped 2026-03-11 → 2026-03-11 2026-03-11",
    "Tail 2026-03-12 → 2026-03-12 2026-03-12",
  ]);
});

test("an all-day split normalizes a datetime stop into the engine's date domain", async () => {
  // Finding 3 (round 2, case B): for an all-day series the ENGINE reduces
  // a datetime split point to its event-zone DATE; the exception routing
  // must use the SAME domain, or the Mar 11 replacement stays on the head
  // while the tail emits its own Mar 11 — one replacement, two rows.
  const { calendar, master } = await seededSeries();
  await api(`/events/${master.id}`, "PATCH", {
    revision: master.revision,
    all_day: true,
    starts_at: "2026-03-09",
    ends_at: "2026-03-09",
    rrule: "FREQ=DAILY;COUNT=4",
  });
  const fresh = (await api(`/events/${master.id}`)).data as Event;
  await api(`/events/${master.id}/exception`, "POST", {
    revision: fresh.revision,
    occurrence: "2026-03-11",
    title: "Skipped",
  });
  const ready = (await api(`/events/${master.id}`)).data as Event;
  const split = await api(`/events/${master.id}/split`, "POST", {
    revision: ready.revision,
    occurrence: "2026-03-11T00:00:00Z", // an explicit datetime token
    title: "Tail",
  });
  expect(split.status).toBe(200);
  const { head, tail } = split.data as { head: Event; tail: Event };
  // The engine's boundary: the head closes the day before Mar 11, the
  // tail carries Mar 11 and Mar 12.
  expect(head.rrule).toBe("FREQ=DAILY;UNTIL=20260310");
  expect(tail.rrule).toBe("FREQ=DAILY;COUNT=2");
  expect(tail.starts_at).toBe("2026-03-11");
  // The replacement follows the side owning March 11 — the tail.
  const rows = ((await api("/events")).data as Event[]).filter(
    (row) => row.calendar_id === calendar.id,
  );
  const skipped = rows.find((row) => row.title === "Skipped");
  expect(skipped?.uid).toBe(tail.uid);
  expect(skipped?.recurrence_id).toBe("2026-03-11");
  // One listing row per member, no duplicate March 11.
  const listed = (await api(
    "/events?from=2026-03-01T00:00:00Z&to=2026-04-01T00:00:00Z",
  )) as { data: Event[] };
  expect(listed.data.map(shapeOf)).toEqual([
    "Weekly review 2026-03-09 → 2026-03-09 2026-03-09",
    "Weekly review 2026-03-10 → 2026-03-10 2026-03-10",
    "Skipped 2026-03-11 → 2026-03-11 2026-03-11",
    "Tail 2026-03-12 → 2026-03-12 2026-03-12",
  ]);
  // Demo parity: the same datetime stop routes the replacement to the
  // tail on both UIDs, with identical rules and starts.
  let counter = 0;
  let state: DemoCalendarState = { calendars: [], events: [], tasks: [] };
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
  state.calendars = [
    {
      id: "cal-1",
      name: "Work",
      color: "#34d399",
      kind: "local",
      revision: 1,
      read_only: false,
      settings: { deadlinePosition: "end", deadlineMinutes: 30 },
    },
  ];
  const demoMaster = unitEvent({
    id: "master-1",
    uid: "series-b",
    calendar_id: "cal-1",
    title: "Weekly review",
    all_day: true,
    starts_at: "2026-03-09",
    ends_at: "2026-03-09",
    rrule: "FREQ=DAILY;COUNT=4",
  });
  state.events = [demoMaster];
  state.tasks = [];
  const demoReady = await demo.getEvent("master-1");
  await demo.createException(demoReady, {
    occurrence: "2026-03-11",
    title: "Skipped",
  });
  const demoStale = await demo.getEvent("master-1");
  const demoSplit = await demo.splitSeries(demoStale, {
    occurrence: "2026-03-11T00:00:00Z",
    title: "Tail",
  });
  expect(demoSplit.tail.rrule).toBe(tail.rrule);
  expect(demoSplit.head.rrule).toBe(head.rrule);
  expect(demoSplit.tail.starts_at).toBe("2026-03-11");
  const demoSkipped = (state.events ?? []).find(
    (row) => row.title === "Skipped",
  );
  expect(demoSkipped?.uid).toBe(demoSplit.tail.uid);
  expect(demoSkipped?.recurrence_id).toBe("2026-03-11");
});

test("imported (read-only) calendars refuse exception and split writes", async () => {
  const imported = (
    await api("/calendars/import", "POST", {
      name: "Feed",
      content:
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//test//EN\r\nBEGIN:VEVENT\r\nUID:feed-1\r\nDTSTAMP:20261201T000000Z\r\nDTSTART:20260309T090000Z\r\nDTEND:20260309T100000Z\r\nSUMMARY:Feed series\r\nRRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
    })
  ).data as { calendar: { id: string } };
  const feedMaster = ((await api("/events")).data as Event[]).find(
    (row) => row.calendar_id === imported.calendar.id && row.rrule,
  );
  expect(feedMaster).toBeTruthy();
  const exception = await api(`/events/${feedMaster?.id}/exception`, "POST", {
    revision: feedMaster?.revision,
    occurrence: "2026-03-16T09:00:00Z",
  });
  expect(exception.status).toBe(409);
  const split = await api(`/events/${feedMaster?.id}/split`, "POST", {
    revision: feedMaster?.revision,
    occurrence: "2026-03-16T09:00:00Z",
  });
  expect(split.status).toBe(409);
});

test("the import seam stores wire-verbatim rules and re-imports refresh them", async () => {
  // Finding 10: strict counters (imported=1/skipped=0), the exact stored
  // rule, and a re-import of the same UID that lands through the
  // allowRemote seam (finding 6) — verified in both adapters with parity.
  const initial = FEED_VEVENT("refresh-1", "Original", "FREQ=DAILY;COUNT=5");
  const renamed = FEED_VEVENT(
    "refresh-1",
    "Renamed",
    "FREQ=MONTHLY;BYDAY=6MO", // the expansion library refuses this rule
  );
  const third = FEED_VEVENT(
    "refresh-1",
    "Guarded again",
    "FREQ=DAILY;BYMONTHDAY=-1", // validateRRule refuses this one pre-iterator
  );

  const server = async (
    body: Record<string, string>,
  ): Promise<{ imported: number; updated: number; skipped: number }> => {
    const res = await api("/calendars/import", "POST", {
      name: "Refresh feed",
      content: body.content,
    });
    expect(res.status).toBe(200);
    const data = res.data as {
      imported: number;
      updated: number;
      skipped: number;
    };
    return {
      imported: data.imported,
      updated: data.updated,
      skipped: data.skipped,
    };
  };
  expect(await server({ content: initial })).toEqual({
    imported: 1,
    updated: 0,
    skipped: 0,
  });
  const storedBefore = ((await api("/events")).data as Event[]).find(
    (row) => row.uid === "refresh-1",
  );
  expect(storedBefore?.title).toBe("Original");
  expect(storedBefore?.rrule).toBe("FREQ=DAILY;COUNT=5");
  const firstUpdate = await server({ content: renamed });
  expect(firstUpdate.updated).toBe(1);
  expect(firstUpdate.skipped).toBe(0);
  const storedAfter = ((await api("/events")).data as Event[]).find(
    (row) => row.uid === "refresh-1",
  );
  expect(storedAfter?.title).toBe("Renamed");
  expect(storedAfter?.rrule).toBe("FREQ=MONTHLY;BYDAY=6MO");
  const secondUpdate = await server({ content: third });
  expect(secondUpdate.updated).toBe(1);
  expect(secondUpdate.skipped).toBe(0);
  const serverRow = ((await api("/events")).data as Event[]).find(
    (row) => row.uid === "refresh-1",
  );
  expect(serverRow?.title).toBe("Guarded again");
  expect(serverRow?.rrule).toBe("FREQ=DAILY;BYMONTHDAY=-1");

  // Demo parity: the same three imports over the same state shape agree
  // counter for counter, and the stored rows match the server's.
  let counter = 0;
  let state: DemoCalendarState = { calendars: [], events: [], tasks: [] };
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
  expect(
    await demo.importCalendar({ name: "Refresh feed", content: initial }),
  ).toEqual(expect.objectContaining({ imported: 1, updated: 0, skipped: 0 }));
  expect(
    (state.events ?? []).every((row) => row.rrule === "FREQ=DAILY;COUNT=5"),
  ).toBe(true);
  const demoFirst = await demo.importCalendar({
    name: "Refresh feed",
    content: renamed,
  });
  expect(demoFirst.updated).toBe(1);
  expect(demoFirst.skipped).toBe(0);
  const demoSecond = await demo.importCalendar({
    name: "Refresh feed",
    content: third,
  });
  expect(demoSecond.updated).toBe(1);
  expect(demoSecond.skipped).toBe(0);
  const pick = (row: Event) => ({
    uid: row.uid,
    title: row.title,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    all_day: row.all_day,
    timezone: row.timezone,
    rrule: row.rrule,
    exdates: row.exdates,
    rdates: row.rdates,
    recurrence_id: row.recurrence_id,
    status: row.status,
    type: row.type,
    source: row.source,
    revision: row.revision,
    task_id: row.task_id,
    note_path: row.note_path,
  });
  const demoRow = (state.events ?? []).find((row) => row.uid === "refresh-1");
  expect(demoRow ? pick(demoRow) : null).toEqual(
    serverRow ? pick(serverRow) : null,
  );
});

test("one identity carries exactly one replacement, equivalent tokens included", async () => {
  // Finding 2: a duplicate exception — with the exact token or an
  // equivalent offset serialization of the same instant — is refused once
  // the sibling exists, with a single replacement left behind.
  const { master } = await seededSeries();
  await api(`/events/${master.id}/exception`, "POST", {
    revision: master.revision,
    occurrence: "2026-03-16T09:00:00+01:00",
    title: "Moved review",
  });
  const afterFirst = (await api(`/events/${master.id}`)).data as Event;

  const repeat = await api(`/events/${master.id}/exception`, "POST", {
    revision: afterFirst.revision,
    occurrence: "2026-03-16T09:00:00+01:00",
  });
  expect(repeat.status).toBe(409);
  const equivalent = await api(`/events/${master.id}/exception`, "POST", {
    revision: afterFirst.revision,
    occurrence: "2026-03-16T08:00:00Z",
  });
  expect(equivalent.status).toBe(409);
  const rows = ((await api("/events")).data as Event[]).filter(
    (row) => row.uid === master.uid,
  );
  expect(rows.filter((row) => row.recurrence_id !== null)).toHaveLength(1);
  expect(rows.find((row) => row.recurrence_id !== null)?.title).toBe(
    "Moved review",
  );
  // The demo double refuses identically.
  let counter = 0;
  let state: DemoCalendarState = { calendars: [], events: [], tasks: [] };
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
  const demoMaster: Event = {
    ...unitEvent({
      id: "master-1",
      uid: "series-a",
      rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5",
      calendar_id: "cal-1",
    }),
  };
  state.calendars = [
    {
      id: "cal-1",
      name: "Work",
      color: "#34d399",
      kind: "local",
      revision: 1,
      read_only: false,
      settings: { deadlinePosition: "end", deadlineMinutes: 30 },
    },
  ];
  state.events = [demoMaster];
  state.tasks = [];
  const fresh = await demo.getEvent("master-1");
  await demo.createException(fresh, {
    occurrence: "2026-03-16T09:00:00+01:00",
    title: "Moved review",
  });
  const reloaded = await demo.getEvent("master-1");
  await expect(
    demo.createException(reloaded, {
      occurrence: "2026-03-16T08:00:00Z",
    }),
  ).rejects.toThrow("already has a replacement");
  expect(
    (state.events ?? []).filter(
      (row) => row.uid === "series-a" && row.recurrence_id !== null,
    ),
  ).toHaveLength(1);
});

test("an RDATE-boundary split re-points the addition's replacement to the tail", async () => {
  // Finding 3, case (a): the Monday rule plus a Wednesday Mar 18 addition
  // whose occurrence is already excepted; the split at Mar 18 must ride
  // the replacement onto the tail — the side that now holds the addition —
  // leaving no duplicate or gap on either UID.
  const { calendar, master } = await seededSeries();
  await api(`/events/${master.id}`, "PATCH", {
    revision: master.revision,
    rdates: ["2026-03-18T09:00:00+01:00"],
  });
  const withAddition = (await api(`/events/${master.id}`)).data as Event;
  await api(`/events/${master.id}/exception`, "POST", {
    revision: withAddition.revision,
    occurrence: "2026-03-18T09:00:00+01:00",
    title: "Wed moved",
  });
  const beforeSplit = (await api(`/events/${master.id}`)).data as Event;
  const split = await api(`/events/${master.id}/split`, "POST", {
    revision: beforeSplit.revision,
    occurrence: "2026-03-18T09:00:00+01:00",
    title: "Tail",
  });
  expect(split.status).toBe(200);
  const { head, tail } = split.data as { head: Event; tail: Event };
  // The engine's additions partition: Mar 18 rides the tail as its rdate.
  expect(tail.rdates).toContain("2026-03-18T09:00:00+01:00");
  expect(head.rdates).toEqual([]);
  // The boundary replacement moved to the tail's UID (identity = stop).
  const rows = ((await api("/events")).data as Event[]).filter(
    (row) => row.calendar_id === calendar.id,
  );
  expect(rows.find((row) => row.title === "Wed moved")?.uid).toBe(tail.uid);
  // The full ordered sequence across the boundary — no duplicate, no gap.
  const listed = (await api(
    "/events?from=2026-03-01T00:00:00Z&to=2026-04-30T00:00:00Z",
  )) as { data: Event[] };
  expect(listed.data.map(shapeOf)).toEqual([
    "Weekly review 2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00 2026-03-09T09:00:00+01:00",
    "Weekly review 2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00 2026-03-16T09:00:00+01:00",
    "Wed moved 2026-03-18T09:00:00+01:00 → 2026-03-18T10:00:00+01:00 2026-03-18T09:00:00+01:00",
    "Tail 2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00 2026-03-23T09:00:00+01:00",
    "Tail 2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00 2026-03-30T09:00:00+02:00",
    "Tail 2026-04-06T09:00:00+02:00 → 2026-04-06T10:00:00+02:00 2026-04-06T09:00:00+02:00",
  ]);
});

test("a moved-tail split that would orphan its boundary replacement is refused", async () => {
  // Finding 3 (round 2, case A): moving the tail's start re-anchors the
  // tail's rule — the March 23 replacement (and the boundary instance
  // itself, when nothing replaces it) would suppress nothing and the split
  // would surface one extra event. The operation is refused with 400
  // `split-move-unsupported` and NO mutation, on both adapters.
  const { calendar, master } = await seededSeries();
  const filed = await api(`/events/${master.id}/exception`, "POST", {
    revision: master.revision,
    occurrence: "2026-03-23T09:00:00+01:00",
    title: "Moved once",
  });
  expect(filed.status).toBe(201);
  const rowsBefore = ((await api("/events")).data as Event[]).filter(
    (row) => row.calendar_id === calendar.id,
  );
  const beforeSplit = (await api(`/events/${master.id}`)).data as Event;
  const refused = await api(`/events/${master.id}/split`, "POST", {
    revision: beforeSplit.revision,
    occurrence: "2026-03-23T09:00:00+01:00",
    title: "Tail moved",
    starts_at: "2026-03-30T09:00:00+02:00",
    ends_at: "2026-03-30T10:00:00+02:00",
  });
  expect(refused.status).toBe(400);
  expect((refused.data as { code?: string }).code).toBe(
    "split-move-unsupported",
  );
  expect((refused.data as { error?: string }).error).toContain(
    "2026-03-23T09:00:00+01:00",
  );
  // The stored rows are untouched: the replacement still rides the
  // original series and the listing is the pre-split one.
  expect(
    ((await api("/events")).data as Event[]).filter(
      (row) => row.calendar_id === calendar.id,
    ),
  ).toEqual(rowsBefore);
  expect(rowsBefore.find((row) => row.title === "Moved once")?.uid).toBe(
    beforeSplit.uid,
  );
  // The same refusal without a replacement — the March 23 instance would
  // simply vanish from the re-anchored tail.
  const { master: bareMaster } = await seededSeries();
  const refusedBare = await api(`/events/${bareMaster.id}/split`, "POST", {
    revision: bareMaster.revision,
    occurrence: "2026-03-23T09:00:00+01:00",
    title: "Tail moved",
    starts_at: "2026-03-30T09:00:00+02:00",
    ends_at: "2026-03-30T10:00:00+02:00",
  });
  expect(refusedBare.status).toBe(400);
  expect((refusedBare.data as { code?: string }).code).toBe(
    "split-move-unsupported",
  );
  // Demo parity for the refusal.
  let counter = 0;
  let state: DemoCalendarState = { calendars: [], events: [], tasks: [] };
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
  state.calendars = [
    {
      id: "cal-1",
      name: "Work",
      color: "#34d399",
      kind: "local",
      revision: 1,
      read_only: false,
      settings: { deadlinePosition: "end", deadlineMinutes: 30 },
    },
  ];
  state.events = [
    unitEvent({
      id: "master-1",
      uid: "series-a",
      calendar_id: "cal-1",
      rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5",
    }),
  ];
  state.tasks = [];
  const fresh = await demo.getEvent("master-1");
  await demo.createException(fresh, {
    occurrence: "2026-03-23T09:00:00+01:00",
    title: "Moved once",
  });
  const reloaded = await demo.getEvent("master-1");
  await expect(
    demo.splitSeries(reloaded, {
      occurrence: "2026-03-23T09:00:00+01:00",
      title: "Tail moved",
      starts_at: "2026-03-30T09:00:00+02:00",
      ends_at: "2026-03-30T10:00:00+02:00",
    }),
  ).rejects.toThrow(/2026-03-23T09:00:00\+01:00/);
  // One replacement row, still on the original series UID.
  const demoRows = state.events ?? [];
  expect(demoRows.find((row) => row.title === "Moved once")).toBeTruthy();
  expect(demoRows.find((row) => row.title === "Moved once")?.uid).toBe(
    "series-a",
  );
});

test("a backward-moved tail start is refused without mutation on both adapters", async () => {
  // Finding 3 (round 3, case A): the forward move was refused in round 2;
  // the reversed move is just as corrupting — a tail anchored Mar 16
  // duplicates Mar 16 on both UIDs and silently drops the Apr 6 instance.
  // Identity remapping is deferred, so ANY genuinely moved tail DTSTART is
  // refused with no mutation; persisted rows and the ranged listing must
  // be byte-identical afterwards.
  const { calendar, master } = await seededSeries();
  const rowsBefore = ((await api("/events")).data as Event[]).filter(
    (row) => row.calendar_id === calendar.id,
  );
  const listedBefore = (await api(
    "/events?from=2026-03-01T00:00:00Z&to=2026-05-10T00:00:00Z",
  )) as { data: Event[] };
  expect(listedBefore.data.map(shapeOf)).toEqual([
    "Weekly review 2026-03-09T09:00:00+01:00 → 2026-03-09T10:00:00+01:00 2026-03-09T09:00:00+01:00",
    "Weekly review 2026-03-16T09:00:00+01:00 → 2026-03-16T10:00:00+01:00 2026-03-16T09:00:00+01:00",
    "Weekly review 2026-03-23T09:00:00+01:00 → 2026-03-23T10:00:00+01:00 2026-03-23T09:00:00+01:00",
    "Weekly review 2026-03-30T09:00:00+02:00 → 2026-03-30T10:00:00+02:00 2026-03-30T09:00:00+02:00",
    "Weekly review 2026-04-06T09:00:00+02:00 → 2026-04-06T10:00:00+02:00 2026-04-06T09:00:00+02:00",
  ]);
  const refused = await api(`/events/${master.id}/split`, "POST", {
    revision: master.revision,
    occurrence: "2026-03-23T09:00:00+01:00",
    title: "Tail moved",
    starts_at: "2026-03-16T09:00:00+01:00",
    ends_at: "2026-03-16T10:00:00+01:00",
  });
  expect(refused.status).toBe(400);
  expect((refused.data as { code?: string }).code).toBe(
    "split-move-unsupported",
  );
  expect((refused.data as { error?: string }).error).toContain(
    "2026-03-23T09:00:00+01:00",
  );
  // Persisted rows and the ranged listing are untouched.
  expect(
    ((await api("/events")).data as Event[]).filter(
      (row) => row.calendar_id === calendar.id,
    ),
  ).toEqual(rowsBefore);
  const listedAfter = (await api(
    "/events?from=2026-03-01T00:00:00Z&to=2026-05-10T00:00:00Z",
  )) as { data: Event[] };
  expect(listedAfter.data.map(shapeOf)).toEqual(listedBefore.data.map(shapeOf));
  // Demo parity: the same backwards move rejects with the boundary in the
  // message and the stored rows unchanged.
  let counter = 0;
  let state: DemoCalendarState = { calendars: [], events: [], tasks: [] };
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
  state.calendars = [
    {
      id: "cal-1",
      name: "Work",
      color: "#34d399",
      kind: "local",
      revision: 1,
      read_only: false,
      settings: { deadlinePosition: "end", deadlineMinutes: 30 },
    },
  ];
  state.events = [
    unitEvent({
      id: "master-1",
      uid: "series-a",
      calendar_id: "cal-1",
      rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5",
    }),
  ];
  state.tasks = [];
  const fresh = await demo.getEvent("master-1");
  await expect(
    demo.splitSeries(fresh, {
      occurrence: "2026-03-23T09:00:00+01:00",
      title: "Tail moved",
      starts_at: "2026-03-16T09:00:00+01:00",
      ends_at: "2026-03-16T10:00:00+01:00",
    }),
  ).rejects.toThrow(/2026-03-23T09:00:00\+01:00/);
  expect(state.events ?? []).toEqual([
    unitEvent({
      id: "master-1",
      uid: "series-a",
      calendar_id: "cal-1",
      rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5",
    }),
  ]);
});

test("an equivalent-instant split with a distant replacement splits normally", async () => {
  // N1 (round 3): `starts_at` that merely differs textually from the
  // engine's anchor serialization (ISO milliseconds vs the engine's own
  // `Z` form) is the SAME instant — not a moved start — and the split
  // must succeed even with a replacement far beyond any expansion budget:
  // day 500 of a daily COUNT=1000 series, split at its first occurrence.
  const calendar = (await api("/calendars", "POST", { name: "Long" })).data as {
    id: string;
  };
  // Day 500: March 9 + 499 days, in the engine's canonical UTC form (the
  // stored row normalizes tokens to it).
  const dayKey = new Date(Date.parse("2026-03-09T09:00:00Z") + 499 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const day500 = `${dayKey}T09:00:00Z`;
  const master = (
    await api("/events", "POST", {
      calendar_id: calendar.id,
      title: "Daily long",
      starts_at: "2026-03-09T09:00:00Z",
      ends_at: "2026-03-09T10:00:00Z",
      timezone: "UTC",
      rrule: "FREQ=DAILY;COUNT=1000",
    })
  ).data as Event;
  const excepted = await api(`/events/${master.id}/exception`, "POST", {
    revision: master.revision,
    occurrence: day500,
    title: "Day 500 kept",
  });
  expect(excepted.status).toBe(201);
  const ready = (await api(`/events/${master.id}`)).data as Event;
  const split = await api(`/events/${master.id}/split`, "POST", {
    revision: ready.revision,
    occurrence: "2026-03-09T09:00:00Z", // the FIRST occurrence
    title: "Tail",
    starts_at: "2026-03-09T09:00:00.000Z", // the UI's serialization
    ends_at: "2026-03-09T10:00:00.000Z",
  });
  expect(split.status).toBe(200);
  const { head, tail } = split.data as { head: Event; tail: Event };
  // Split at the first instance: an (empty) head, the full COUNT behind.
  expect(head.rrule).toBe("FREQ=DAILY;UNTIL=20260309T085959Z");
  expect(tail.rrule).toBe("FREQ=DAILY;COUNT=1000");
  expect(tail.starts_at).toBe("2026-03-09T09:00:00.000Z");
  expect(tail.uid).not.toBe(head.uid);
  // The day-500 replacement still owns its identity — on the tail, exactly once.
  const rows = ((await api("/events")).data as Event[]).filter(
    (row) => row.calendar_id === master.calendar_id,
  );
  const kept = rows.find((row) => row.title === "Day 500 kept");
  expect(kept?.uid).toBe(tail.uid);
  expect(kept?.recurrence_id).toBe(day500);
  expect(rows.filter((row) => row.recurrence_id === day500)).toHaveLength(1);
  const listed = (await api(
    `/events?from=${dayKey}T00:00:00Z&to=${dayKey}T23:00:00Z`,
  )) as { data: Event[] };
  expect(listed.data.map(shapeOf)).toEqual([
    `Day 500 kept ${day500} → ${dayKey}T10:00:00Z ${day500}`,
  ]);
});

test("a dense series splits with a distant replacement and no cap-induced refusal", async () => {
  // N1 (round 3): the coverage scan is gone; a dense HOURLY series with a
  // replacement well past any expansion budget splits normally when the
  // start is not genuinely moved — the equivalent-instant serialization
  // again.
  const calendar = (await api("/calendars", "POST", { name: "Dense" }))
    .data as { id: string };
  // Hour 1500: March 9 09:00 + 1500 hours, in the engine's canonical UTC form.
  const hourKey = new Date(
    Date.parse("2026-03-09T09:00:00Z") + 1500 * 3_600_000,
  )
    .toISOString()
    .slice(0, 10);
  const hour1500 = `${hourKey}T21:00:00Z`;
  const hourEnd = `${hourKey}T21:30:00Z`;
  const master = (
    await api("/events", "POST", {
      calendar_id: calendar.id,
      title: "Hourly dense",
      starts_at: "2026-03-09T09:00:00Z",
      ends_at: "2026-03-09T09:30:00Z",
      timezone: "UTC",
      rrule: "FREQ=HOURLY;COUNT=2000",
    })
  ).data as Event;
  const excepted = await api(`/events/${master.id}/exception`, "POST", {
    revision: master.revision,
    occurrence: hour1500,
    title: "Hour 1500 kept",
  });
  expect(excepted.status).toBe(201);
  const ready = (await api(`/events/${master.id}`)).data as Event;
  const split = await api(`/events/${master.id}/split`, "POST", {
    revision: ready.revision,
    occurrence: "2026-03-09T12:00:00Z", // the fourth instance
    title: "Tail",
    starts_at: "2026-03-09T12:00:00.000Z",
    ends_at: "2026-03-09T12:30:00.000Z",
  });
  expect(split.status).toBe(200);
  const { head, tail } = split.data as { head: Event; tail: Event };
  expect(head.rrule).toBe("FREQ=HOURLY;UNTIL=20260309T115959Z");
  expect(tail.rrule).toBe("FREQ=HOURLY;COUNT=1997");
  expect(tail.starts_at).toBe("2026-03-09T12:00:00.000Z");
  const rows = ((await api("/events")).data as Event[]).filter(
    (row) => row.calendar_id === master.calendar_id,
  );
  const kept = rows.find((row) => row.title === "Hour 1500 kept");
  expect(kept?.uid).toBe(tail.uid);
  expect(kept?.recurrence_id).toBe(hour1500);
  // One hour window: the 21:00 instance is suppressed by the replacement,
  // the 20:00/22:00 neighbours are outside.
  const listed = (await api(`/events?from=${hour1500}&to=${hourEnd}`)) as {
    data: Event[];
  };
  expect(listed.data.map(shapeOf)).toEqual([
    `Hour 1500 kept ${hour1500} → ${hourEnd} ${hour1500}`,
  ]);
});

test("a context-only PATCH revalidates the merged rule and refuses without mutation", async () => {
  // Finding 5: flipping the day kind can invalidate an untouched rule
  // (sub-daily turned all-day); the merged row is re-checked and refused.
  const { calendar } = await seededSeries();
  const hourly = (
    await api("/events", "POST", {
      calendar_id: calendar.id,
      title: "Hourly review",
      starts_at: "2026-03-09T09:00:00Z",
      ends_at: "2026-03-09T10:00:00Z",
      timezone: "UTC",
      rrule: "FREQ=HOURLY;COUNT=5",
    })
  ).data as Event;
  const refused = await api(`/events/${hourly.id}`, "PATCH", {
    revision: hourly.revision,
    all_day: true,
    starts_at: "2026-03-09",
    ends_at: "2026-03-09",
  });
  expect(refused.status).toBe(400);
  expect((refused.data as { error: string }).error).toContain("all-day series");
  const unchanged = (await api(`/events/${hourly.id}`)).data as Event;
  expect(unchanged.rrule).toBe("FREQ=HOURLY;COUNT=5");
  expect(unchanged.all_day).toBe(false);
  expect(unchanged.starts_at).toBe("2026-03-09T09:00:00Z");
  expect(unchanged.revision).toBe(hourly.revision);
  // Unrelated local-link patches with unchanged context keep working.
  const renamed = await api(`/events/${hourly.id}`, "PATCH", {
    revision: hourly.revision,
    title: "Hourly renamed",
    note_path: "meetings/hourly.md",
  });
  expect(renamed.status).toBe(200);
  expect((renamed.data as Event).title).toBe("Hourly renamed");
});

test("merged date-kind validation refuses incomplete kind flips on scoped edits", async () => {
  // Finding 7: the final exception/tail inherits the master's serialized
  // times; a kind flip without matching times persists no invalid shape.
  const { calendar, master } = await seededSeries();
  await api(`/events/${master.id}`, "PATCH", {
    revision: master.revision,
    all_day: true,
    starts_at: "2026-03-09",
    ends_at: "2026-03-09",
    rrule: "FREQ=DAILY;COUNT=4",
  });
  const allDay = (await api(`/events/${master.id}`)).data as Event;

  const exception = await api(`/events/${master.id}/exception`, "POST", {
    revision: allDay.revision,
    occurrence: "2026-03-11",
    all_day: false,
  });
  expect(exception.status).toBe(400);
  expect((exception.data as { error: string }).error).toContain(
    "timed event stores an absolute instant",
  );
  const split = await api(`/events/${master.id}/split`, "POST", {
    revision: allDay.revision,
    occurrence: "2026-03-12",
    all_day: false,
    title: "Tail",
  });
  expect(split.status).toBe(400);
  const fresh = (await api(`/events/${master.id}`)).data as Event;
  expect(fresh.revision).toBe(allDay.revision);
  const rows = ((await api("/events")).data as Event[]).filter(
    (row) => row.calendar_id === calendar.id,
  );
  expect(rows).toHaveLength(1);
  // The legal direction: an all-day master's exception may flip a timed
  // series row to all-day, where offset instants are valid values — the
  // merged shape persists and validates.
  const timed = (
    await api("/events", "POST", {
      calendar_id: calendar.id,
      title: "Timed review",
      starts_at: "2026-03-20T09:00:00Z",
      ends_at: "2026-03-20T10:00:00Z",
      timezone: "UTC",
      rrule: "FREQ=DAILY;COUNT=3",
    })
  ).data as Event;
  const flip = await api(`/events/${timed.id}/exception`, "POST", {
    revision: timed.revision,
    occurrence: "2026-03-21T09:00:00Z",
    all_day: true,
    title: "Long day",
  });
  expect(flip.status).toBe(201);
  expect((flip.data as Event).all_day).toBe(true);
  expect((flip.data as Event).starts_at).toBe("2026-03-21T09:00:00Z");
});

test("applySeriesSplit is deterministic with injected identity and never mutates inputs", () => {
  // Finding 9: row algebra with caller-owned ids/UIDs/clock — identical
  // inputs produce identical output, and the input rows stay untouched.
  const master = unitEvent({
    id: "m1",
    uid: "u1",
    rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5",
    calendar_id: "cal-1",
  });
  const rows = [
    master,
    unitEvent({
      id: "x1",
      uid: "u1",
      calendar_id: "cal-1",
      recurrence_id: "2026-03-30T09:00:00+02:00",
      title: "Boundary replacement",
    }),
  ];
  const frozen = JSON.parse(JSON.stringify({ master, rows }));
  const run = (): ReturnType<typeof applySeriesSplit> =>
    applySeriesSplit({
      master,
      rows,
      occurrence: "2026-03-23T09:00:00+01:00",
      fields: { title: "Tail" },
      id: () => "injected-id",
      uid: () => "injected-uid",
      now: "2026-03-01T00:00:00Z",
    });
  const first = run();
  const second = run();
  expect(first).toEqual(second);
  expect(JSON.parse(JSON.stringify({ master, rows }))).toEqual(frozen);
  expect(first.tail.id).toBe("injected-id");
  expect(first.tail.uid).toBe("injected-uid");
  expect(first.tail.created_at).toBe("2026-03-01T00:00:00Z");
  expect(first.tail.updated_at).toBe("2026-03-01T00:00:00Z");
  expect(first.head.id).toBe("m1");
  expect(first.head.revision).toBe(2);
  expect(first.repointed.map((row) => row.id)).toEqual(["x1"]);
  expect(first.repointed[0].uid).toBe("injected-uid");
  // The exception sibling lookup normalizes equivalent serializations —
  // against the row's own series (the tail, after a split).
  expect(
    findExceptionSibling(
      [first.repointed[0]],
      first.tail,
      "2026-03-30T07:00:00Z", // the same instant, Z-serialized
    )?.id,
  ).toBe("x1");
  // Expansion equality of the partition's sides (occurrence sets).
  expect(
    expandEvent(first.head, "2026-03-01T00:00:00Z", "2026-05-10T00:00:00Z").map(
      (row) => row.starts_at,
    ),
  ).toEqual(["2026-03-09T09:00:00+01:00", "2026-03-16T09:00:00+01:00"]);
  expect(
    expandEvent(first.tail, "2026-03-01T00:00:00Z", "2026-05-10T00:00:00Z").map(
      (row) => row.starts_at,
    ),
  ).toEqual([
    "2026-03-23T09:00:00+01:00",
    "2026-03-30T09:00:00+02:00",
    "2026-04-06T09:00:00+02:00",
  ]);
});

test("the demo double splits and excepts exactly like the server", async () => {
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
        id: "master-1",
        calendar_id: "cal-1",
        uid: "series-a",
        title: "Weekly review",
        description: "",
        location: "",
        starts_at: "2026-03-09T09:00:00+01:00",
        ends_at: "2026-03-09T10:00:00+01:00",
        all_day: false,
        timezone: "Europe/Amsterdam",
        rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=5",
        exdates: [],
        rdates: [],
        recurrence_id: null,
        status: "confirmed",
        type: "meeting",
        source: "local",
        etag: null,
        revision: 1,
        task_id: null,
        note_path: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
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
  const fresh = await demo.getEvent("master-1");

  const exception = await demo.createException(fresh, {
    occurrence: "2026-03-16T09:00:00+01:00",
    title: "Moved review",
  });
  expect(exception.uid).toBe(fresh.uid);
  expect(exception.recurrence_id).toBe("2026-03-16T09:00:00+01:00");
  const afterException = await demo.getEvent("master-1");
  expect(afterException.revision).toBe(2);

  const { head, tail } = await demo.splitSeries(afterException, {
    occurrence: "2026-03-23T09:00:00+01:00",
    title: "Late review",
  });
  expect(head.id).toBe("master-1");
  expect(head.rrule).toBe("FREQ=WEEKLY;UNTIL=20260323T075959Z;BYDAY=MO");
  expect(head.revision).toBe(3);
  expect(tail.uid !== head.uid).toBe(true);
  expect(tail.rrule).toBe("FREQ=WEEKLY;COUNT=3;BYDAY=MO");
  expect(tail.title).toBe("Late review");
  expect(tail.revision).toBe(1);
  const rows = state.events ?? [];
  expect(rows.find((row) => row.title === "Moved review")?.uid).toBe(head.uid);
  expect(rows.filter((row) => row.id === "master-1")).toHaveLength(1);
  expect(rows).toHaveLength(3);

  // Parity gates: a stale revision and an off-series occurrence refuse.
  await expect(
    demo.splitSeries({ ...afterException, revision: 99 } as Event, {
      occurrence: "2026-03-23T09:00:00+01:00",
    }),
  ).rejects.toThrow("409");
  const freshHead = await demo.getEvent("master-1");
  await expect(
    demo.splitSeries(freshHead, { occurrence: "2027-06-01" }),
  ).rejects.toThrow("400");
});

test("a rule the split cannot honor surfaces the boundary error verbatim", async () => {
  const { master } = await seededSeries();
  // UNTIL already passed: no occurrence at or after the split point exists,
  // so the split answers 400 and the stored row is untouched.
  await api(`/events/${master.id}`, "PATCH", {
    revision: master.revision,
    rrule: "FREQ=WEEKLY;BYDAY=MO;UNTIL=20260310T000000Z",
  });
  const fresh = (await api(`/events/${master.id}`)).data as Event;
  const listingBefore = (await api("/events")).data as Event[];
  const refused = await api(`/events/${master.id}/split`, "POST", {
    revision: fresh.revision,
    occurrence: "2026-03-16T09:00:00+01:00",
  });
  expect(refused.status).toBe(400);
  expect((refused.data as { error: string }).error).toContain(
    "not part of the series",
  );
  const listingAfter = (await api("/events")).data as Event[];
  expect(listingAfter).toEqual(listingBefore);
});

test("deleting a series removes its replacement occurrences", async () => {
  const { master } = await seededSeries();
  const created = await api(`/events/${master.id}/exception`, "POST", {
    revision: master.revision,
    occurrence: "2026-03-16T09:00:00+01:00",
    title: "Moved review",
    starts_at: "2026-03-16T14:00:00+01:00",
    ends_at: "2026-03-16T15:00:00+01:00",
  });
  expect(created.status).toBe(201);
  const exception = created.data as Event;
  const fresh = (await api(`/events/${master.id}`)).data as Event;
  expect(
    (await api(`/events/${master.id}`, "DELETE", { revision: fresh.revision }))
      .status,
  ).toBe(200);
  expect((await api(`/events/${exception.id}`)).status).toBe(404);
});
