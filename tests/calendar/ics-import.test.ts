/**
 * ICS import (calendar plan Task 6). A file or a fetched feed becomes a
 * read-only snapshot calendar: instants land as offset datetimes (Zulu,
 * VTIMEZONE and IANA-named TZIDs alike, with a fixed-offset fallback for
 * zones the IANA name lookup cannot resolve), all-day rows stay date-based
 * with the feed's exclusive DTEND folded onto the last covered day,
 * RRULE/EXDATE/RDATE ride the row verbatim (no expansion at import time),
 * rows dedupe on UID + RECURRENCE-ID, a re-import refreshes matching rows
 * and never deletes rows the feed stopped listing, and the read-only gates
 * refuse ordinary writes. URL imports are http(s)-only with private-target,
 * redirect, timeout and size guards, and credentials in a URL are never
 * echoed. The demo double mirrors the server contract row for row.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, rm } from "node:fs/promises";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import {
  nativeFetch,
  type LowLevelRequest,
} from "../../domain/calendar/ics.js";
import { promises as dnsPromises } from "node:dns";
import { isForbiddenAddress } from "../../shared/calendar/ics.js";
import type { Calendar, Event } from "../../shared/types";
import {
  createDemoCalendarSurface,
  type DemoCalendarState,
} from "../../src/client/demo-calendar";

let root: string, server: Server, base: string;
/**
 * The local stand-in origin the connector-boundary tests dial through: the
 * scripted DNS answers name a public-looking address, the guard approves
 * it, and the pinned boundary completes the exchange against this server.
 */
let standIn: Server;
let standInUrl: string;
let standInRequests: number;
let respond: (req: IncomingMessage, res: ServerResponse) => void;

/**
 * The outbound transport seam: every URL import goes through the app's
 * injected fetch, so each test swaps `transport` for a scripted upstream.
 * With no transport the seam falls through to the app's real node
 * connector (guarded DNS resolution + address binding) — the destination
 * guard and connector-boundary regressions below exercise exactly that
 * boundary, with the DNS answers and lowest-level socket scripted per test
 * while the guard, pinning callback and redirect orchestration stay real.
 */
let transport: typeof fetch | null = null;
let lowLevelBoundary: LowLevelRequest | null = null;
const seam = ((input: RequestInfo | URL, init?: RequestInit) => {
  if (transport !== null) return transport(input, init);
  return nativeFetch(
    new URL(String(input)),
    (init?.signal ?? undefined) as AbortSignal,
    lowLevelBoundary ?? undefined,
  );
}) as typeof fetch;

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(async () => {
  transport = null;
  lowLevelBoundary = null;
  root = await mkdtemp(join(tmpdir(), "agent-os-ics-"));
  seedReviewedPolicySync(root);
  server = createApp(root, { fetchImpl: seam }).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  standIn = createServer((req, res) => respond(req, res));
  await new Promise<void>((r) => standIn.listen(0, "127.0.0.1", r));
  standInUrl = `http://127.0.0.1:${(standIn.address() as { port: number }).port}/feed.ics`;
  standInRequests = 0;
  respond = (_req, res) => {
    res.writeHead(200, { "content-type": "text/calendar" });
    res.end(ONE_ROW);
  };
});

afterEach(async () => {
  transport = null;
  lowLevelBoundary = null;
  vi.restoreAllMocks();
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  await new Promise<void>((r) => standIn.close(() => r()));
  await rm(root, { recursive: true, force: true });
});

async function api(path: string, method = "GET", body?: unknown) {
  const res = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json()) as unknown };
}

const lines = (...rows: string[]) => rows.join("\r\n") + "\r\n";

/** The multi-zone fixture used by the parse-shape tests. */
const FEED = lines(
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Test//EN",
  "BEGIN:VTIMEZONE",
  "TZID:America/New_York",
  "BEGIN:STANDARD",
  "DTSTART:19701101T020000",
  "TZOFFSETFROM:-0400",
  "TZOFFSETTO:-0500",
  "RRULE:FREQ=MONTHLY;BYDAY=1SU;BYMONTH=11",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:19700308T020000",
  "TZOFFSETFROM:-0500",
  "TZOFFSETTO:-0400",
  "RRULE:FREQ=MONTHLY;BYDAY=2SU;BYMONTH=3",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
  "BEGIN:VTIMEZONE",
  "TZID:Work-Offset",
  "BEGIN:STANDARD",
  "DTSTART:19700101T000000",
  "TZOFFSETFROM:+0500",
  "TZOFFSETTO:+0500",
  "END:STANDARD",
  "END:VTIMEZONE",
  "BEGIN:VTIMEZONE",
  "TZID:Half-Offset",
  "BEGIN:STANDARD",
  "DTSTART:19700101T000000",
  "TZOFFSETFROM:+0530",
  "TZOFFSETTO:+0530",
  "END:STANDARD",
  "END:VTIMEZONE",
  "BEGIN:VEVENT",
  "UID:standup-1@example",
  "DTSTAMP:20261201T000000Z",
  "DTSTART:20261214T090000Z",
  "DTEND:20261214T100000Z",
  "SUMMARY:Zulu standup",
  "DESCRIPTION:Daily sync",
  "LOCATION:Room 4",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:offsite-1@example",
  "DTSTAMP:20261201T000000Z",
  "DTSTART;VALUE=DATE:20261224",
  "DTEND;VALUE=DATE:20261226",
  "SUMMARY:Winter offsite",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:ny-1@example",
  "DTSTAMP:20261201T000000Z",
  "DTSTART;TZID=America/New_York:20261214T090000",
  "DTEND;TZID=America/New_York:20261214T093000",
  "SUMMARY:NY standup",
  "RRULE:FREQ=WEEKLY;COUNT=3",
  "EXDATE;TZID=America/New_York:20261221T090000",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:iana-1@example",
  "DTSTAMP:20261201T000000Z",
  "DTSTART;TZID=Asia/Kolkata:20261214T090000",
  "SUMMARY:Kolkata review",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:fixed-1@example",
  "DTSTAMP:20261201T000000Z",
  "DTSTART;TZID=Work-Offset:20261214T090000",
  "DTEND;TZID=Work-Offset:20261214T100000",
  "SUMMARY:Plant tour",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:half-1@example",
  "DTSTAMP:20261201T000000Z",
  "DTSTART;TZID=Half-Offset:20261214T090000",
  "SUMMARY:Sub-hour zone",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:bogus-1@example",
  "DTSTAMP:20261201T000000Z",
  "DTSTART;TZID=Nowhere/Zone:20261214T090000",
  "SUMMARY:Unplaceable",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:series-1@example",
  "DTSTAMP:20261201T000000Z",
  "DTSTART:20260105T090000Z",
  "DTEND:20260105T093000Z",
  "RRULE:FREQ=DAILY;COUNT=5",
  "EXDATE:20260107T090000Z",
  "RDATE:20260201T140000Z",
  "SUMMARY:Sprint check-in",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:series-1@example",
  "RECURRENCE-ID:20260106T090000Z",
  "DTSTAMP:20261201T000000Z",
  "DTSTART:20260106T140000Z",
  "DTEND:20260106T143000Z",
  "SUMMARY:Sprint check-in (moved)",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:status-1@example",
  "DTSTAMP:20261201T000000Z",
  "DTSTART:20261215T120000Z",
  "STATUS:TENTATIVE",
  "SUMMARY:Tentative sync",
  "END:VEVENT",
  "END:VCALENDAR",
);

const TWO_ROWS = lines(
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:keep-1@example",
  "DTSTART:20261214T090000Z",
  "DTEND:20261214T100000Z",
  "SUMMARY:Kept",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:dropped-1@example",
  "DTSTART:20261215T090000Z",
  "DTEND:20261215T100000Z",
  "SUMMARY:Dropped on re-import",
  "END:VEVENT",
  "END:VCALENDAR",
);

const ONE_ROW = lines(
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:keep-1@example",
  "DTSTART:20261214T090000Z",
  "DTEND:20261214T100000Z",
  "SUMMARY:Kept (refreshed)",
  "END:VEVENT",
  "END:VCALENDAR",
);

async function importFeed(
  body: Record<string, unknown>,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await api("/calendars/import", "POST", body);
  return { status: res.status, data: res.data as Record<string, unknown> };
}

async function calendarEvents(
  calendarId: string,
  query = "",
): Promise<Event[]> {
  const res = (await api(
    "/events" +
      (query ? `?calendar=${calendarId}&${query}` : `?calendar=${calendarId}`),
  )) as { data: unknown };
  return res.data as Event[];
}

test("a file import creates a read-only calendar and stores the feed's instants", async () => {
  const result = await importFeed({ name: "Work feed", content: FEED });
  expect(result.status).toBe(200);
  const calendar = result.data.calendar as Calendar;
  expect(calendar).toMatchObject({
    name: "Work feed",
    kind: "imported",
    read_only: true,
    revision: 1,
  });

  // Ten feed rows, one of them unplaceable (the bogus TZID): nine land,
  // the bogus one is counted, never guessed onto the timeline.
  expect(result.data.imported).toBe(9);
  expect(result.data.updated).toBe(0);
  expect(result.data.skipped).toBe(1);

  const rows = await calendarEvents(calendar.id);
  const byUid = new Map(rows.map((row) => [row.uid, row]));

  // Zulu times land as absolute instants, all-day rows as dates with the
  // feed's exclusive DTEND folded onto the last covered day.
  expect(byUid.get("standup-1@example")).toMatchObject({
    title: "Zulu standup",
    description: "Daily sync",
    location: "Room 4",
    starts_at: "2026-12-14T09:00:00.000Z",
    ends_at: "2026-12-14T10:00:00.000Z",
    all_day: false,
    timezone: "UTC",
    rrule: null,
    source: "ics",
    status: "confirmed",
    type: "meeting",
  });
  expect(byUid.get("offsite-1@example")).toMatchObject({
    starts_at: "2026-12-24",
    ends_at: "2026-12-25",
    all_day: true,
  });
  expect(byUid.get("status-1@example")).toMatchObject({ status: "tentative" });

  // A VTIMEZONE-backed TZID resolves through the feed's zone data and keeps
  // its IANA name; the recurring row is stored unexpanded with its rule.
  // EXDATE tokens are preserved exactly as written on the wire (review fix
  // 3, round 3); this one is floating with the DTSTART's own TZID, which
  // the stored America/New_York zone resolves faithfully.
  expect(byUid.get("ny-1@example")).toMatchObject({
    starts_at: "2026-12-14T14:00:00.000Z",
    ends_at: "2026-12-14T14:30:00.000Z",
    timezone: "America/New_York",
    rrule: "FREQ=WEEKLY;COUNT=3",
    exdates: ["20261221T090000"],
  });
  // An IANA TZID without a VTIMEZONE resolves through Intl instead.
  expect(byUid.get("iana-1@example")).toMatchObject({
    starts_at: "2026-12-14T03:30:00.000Z",
    timezone: "Asia/Kolkata",
  });
  // A feed-only zone with a whole-hour offset keeps its wall time by
  // mapping onto the IANA fixed-offset zone.
  expect(byUid.get("fixed-1@example")).toMatchObject({
    starts_at: "2026-12-14T04:00:00.000Z",
    ends_at: "2026-12-14T05:00:00.000Z",
    timezone: "Etc/GMT-5",
  });
  // Sub-hour fixed offsets cannot map onto an IANA zone: the instants stay
  // exact and the row reads as UTC.
  expect(byUid.get("half-1@example")).toMatchObject({
    starts_at: "2026-12-14T03:30:00.000Z",
    timezone: "UTC",
  });
});

test("preserved RRULE/EXDATE/RDATE expand through the ordinary listing", async () => {
  const { data } = await importFeed({ name: "Sprints", content: FEED });
  const calendar = data.calendar as Calendar;
  const rows = await calendarEvents(
    calendar.id,
    "from=2026-01-01T00:00:00Z&to=2026-02-10T00:00:00Z",
  );
  const shaped = rows
    .filter((row) => row.uid.startsWith("series-1@"))
    .map((row) => `${row.starts_at} ${row.title}`);
  // COUNT=5 from Jan 5 with Jan 7 excluded, Jan 6 replaced by the feed's
  // exception row, and the RDATE addition on Feb 1 — all from the stored
  // tokens, nothing expanded at import time. Expanded instances carry the
  // pipeline's canonical Z form; the stored exception row keeps its import.
  expect(shaped).toEqual([
    "2026-01-05T09:00:00Z Sprint check-in",
    "2026-01-06T14:00:00.000Z Sprint check-in (moved)",
    "2026-01-08T09:00:00Z Sprint check-in",
    "2026-01-09T09:00:00Z Sprint check-in",
    "2026-02-01T14:00:00Z Sprint check-in",
  ]);
});

test("duplicate UIDs dedupe; a RECURRENCE-ID row is its own row", async () => {
  const twoSameUid = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:twice@example",
    "DTSTART:20261214T090000Z",
    "SUMMARY:First version",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:twice@example",
    "DTSTART:20261214T090000Z",
    "SUMMARY:Second version wins",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const { data } = await importFeed({ name: "Dupes", content: twoSameUid });
  expect(data.imported).toBe(1);
  const rows = await calendarEvents((data.calendar as Calendar).id);
  expect(rows.map((row) => row.title)).toEqual(["Second version wins"]);

  // The fixture's series master + exception share a UID but the exception
  // carries its own RECURRENCE-ID, so both rows exist.
  const feed = await importFeed({ name: "Exceptions", content: FEED });
  const exceptionRows = await calendarEvents(
    (feed.data.calendar as Calendar).id,
  );
  expect(
    exceptionRows.filter((row) => row.uid === "series-1@example"),
  ).toHaveLength(2);
  expect(
    exceptionRows.find(
      (row) => row.recurrence_id === "2026-01-06T09:00:00.000Z",
    ),
  ).toMatchObject({ title: "Sprint check-in (moved)" });
});

test("a re-import updates matching rows and never deletes absent ones", async () => {
  const first = await importFeed({ name: "Partial", content: TWO_ROWS });
  const calendar = first.data.calendar as Calendar;
  expect(first.data.imported).toBe(2);

  // The feed lost a row and renamed the other: the rename lands, the
  // absent row SURVIVES (a partial parse never deletes).
  const second = await importFeed({ name: "Partial", content: ONE_ROW });
  expect(second.data.imported).toBe(0);
  expect(second.data.updated).toBe(1);
  expect((second.data.calendar as Calendar).id).toBe(calendar.id);

  const rows = await calendarEvents(calendar.id);
  expect(rows.map((row) => row.title).sort()).toEqual([
    "Dropped on re-import",
    "Kept (refreshed)",
  ]);
  const kept = rows.find((row) => row.uid === "keep-1@example") as Event;
  expect(kept.revision).toBe(2);

  // An identical re-import is an empty diff: nothing to update, no churn.
  const third = await importFeed({ name: "Partial", content: ONE_ROW });
  expect(third.data.imported).toBe(0);
  expect(third.data.updated).toBe(0);
  const after = await calendarEvents(calendar.id);
  expect(
    (after.find((row) => row.uid === "keep-1@example") as Event).revision,
  ).toBe(2);
});

test("re-import reuses the imported calendar by name and never a local one", async () => {
  const local = (await api("/calendars", "POST", { name: "Feed" }))
    .data as Calendar;
  const first = await importFeed({ name: "Feed", content: ONE_ROW });
  const second = await importFeed({ name: "Feed", content: ONE_ROW });
  // The second import lands in the SAME imported calendar (names dedupe
  // among the imported kind), never in the local "Feed" that existed first.
  expect((first.data.calendar as Calendar).id).toBe(
    (second.data.calendar as Calendar).id,
  );
  expect((first.data.calendar as Calendar).id).not.toBe(local.id);
  expect(first.data.imported).toBe(1);
  expect(second.data.imported).toBe(0);
  const listed = (await api("/calendars")).data as Calendar[];
  expect(listed.filter((row) => row.name === "Feed")).toHaveLength(2);
  expect(listed.filter((row) => row.kind === "imported")).toHaveLength(1);
});

test("malformed and oversize imports are refused with named errors", async () => {
  for (const content of [
    "hello world",
    "",
    "BEGIN:VEVENT\r\nUID:x\r\nEND:VEVENT\r\n",
  ]) {
    const res = await importFeed({ name: "Broken", content });
    expect(res.status).toBe(400);
    expect(res.data.code).toBe("ics-malformed");
  }
  const oversize = await importFeed({
    name: "Huge",
    content: "x".repeat(5 * 1024 * 1024 + 1),
  });
  expect(oversize.status).toBe(413);
  expect(oversize.data.code).toBe("ics-too-large");

  const both = await importFeed({
    name: "Both",
    content: ONE_ROW,
    url: "https://example.com/x.ics",
  });
  expect(both.status).toBe(400);
  const neither = await importFeed({ name: "Neither" });
  expect(neither.status).toBe(400);
  const noName = await importFeed({ content: ONE_ROW });
  expect(noName.status).toBe(400);
});

test("URL imports follow safe redirects and refuse private targets", async () => {
  // Happy path with one redirect onto a public https target.
  transport = (async (input) => {
    const url = String(input instanceof URL ? input : input);
    if (url === "https://example.com/feed.ics")
      return new Response(ONE_ROW, { status: 200 });
    return new Response(null, {
      status: 302,
      headers: { Location: "https://example.com/feed.ics" },
    });
  }) as typeof fetch;
  const ok = await importFeed({
    name: "Remote",
    url: "http://example.com/redirecting.ics",
  });
  expect(ok.status).toBe(200);
  expect(ok.data.imported).toBe(1);
  expect((ok.data.calendar as Calendar).name).toBe("Remote");

  // A redirect may never leave the public internet.
  transport = (async () =>
    new Response(null, {
      status: 302,
      headers: { Location: "http://127.0.0.1:9/private.ics" },
    })) as typeof fetch;
  const toPrivate = await importFeed({
    name: "Sneaky",
    url: "https://example.com/x.ics",
  });
  expect(toPrivate.status).toBe(400);
  expect(toPrivate.data.code).toBe("ics-url-not-allowed");

  // Loopback, private ranges, link-local and non-http schemes are refused
  // before any request is made (transport stays null).
  transport = null;
  for (const url of [
    "file:///etc/calendar.ics",
    "ftp://example.com/calendar.ics",
    "http://localhost/calendar.ics",
    "http://127.0.0.1/calendar.ics",
    "http://10.1.2.3/calendar.ics",
    "http://192.168.0.10/calendar.ics",
    "http://172.16.5.5/calendar.ics",
    "http://169.254.169.254/latest.ics",
    "https://[::1]/calendar.ics",
    "https://[fe80::1]/calendar.ics",
    "https://[fc00::1]/calendar.ics",
  ]) {
    const res = await importFeed({ name: "Nope", url });
    expect(res.status).toBe(400);
    expect(res.data.code).toBe("ics-url-not-allowed");
  }
});

test("URL imports are bounded: status, size, redirect count and timeout", async () => {
  // An upstream error is a named network failure, not a crash.
  transport = (async () => new Response(null, { status: 503 })) as typeof fetch;
  const upstream = await importFeed({
    name: "Down",
    url: "https://example.com/a.ics",
  });
  expect(upstream.status).toBe(502);
  expect(upstream.data.code).toBe("ics-fetch-failed");

  // A transport-level failure (DNS, abort) is the same named error.
  transport = (async () => {
    throw new TypeError("network down");
  }) as typeof fetch;
  const failed = await importFeed({
    name: "Down",
    url: "https://example.com/b.ics",
  });
  expect(failed.status).toBe(502);
  expect(failed.data.code).toBe("ics-fetch-failed");

  // A declared-too-large body is refused before reading.
  transport = (async () =>
    new Response("x", {
      status: 200,
      headers: { "Content-Length": String(5 * 1024 * 1024 + 1) },
    })) as typeof fetch;
  const declared = await importFeed({
    name: "Big",
    url: "https://example.com/c.ics",
  });
  expect(declared.status).toBe(413);
  expect(declared.data.code).toBe("ics-too-large");

  // A body that grows past the cap mid-stream is cut off at 5 MB.
  transport = (async () =>
    new Response("x".repeat(5 * 1024 * 1024 + 64), {
      status: 200,
    })) as typeof fetch;
  const streamed = await importFeed({
    name: "Big",
    url: "https://example.com/d.ics",
  });
  expect(streamed.status).toBe(413);
  expect(streamed.data.code).toBe("ics-too-large");

  // Redirect loops stop at the budget.
  transport = (async () =>
    new Response(null, {
      status: 302,
      headers: { Location: "https://example.com/loop.ics" },
    })) as typeof fetch;
  const loop = await importFeed({
    name: "Loop",
    url: "https://example.com/loop.ics",
  });
  expect(loop.status).toBe(502);
  expect(loop.data.code).toBe("ics-fetch-failed");

  // Manual redirects: every hop is fetched with the bounded signal, so a
  // hanging upstream cannot hold the request open.
  const seen: RequestInit[] = [];
  transport = (async (input, init) => {
    seen.push(init ?? {});
    if (seen.length === 1)
      return new Response(null, {
        status: 302,
        headers: { Location: "https://example.com/final.ics" },
      });
    return new Response(ONE_ROW, { status: 200 });
  }) as typeof fetch;
  const hops = await importFeed({
    name: "Hops",
    url: "https://example.com/start.ics",
  });
  expect(hops.data.imported).toBe(1);
  expect(seen).toHaveLength(2);
  expect(seen[0].redirect).toBe("manual");
  expect(seen[0].signal).toBeInstanceOf(AbortSignal);
});

test("credentials in a feed URL are honoured by the fetch and never echoed", async () => {
  let calledUrl = "";
  transport = (async (input) => {
    calledUrl = String(input);
    return new Response(ONE_ROW, { status: 200 });
  }) as typeof fetch;
  const ok = await importFeed({
    name: "Creds",
    url: "https://user:supersecret@example.com/private.ics",
  });
  expect(ok.status).toBe(200);
  expect(calledUrl).toBe("https://user:supersecret@example.com/private.ics");
  // The stored source carries no userinfo and no query.
  const rows = await calendarEvents((ok.data.calendar as Calendar).id);
  expect(rows[0].source).toBe("https://example.com/private.ics");

  // A failure message names the feed without the credentials.
  transport = (async () => new Response(null, { status: 401 })) as typeof fetch;
  const denied = await importFeed({
    name: "Creds",
    url: "https://user:secondsecret@example.com/private.ics?token=hush",
  });
  expect(denied.status).toBe(502);
  expect(JSON.stringify(denied.data)).not.toContain("secondsecret");
  expect(JSON.stringify(denied.data)).not.toContain("hush");
  expect(JSON.stringify(denied.data)).toContain(
    "https://example.com/private.ics",
  );
});

test("imported calendars refuse ordinary writes but keep their local links", async () => {
  const { data } = await importFeed({ name: "Locked", content: ONE_ROW });
  const calendar = data.calendar as Calendar;
  const rows = await calendarEvents(calendar.id);
  const row = rows[0];

  const create = await api("/events", "POST", {
    calendar_id: calendar.id,
    title: "Hand-made",
    starts_at: "2026-12-14T09:00:00Z",
    ends_at: "2026-12-14T10:00:00Z",
  });
  expect(create.status).toBe(409);
  expect((create.data as { code?: string }).code).toBe("calendar-readonly");

  const patch = await api(`/events/${row.id}`, "PATCH", {
    revision: row.revision,
    title: "Renamed locally",
  });
  expect(patch.status).toBe(409);
  expect((patch.data as { code?: string }).code).toBe("imported-readonly");

  const remove = await api(`/events/${row.id}`, "DELETE", {
    revision: row.revision,
  });
  expect(remove.status).toBe(409);
  expect((remove.data as { code?: string }).code).toBe("imported-readonly");

  // The same-value resend with a local link change still rides through —
  // the one write an imported row accepts (pinned by the Task 1 gates).
  const linked = await api(`/events/${row.id}`, "PATCH", {
    revision: row.revision,
    title: row.title,
    note_path: "Meetings/Kept.md",
  });
  expect(linked.status).toBe(200);

  // The calendar row itself stays ordinary: rename and delete work, and
  // deleting the calendar cascades its snapshot rows.
  const renamed = await api(`/calendars/${calendar.id}`, "PATCH", {
    revision: calendar.revision,
    name: "Locked (renamed)",
  });
  expect(renamed.status).toBe(200);
  const removed = await api(`/calendars/${calendar.id}`, "DELETE", {
    revision: 2,
  });
  expect(removed.status).toBe(200);
  expect(await calendarEvents(calendar.id)).toEqual([]);
});

test("the demo double mirrors the server contract", async () => {
  let counter = 0;
  let state: DemoCalendarState = { calendars: [], events: [], tasks: [] };
  const demo = createDemoCalendarSurface<DemoCalendarState>({
    readState: () => state,
    writeState: (next) => {
      state = next;
    },
    fail: (status, message, code) => {
      const error = new Error(`${status} ${message}`) as Error & {
        code?: string;
      };
      error.code = code;
      throw error;
    },
    newId: () => `demo-${counter++}`,
    stamp: () => "2026-12-01T00:00:00Z",
  });

  const result = await demo.importCalendar({
    name: "Work feed",
    content: FEED,
  });
  expect(result.imported).toBe(9);
  expect(result.skipped).toBe(1);
  expect(result.calendar).toMatchObject({ kind: "imported", read_only: true });

  const serverImport = await importFeed({ name: "Work feed", content: FEED });
  const serverRows = await calendarEvents(
    (serverImport.data.calendar as Calendar).id,
  );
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
  });
  const sort = (rows: Event[]) =>
    rows
      .map(pick)
      .sort((a, b) => (a.uid + a.starts_at).localeCompare(b.uid + b.starts_at));
  const demoRows = (state.events ?? []) as Event[];
  expect(sort(demoRows)).toEqual(sort(serverRows));
  expect(demoRows.every((row) => row.source === "ics")).toBe(true);

  // Re-import parity: the same diff counters as the server.
  const refreshed = await demo.importCalendar({
    name: "Work feed",
    content: FEED,
  });
  expect(refreshed.imported).toBe(0);
  expect(refreshed.updated).toBe(0);
  expect(
    (state.calendars ?? []).filter((row) => row.kind === "imported"),
  ).toHaveLength(1);

  // Read-only parity: an ordinary edit of an imported row is refused with
  // the same shape as the server's 409.
  const row = demoRows.find(
    (entry) => entry.uid === "standup-1@example",
  ) as Event;
  await expect(
    demo.updateEvent({ ...row }, { title: "Renamed locally" }),
  ).rejects.toMatchObject({
    message: "409 Remote fields of an imported event are read-only",
  });
  await expect(demo.deleteEvent({ ...row })).rejects.toMatchObject({
    message: "409 Imported events are read-only and cannot be deleted",
  });
  await expect(
    demo.createEvent({
      calendar_id: result.calendar.id,
      title: "Hand-made",
      starts_at: "2026-12-14T09:00:00Z",
      ends_at: "2026-12-14T10:00:00Z",
    }),
  ).rejects.toMatchObject({ message: "409 This calendar is read-only" });

  // Malformed parity: the named refusal, same message.
  await expect(
    demo.importCalendar({ name: "Broken", content: "hello world" }),
  ).rejects.toMatchObject({
    message: "400 The file is not a valid iCalendar (ICS) feed",
    code: "ics-malformed",
  });
});

test("invalid rows are refused by both doubles without touching stored state", async () => {
  // A valid row, a row without a SUMMARY, and a row with a reversed range.
  const mixed = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:good@example",
    "DTSTART:20261214T090000Z",
    "DTEND:20261214T100000Z",
    "SUMMARY:Good row",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:untitled@example",
    "DTSTART:20261215T090000Z",
    "DTEND:20261215T100000Z",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:reversed@example",
    "DTSTART:20261216T100000Z",
    "DTEND:20261216T090000Z",
    "SUMMARY:Backwards",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const serverRes = await importFeed({ name: "Gates", content: mixed });
  expect(serverRes.status).toBe(200);
  expect(serverRes.data.imported).toBe(1);
  expect(serverRes.data.skipped).toBe(2);

  let counter = 0;
  let state: DemoCalendarState = { calendars: [], events: [], tasks: [] };
  const demo = createDemoCalendarSurface<DemoCalendarState>({
    readState: () => state,
    writeState: (next) => {
      state = next;
    },
    fail: (status, message, code) => {
      const error = new Error(`${status} ${message}`) as Error & {
        code?: string;
      };
      error.code = code;
      throw error;
    },
    newId: () => `demo-${counter++}`,
    stamp: () => "2026-12-01T00:00:00Z",
  });
  const demoRes = await demo.importCalendar({ name: "Gates", content: mixed });
  expect(demoRes.imported).toBe(1);
  expect(demoRes.skipped).toBe(2);

  // A re-import that would overwrite the good title with an empty one is
  // refused on both sides: the stored row keeps its old title.
  const blanked = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:good@example",
    "DTSTART:20261214T090000Z",
    "DTEND:20261214T100000Z",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const serverAgain = await importFeed({ name: "Gates", content: blanked });
  expect(serverAgain.data.updated).toBe(0);
  expect(serverAgain.data.skipped).toBe(1);
  const serverRows = await calendarEvents(
    (serverRes.data.calendar as Calendar).id,
  );
  expect(serverRows.find((row) => row.uid === "good@example")?.title).toBe(
    "Good row",
  );
  const demoAgain = await demo.importCalendar({
    name: "Gates",
    content: blanked,
  });
  expect(demoAgain.updated).toBe(0);
  expect(demoAgain.skipped).toBe(1);
  const demoRows = (state.events ?? []) as Event[];
  expect(demoRows.find((row) => row.uid === "good@example")?.title).toBe(
    "Good row",
  );
});

test("structurally damaged feeds are refused with ics-malformed", async () => {
  const shapes: Array<[string, string]> = [
    [
      "mismatched END name",
      lines(
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VEVENT",
        "UID:m@example",
        "DTSTART:20261214T090000Z",
        "SUMMARY:X",
        "END:VTODO",
        "END:VCALENDAR",
      ),
    ],
    [
      "extra END",
      lines("BEGIN:VCALENDAR", "VERSION:2.0", "END:VCALENDAR", "END:VCALENDAR"),
    ],
    [
      "VEVENT nested inside a VEVENT",
      lines(
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "UID:outer@example",
        "DTSTART:20261214T090000Z",
        "BEGIN:VEVENT",
        "UID:inner@example",
        "DTSTART:20261214T100000Z",
        "END:VEVENT",
        "END:VEVENT",
        "END:VCALENDAR",
      ),
    ],
    [
      "truncated component",
      lines(
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "UID:t@example",
        "DTSTART:20261214T090000Z",
      ),
    ],
    [
      "two roots",
      lines("BEGIN:VCALENDAR", "END:VCALENDAR") +
        lines("BEGIN:VCALENDAR", "END:VCALENDAR"),
    ],
    [
      "property outside any component",
      lines("UID:x@example", "BEGIN:VCALENDAR", "END:VCALENDAR"),
    ],
    ["valueless garbage", "not a calendar at all"],
  ];
  for (const [label, content] of shapes) {
    const res = await importFeed({ name: "Shapes", content });
    expect(res.status, label).toBe(400);
    expect((res.data as { code?: string }).code, label).toBe("ics-malformed");
  }

  // Legal nesting is not over-refused: VALARM inside a VEVENT, and an
  // RFC-folded DESCRIPTION, import cleanly.
  const legal = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:a@example",
    "DTSTART:20261214T090000Z",
    "DTEND:20261214T100000Z",
    "SUMMARY:With alarm",
    "DESCRIPTION:Long text that is folded\r\n across lines like RFC 5545 says",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:-PT10M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const ok = await importFeed({ name: "Legal", content: legal });
  expect(ok.status).toBe(200);
  expect(ok.data.imported).toBe(1);
  const rows = await calendarEvents((ok.data.calendar as Calendar).id);
  expect(rows[0].description).toContain("folded");
});

test("an unreadable RECURRENCE-ID never masquerades as its master", async () => {
  const master = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:m@example",
    "DTSTART:20260105T090000Z",
    "DTEND:20260105T093000Z",
    "RRULE:FREQ=DAILY;COUNT=3",
    "SUMMARY:Master",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const seeded = await importFeed({ name: "Identity", content: master });
  const calendar = seeded.data.calendar as Calendar;
  const before = (await calendarEvents(calendar.id))[0];

  // An exception whose identity cannot be resolved: refused whole, the
  // stored master (title, rule, revision) is untouched.
  const evil = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:m@example",
    "RECURRENCE-ID;TZID=Unknown/Zone:20260106T090000",
    "DTSTART:20260106T140000Z",
    "DTEND:20260106T143000Z",
    "SUMMARY:Evil exception",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const refused = await importFeed({ name: "Identity", content: evil });
  expect(refused.data.imported).toBe(0);
  expect(refused.data.updated).toBe(0);
  expect(refused.data.skipped).toBe(1);
  const after = (await calendarEvents(calendar.id))[0];
  expect(after.id).toBe(before.id);
  expect(after.title).toBe("Master");
  expect(after.rrule).toBe("FREQ=DAILY;COUNT=3");
  expect(after.revision).toBe(before.revision);
  expect(after.starts_at).toBe(before.starts_at);

  // Demo parity for the same refusal.
  let counter = 0;
  let state: DemoCalendarState = { calendars: [], events: [], tasks: [] };
  const demo = createDemoCalendarSurface<DemoCalendarState>({
    readState: () => state,
    writeState: (next) => {
      state = next;
    },
    fail: (status, message, code) => {
      const error = new Error(`${status} ${message}`) as Error & {
        code?: string;
      };
      error.code = code;
      throw error;
    },
    newId: () => `demo-${counter++}`,
    stamp: () => "2026-12-01T00:00:00Z",
  });
  await demo.importCalendar({ name: "Demo identity", content: master });
  const demoEvil = await demo.importCalendar({
    name: "Demo identity",
    content: evil,
  });
  expect(demoEvil.imported).toBe(0);
  expect(demoEvil.updated).toBe(0);
  expect(demoEvil.skipped).toBe(1);
  const demoRows = (state.events ?? []) as Event[];
  expect(demoRows).toHaveLength(1);
  expect(demoRows[0].title).toBe("Master");
});

test("unrepresentable recurrence data refuses the row and keeps stored exclusions", async () => {
  const excluded = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:keep@example",
    "DTSTART:20260105T090000Z",
    "DTEND:20260105T093000Z",
    "RRULE:FREQ=DAILY;COUNT=5",
    "EXDATE:20260107T090000Z",
    "SUMMARY:Excluded once",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const seeded = await importFeed({ name: "Survivors", content: excluded });
  const calendar = seeded.data.calendar as Calendar;
  const before = (await calendarEvents(calendar.id))[0];
  // The feed's own wire token, preserved exactly as written (review fix 3,
  // round 3).
  expect(before.exdates).toEqual(["20260107T090000Z"]);

  // The feed now carries an exclusion whose zone cannot be resolved: the
  // whole row is refused, the stored exclusions are NOT replaced by [].
  const unknownZone = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:keep@example",
    "DTSTART:20260105T090000Z",
    "DTEND:20260105T093000Z",
    "RRULE:FREQ=DAILY;COUNT=5",
    "EXDATE;TZID=Nowhere/Zone:20260108T090000",
    "SUMMARY:Broken exclusions",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const refusedZone = await importFeed({
    name: "Survivors",
    content: unknownZone,
  });
  expect(refusedZone.data.updated).toBe(0);
  expect(refusedZone.data.skipped).toBe(1);
  const afterZone = (await calendarEvents(calendar.id))[0];
  expect(afterZone.exdates).toEqual(["20260107T090000Z"]);
  expect(afterZone.title).toBe("Excluded once");
  expect(afterZone.revision).toBe(before.revision);

  // A PERIOD addition cannot be represented either: refused fresh, and —
  // with the SAME UID as the stored row — refused as an update, leaving
  // the stored exclusions, title and revision untouched (review round 2).
  const period = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:keep@example",
    "DTSTART:20260105T090000Z",
    "DTEND:20260105T093000Z",
    "RRULE:FREQ=DAILY;COUNT=5",
    "RDATE;VALUE=PERIOD:20260201T140000Z/PT1H",
    "SUMMARY:Periodic replacement",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const refusedFresh = await importFeed({
    name: "Fresh period",
    content: period,
  });
  expect(refusedFresh.status).toBe(200);
  expect(refusedFresh.data.imported).toBe(0);
  expect(refusedFresh.data.skipped).toBe(1);
  const refusedUpdate = await importFeed({
    name: "Survivors",
    content: period,
  });
  expect(refusedUpdate.data.updated).toBe(0);
  expect(refusedUpdate.data.skipped).toBe(1);
  const afterPeriod = (await calendarEvents(calendar.id))[0];
  expect(afterPeriod.title).toBe("Excluded once");
  expect(afterPeriod.exdates).toEqual(["20260107T090000Z"]);
  expect(afterPeriod.revision).toBe(before.revision);

  // A corrupting token — an impossible calendar date the library would
  // silently normalize into a different real instant — refuses the whole
  // feed with the named error, and the stored row survives verbatim.
  const feb30 = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:keep@example",
    "DTSTART:20260105T090000Z",
    "DTEND:20260105T093000Z",
    "RRULE:FREQ=DAILY;COUNT=5",
    "EXDATE:20260230T090000Z",
    "SUMMARY:Impossible exclusion",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const refusedFeb30 = await importFeed({ name: "Survivors", content: feb30 });
  expect(refusedFeb30.status).toBe(400);
  expect(refusedFeb30.data.code).toBe("ics-malformed");
  const afterFeb30 = (await calendarEvents(calendar.id))[0];
  expect(afterFeb30.title).toBe("Excluded once");
  expect(afterFeb30.exdates).toEqual(["20260107T090000Z"]);
  expect(afterFeb30.revision).toBe(before.revision);

  // A malformed OFFSET (ical.js drops it and would import the exclusion as
  // a floating token): same whole-feed named refusal, same survival.
  const badOffset = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:keep@example",
    "DTSTART:20260105T090000Z",
    "DTEND:20260105T093000Z",
    "RRULE:FREQ=DAILY;COUNT=5",
    "EXDATE:20260108T090000+2500",
    "SUMMARY:Bad offset",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const refusedOffset = await importFeed({
    name: "Survivors",
    content: badOffset,
  });
  expect(refusedOffset.status).toBe(400);
  expect(refusedOffset.data.code).toBe("ics-malformed");
  const afterOffset = (await calendarEvents(calendar.id))[0];
  expect(afterOffset.exdates).toEqual(["20260107T090000Z"]);
  expect(afterOffset.revision).toBe(before.revision);
});

test("malformed separators and suffixes refuse the feed whole, before ical.js repairs them", async () => {
  // Seed the row the attempts below will target — the SAME UID, so the
  // no-mutation assertions are meaningful (review round 4, item 3).
  const seed = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:keep@example",
    "DTSTART:20260105T090000Z",
    "DTEND:20260105T093000Z",
    "RRULE:FREQ=DAILY;COUNT=5",
    "EXDATE:20260107T090000Z",
    "SUMMARY:Excluded once",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const seeded = await importFeed({ name: "WireGuard", content: seed });
  const calendar = seeded.data.calendar as Calendar;
  const before = (await calendarEvents(calendar.id))[0];
  expect(before.exdates).toEqual(["20260107T090000Z"]);

  // ical.js slices date/clock fields and drops malformed suffixes, so a
  // token like `20260107T090000Zgarbage` would otherwise import as a
  // well-shaped exclusion. The wire scanner refuses every unknown
  // DATE/DATE-TIME shape with the named feed-level error (review fix 3,
  // round 3): same-UID re-import, no state change.
  const shapes: Array<[string, string]> = [
    ["a trailing garbage suffix", "EXDATE:20260107T090000Zgarbage"],
    ["a bad date-time separator", "EXDATE:20260107X090000Z"],
    ["an extended ISO token on the wire", "EXDATE:2026-01-07T09:00:00Z"],
    ["a malformed offset with a colon", "EXDATE:20260107T090000+25:00"],
    ["a truncated clock field", "EXDATE:20260107T0900Z"],
    ["an empty value", "EXDATE:"],
    [
      "a DATE declared with a date-time value",
      "EXDATE;VALUE=DATE:20260107T090000Z",
    ],
    [
      "a DATE-TIME declared with a date value",
      "EXDATE;VALUE=DATE-TIME:20260107",
    ],
    [
      "a PERIOD declared on an EXDATE",
      "EXDATE;VALUE=PERIOD:20260107T090000Z/PT1H",
    ],
    [
      "a DATE declared with a slash PERIOD",
      "RDATE;VALUE=DATE:20260201T140000Z/20260201T150000Z",
    ],
    [
      "a DATE-TIME declared with a slash PERIOD",
      "RDATE;VALUE=DATE-TIME:20260201T140000Z/PT1H",
    ],
  ];
  for (const [label, badLine] of shapes) {
    const content = lines(
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:keep@example",
      "DTSTART:20260105T090000Z",
      "DTEND:20260105T093000Z",
      "RRULE:FREQ=DAILY;COUNT=5",
      "EXDATE:20260107T090000Z",
      badLine,
      "SUMMARY:Broken wire",
      "END:VEVENT",
      "END:VCALENDAR",
    );
    const res = await importFeed({ name: "WireGuard", content });
    expect(res.status, label).toBe(400);
    expect((res.data as { code?: string }).code, label).toBe("ics-malformed");
    // Every refusal happened before any mutation: the stored exclusion,
    // title and revision survive each attempt (review round 4, item 3).
    const after = (await calendarEvents(calendar.id))[0];
    expect(after.exdates, label).toEqual(["20260107T090000Z"]);
    expect(after.title, label).toBe("Excluded once");
    expect(after.revision, label).toBe(before.revision);
  }
});

test("tokens the recurrence reader cannot parse refuse the same-UID row", async () => {
  // Seed the row the attempts below will target.
  const seed = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:keep@example",
    "DTSTART:20260105T090000Z",
    "DTEND:20260105T093000Z",
    "RRULE:FREQ=DAILY;COUNT=5",
    "EXDATE:20260107T090000Z",
    "SUMMARY:Excluded once",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const seeded = await importFeed({ name: "ReaderGate", content: seed });
  const calendar = seeded.data.calendar as Calendar;
  const before = (await calendarEvents(calendar.id))[0];
  expect(before.exdates).toEqual(["20260107T090000Z"]);

  // Shapes that LOOK absolute or leap-second-legal but that the recurrence
  // reader's parser cannot read (review rounds 4–5, N4): both PERIOD end
  // forms, compact numeric offsets, and out-of-range clock fields — a
  // second-60 token stays wire-legal per RFC 5545, but the reader rejects
  // every second > 59, so storing it would mean silent loss. Each
  // refuses the whole affected row — never stored raw and silently
  // dropped during expansion.
  const shapes: Array<[string, string]> = [
    [
      "a PERIOD addition ended by a duration",
      "RDATE;VALUE=PERIOD:20260201T140000Z/PT1H",
    ],
    [
      "a PERIOD addition ended by an instant",
      "RDATE;VALUE=PERIOD:20260201T140000Z/20260201T150000Z",
    ],
    ["an implicit PERIOD addition", "RDATE:20260201T140000Z/20260201T150000Z"],
    ["an EXDATE with a compact numeric offset", "EXDATE:20260108T090000+0530"],
    ["an RDATE with a compact numeric offset", "RDATE:20260201T140000+0530"],
    ["an EXDATE with a leap second", "EXDATE:20261215T033060Z"],
    ["an RDATE with a leap second", "RDATE:20261215T033060Z"],
  ];
  for (const [label, badLine] of shapes) {
    const content = lines(
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:keep@example",
      "DTSTART:20260105T090000Z",
      "DTEND:20260105T093000Z",
      "RRULE:FREQ=DAILY;COUNT=5",
      badLine,
      "SUMMARY:Unsupported shape",
      "END:VEVENT",
      "END:VCALENDAR",
    );
    const res = await importFeed({ name: "ReaderGate", content });
    expect(res.status, label).toBe(200);
    expect((res.data as { updated?: number }).updated, label).toBe(0);
    expect((res.data as { skipped?: number }).skipped, label).toBe(1);
    // The old exclusion, title and revision survive every refusal.
    const after = (await calendarEvents(calendar.id))[0];
    expect(after.exdates, label).toEqual(["20260107T090000Z"]);
    expect(after.title, label).toBe("Excluded once");
    expect(after.revision, label).toBe(before.revision);
  }
});

test("the stored RRULE is the feed's wire value, not a canonical rewrite", async () => {
  // ical.js's Recur reconstruction emits canonical token order
  // (FREQ first); this feed's wire text deliberately orders COUNT first.
  // The stored value must be exactly what the wire said (review round 3
  // discrimination; controller ruling: semantic preservation with the
  // wire RRULE value retained).
  const content = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:order@example",
    "DTSTART:20260105T090000Z",
    "DTEND:20260105T093000Z",
    "RRULE:COUNT=5;FREQ=DAILY",
    "SUMMARY:Reordered rule",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const res = await importFeed({ name: "Rule order", content });
  expect(res.status).toBe(200);
  expect(res.data.imported).toBe(1);
  const rows = await calendarEvents((res.data.calendar as Calendar).id);
  expect(rows[0].rrule).toBe("COUNT=5;FREQ=DAILY");
  // Re-import diff compares wire to wire: no update, no revision churn.
  const again = await importFeed({ name: "Rule order", content });
  expect(again.data.updated).toBe(0);
  expect(again.data.imported).toBe(0);
});

test("sub-hour custom-zone exclusions keep their identity or refuse the row", async () => {
  // A +0530 custom zone is stored as UTC (the documented fixed-offset
  // fallback), so a floating exclusion zoned to the custom TZID cannot be
  // stored raw: the stored zone would resolve 09:00 to 09:00Z instead of
  // 03:30Z and resurrect the excluded occurrence (review round 3, N3).
  const halfSeries = (...extra: string[]) =>
    lines(
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VTIMEZONE",
      "TZID:Half-Offset",
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      "TZOFFSETFROM:+0530",
      "TZOFFSETTO:+0530",
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      "UID:half@example",
      "DTSTART;TZID=Half-Offset:20261214T090000",
      "DTEND;TZID=Half-Offset:20261214T093000",
      "RRULE:FREQ=DAILY;COUNT=5",
      ...extra,
      "SUMMARY:Half-hour series",
      "END:VEVENT",
      "END:VCALENDAR",
    );

  // A floating sub-hour custom-zone EXDATE refuses the whole row...
  const floatEx = await importFeed({
    name: "Half float exdate",
    content: halfSeries("EXDATE;TZID=Half-Offset:20261215T090000"),
  });
  expect(floatEx.status).toBe(200);
  expect(floatEx.data.imported).toBe(0);
  expect(floatEx.data.skipped).toBe(1);
  // ...and the same for a floating RDATE.
  const floatRd = await importFeed({
    name: "Half float rdate",
    content: halfSeries("RDATE;TZID=Half-Offset:20261220T090000"),
  });
  expect(floatRd.status).toBe(200);
  expect(floatRd.data.imported).toBe(0);
  expect(floatRd.data.skipped).toBe(1);

  // An ABSOLUTE exclusion on the same series is stored exactly as written
  // and its occurrence stays absent through the ordinary listing: the
  // Dec 15 03:30Z occurrence is suppressed, the others remain. An absolute
  // RDATE addition on the same series appears exactly where the wire put
  // it (positive absolute-RDATE expansion, review round 3 coverage note).
  const withAbs = await importFeed({
    name: "Half absolute",
    content: halfSeries("EXDATE:20261215T033000Z", "RDATE:20261219T033000Z"),
  });
  expect(withAbs.status).toBe(200);
  expect(withAbs.data.imported).toBe(1);
  const calendar = withAbs.data.calendar as Calendar;
  const stored = await calendarEvents(calendar.id);
  expect(stored[0].starts_at).toBe("2026-12-14T03:30:00.000Z");
  expect(stored[0].exdates).toEqual(["20261215T033000Z"]);
  expect(stored[0].rdates).toEqual(["20261219T033000Z"]);
  const expanded = await calendarEvents(
    calendar.id,
    "from=2026-12-13T00:00:00Z&to=2026-12-20T00:00:00Z",
  );
  expect(expanded.map((row) => row.starts_at)).toEqual([
    "2026-12-14T03:30:00Z",
    "2026-12-16T03:30:00Z",
    "2026-12-17T03:30:00Z",
    "2026-12-18T03:30:00Z",
    "2026-12-19T03:30:00Z",
  ]);

  // Re-import the same feed: the stored wire tokens compare equal, so no
  // row is updated and the revision does not churn.
  const again = await importFeed({
    name: "Half absolute",
    content: halfSeries("EXDATE:20261215T033000Z", "RDATE:20261219T033000Z"),
  });
  expect(again.data.updated).toBe(0);
  expect(again.data.imported).toBe(0);

  // A stored series (imported without any exclusion) is untouched when a
  // re-import tries to add the unfaithful floating exclusion: old state
  // survives the refusal verbatim (review round 3, N3).
  const seeded = await importFeed({ name: "Half base", content: halfSeries() });
  const baseCalendar = seeded.data.calendar as Calendar;
  const baseBefore = await calendarEvents(baseCalendar.id);
  const refused = await importFeed({
    name: "Half base",
    content: halfSeries("EXDATE;TZID=Half-Offset:20261215T090000"),
  });
  expect(refused.data.updated).toBe(0);
  expect(refused.data.skipped).toBe(1);
  expect(await calendarEvents(baseCalendar.id)).toEqual(baseBefore);

  // The whole-hour control: a custom zone stored as its Etc/GMT±H
  // equivalent resolves a floating token faithfully, so it stores raw.
  const whole = await importFeed({
    name: "Whole hour",
    content: lines(
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VTIMEZONE",
      "TZID:Work-Offset",
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      "TZOFFSETFROM:+0500",
      "TZOFFSETTO:+0500",
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      "UID:whole@example",
      "DTSTART;TZID=Work-Offset:20261214T090000",
      "DTEND;TZID=Work-Offset:20261214T093000",
      "RRULE:FREQ=DAILY;COUNT=5",
      "EXDATE;TZID=Work-Offset:20261216T090000",
      "SUMMARY:Whole-hour series",
      "END:VEVENT",
      "END:VCALENDAR",
    ),
  });
  expect(whole.status).toBe(200);
  expect(whole.data.imported).toBe(1);
  const wholeRows = await calendarEvents((whole.data.calendar as Calendar).id);
  expect(wholeRows[0].exdates).toEqual(["20261216T090000"]);
  expect(wholeRows[0].timezone).toBe("Etc/GMT-5");
  const wholeExpanded = await calendarEvents(
    (whole.data.calendar as Calendar).id,
    "from=2026-12-13T00:00:00Z&to=2026-12-20T00:00:00Z",
  );
  expect(wholeExpanded.map((row) => row.starts_at)).toEqual([
    "2026-12-14T09:00:00+05:00",
    "2026-12-15T09:00:00+05:00",
    "2026-12-17T09:00:00+05:00",
    "2026-12-18T09:00:00+05:00",
  ]);
});

test("structurally misplaced components and nested roots are refused whole", async () => {
  // Seed a row so the no-mutation assertion has something to protect.
  const seeded = await importFeed({ name: "Structure", content: ONE_ROW });
  const calendar = seeded.data.calendar as Calendar;
  const before = await calendarEvents(calendar.id);

  const shapes: Array<[string, string]> = [
    [
      "a nested VCALENDAR (second calendar at depth one)",
      lines(
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VEVENT",
        "UID:v@example",
        "DTSTART:20261214T090000Z",
        "SUMMARY:V",
        "END:VEVENT",
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "END:VCALENDAR",
        "END:VCALENDAR",
      ),
    ],
    [
      "a VTODO (this surface models VEVENT feeds only)",
      lines(
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VTODO",
        "UID:t@example",
        "END:VTODO",
        "END:VCALENDAR",
      ),
    ],
    [
      "a VEVENT filed under a VTIMEZONE",
      lines(
        "BEGIN:VCALENDAR",
        "BEGIN:VTIMEZONE",
        "TZID:Z",
        "BEGIN:STANDARD",
        "DTSTART:19700101T000000",
        "TZOFFSETFROM:+0500",
        "TZOFFSETTO:+0500",
        "END:STANDARD",
        "BEGIN:VEVENT",
        "UID:v@example",
        "DTSTART:20261214T090000Z",
        "END:VEVENT",
        "END:VTIMEZONE",
        "END:VCALENDAR",
      ),
    ],
    [
      "a VALARM filed under a VTIMEZONE",
      lines(
        "BEGIN:VCALENDAR",
        "BEGIN:VTIMEZONE",
        "TZID:Z",
        "BEGIN:STANDARD",
        "DTSTART:19700101T000000",
        "TZOFFSETFROM:+0500",
        "TZOFFSETTO:+0500",
        "END:STANDARD",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "END:VALARM",
        "END:VTIMEZONE",
        "END:VCALENDAR",
      ),
    ],
    [
      "a STANDARD filed under a VEVENT",
      lines(
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "UID:v@example",
        "DTSTART:20261214T090000Z",
        "BEGIN:STANDARD",
        "DTSTART:19700101T000000",
        "TZOFFSETFROM:+0500",
        "TZOFFSETTO:+0500",
        "END:STANDARD",
        "END:VEVENT",
        "END:VCALENDAR",
      ),
    ],
  ];
  for (const [label, content] of shapes) {
    const res = await importFeed({ name: "Structure", content });
    expect(res.status, label).toBe(400);
    expect((res.data as { code?: string }).code, label).toBe("ics-malformed");
  }
  // Every refusal happened before any mutation: the seeded row survives.
  expect(await calendarEvents(calendar.id)).toEqual(before);
});

test("a valid IANA zone wins over a conflicting feed VTIMEZONE, and feed zones never leak", async () => {
  // A feed that redefines the IANA name America/New_York with a bogus fixed
  // offset: the valid IANA resolution wins (review fix 5, round 2) — the
  // stored instant is the real December 09:00 New York time, and the stored
  // label agrees with it.
  const evil = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VTIMEZONE",
    "TZID:America/New_York",
    "BEGIN:STANDARD",
    "DTSTART:19700101T000000",
    "TZOFFSETFROM:+0500",
    "TZOFFSETTO:+0500",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    "UID:evil@example",
    "DTSTART;TZID=America/New_York:20261214T090000",
    "SUMMARY:Evil zone",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  // A later feed with the same IANA TZID but no VTIMEZONE of its own must
  // resolve identically — import order cannot matter.
  const plain = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:plain@example",
    "DTSTART;TZID=America/New_York:20261214T090000",
    "SUMMARY:Plain IANA",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const evilFeed = await importFeed({ name: "Evil zones", content: evil });
  const plainFeed = await importFeed({ name: "Plain zones", content: plain });
  expect(
    (await calendarEvents((evilFeed.data.calendar as Calendar).id))[0]
      .starts_at,
  ).toBe("2026-12-14T14:00:00.000Z");
  expect(
    (await calendarEvents((plainFeed.data.calendar as Calendar).id))[0]
      .starts_at,
  ).toBe("2026-12-14T14:00:00.000Z");
  // The reverse order must produce the same two instants.
  const plainFirst = await importFeed({
    name: "Plain zones 2",
    content: plain,
  });
  const evilSecond = await importFeed({ name: "Evil zones 2", content: evil });
  expect(
    (await calendarEvents((plainFirst.data.calendar as Calendar).id))[0]
      .starts_at,
  ).toBe("2026-12-14T14:00:00.000Z");
  expect(
    (await calendarEvents((evilSecond.data.calendar as Calendar).id))[0]
      .starts_at,
  ).toBe("2026-12-14T14:00:00.000Z");

  // Feed-defined zones still resolve ids Intl cannot name — and their
  // registrations are removed after the parse, so a later feed using the
  // same CUSTOM id without a definition finds no leftover zone (its rows
  // are refused rather than resolved at a predecessor's offset).
  const customZone = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VTIMEZONE",
    "TZID:Evil-Offset",
    "BEGIN:STANDARD",
    "DTSTART:19700101T000000",
    "TZOFFSETFROM:+0500",
    "TZOFFSETTO:+0500",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    "UID:custom@example",
    "DTSTART;TZID=Evil-Offset:20261214T090000",
    "SUMMARY:Custom zone",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const customMissing = lines(
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:custom-missing@example",
    "DTSTART;TZID=Evil-Offset:20261214T090000",
    "SUMMARY:Custom zone, definition gone",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  const customFeed = await importFeed({
    name: "Custom zones",
    content: customZone,
  });
  expect(
    (await calendarEvents((customFeed.data.calendar as Calendar).id))[0]
      .starts_at,
  ).toBe("2026-12-14T04:00:00.000Z");
  expect(
    (await calendarEvents((customFeed.data.calendar as Calendar).id))[0]
      .timezone,
  ).toBe("Etc/GMT-5");
  const missingFeed = await importFeed({
    name: "Custom zones, definition gone",
    content: customMissing,
  });
  expect(missingFeed.data.imported).toBe(0);
  expect(missingFeed.data.skipped).toBe(1);
});

test("DNS destinations are resolved and validated at the connector boundary", async () => {
  transport = null; // the real node connector: guarded lookup + address binding
  // Names the resolver maps to loopback (hosts file): refused at the
  // address stage; a NXDOMAIN name is a network failure, not a refusal.
  for (const [url, status, code] of [
    ["http://localhost./feed.ics", 400, "ics-url-not-allowed"],
    ["http://ip6-localhost/feed.ics", 400, "ics-url-not-allowed"],
    ["http://ip6-loopback/feed.ics", 400, "ics-url-not-allowed"],
    ["https://ics-nxdomain-probe.invalid/feed.ics", 502, "ics-fetch-failed"],
  ] as const) {
    const res = await importFeed({ name: "Dns", url });
    expect(res.status, url).toBe(status);
    expect((res.data as { code?: string }).code, url).toBe(code);
  }

  // The resolved-address validator itself (covers ranges a hosts file
  // cannot easily serve): mapped IPv6, CGNAT, link-local, and a public
  // address that must stay allowed.
  expect(isForbiddenAddress("::ffff:127.0.0.1")).toBe(true);
  expect(isForbiddenAddress("::ffff:a00:5")).toBe(true);
  expect(isForbiddenAddress("::ffff:5db8:d822")).toBe(false);
  expect(isForbiddenAddress("bad::address")).toBe(true);
  expect(isForbiddenAddress("::ffff:10.0.0.5")).toBe(true);
  expect(isForbiddenAddress("100.64.0.1")).toBe(true);
  expect(isForbiddenAddress("fe80::1")).toBe(true);
  expect(isForbiddenAddress("fc00::1")).toBe(true);
  expect(isForbiddenAddress("169.254.169.254")).toBe(true);
  expect(isForbiddenAddress("93.184.216.34")).toBe(false);
  expect(isForbiddenAddress("2606:4700::1")).toBe(false);
  expect(isForbiddenAddress("not-an-address")).toBe(true);
});

test("the connector completes approved requests and refuses rebinding at the real boundary", async () => {
  transport = null; // native connector: scripted DNS + pinned stand-in socket
  const PUBLIC = [{ address: "93.184.216.34", family: 4 as const }];
  const pinnedCalls: Array<{ hostname: string; pinned: unknown }> = [];
  let dnsCalls = 0;

  /**
   * Scripted DNS: the mocked resolver hands the guard its answers while the
   * guard, the pinned lookup callback and the redirect orchestration stay
   * entirely real. The lowest-level boundary completes each approved
   * exchange against the local stand-in, capturing what the pinned lookup
   * handed back.
   */
  const mockDns = (
    script: Array<{
      records?: Array<{ address: string; family: 4 | 6 }>;
      error?: string;
    }>,
  ) => {
    let call = 0;
    return vi.spyOn(dnsPromises, "lookup").mockImplementation((async (
      _hostname: string,
      options: unknown,
    ) => {
      dnsCalls += 1;
      const step = script[Math.min(call, script.length - 1)];
      call += 1;
      if (step.error !== undefined) {
        const error = new Error(step.error) as NodeJS.ErrnoException;
        error.code = step.error;
        throw error;
      }
      void options;
      return step.records;
    }) as unknown as typeof dnsPromises.lookup);
  };

  lowLevelBoundary = (options, callback) => {
    expect(options.agent).toBe(false);
    // The pinned lookup runs exactly as net.connect would on a runtime with
    // automatic family selection: options.all is set and the callback
    // receives the validated ADDRESSES.
    let pinned: unknown;
    options.lookup?.(
      options.hostname!,
      { all: true, verbatim: true },
      (err: Error | null, result: unknown) => {
        pinned = result;
      },
    );
    pinnedCalls.push({ hostname: options.hostname!, pinned });
    standInRequests += 1;
    return httpRequest(
      standInUrl,
      { signal: options.signal, path: options.path },
      callback,
    );
  };

  // An approved destination completes a real request end to end, and the
  // pinned callback answered in the runtime's expected shape with exactly
  // the validated addresses (review round 2, N1).
  const dns = mockDns([{ records: PUBLIC }]);
  const ok = await importFeed({
    name: "Approved",
    url: "http://feed.example/calendar.ics",
  });
  expect(ok.status).toBe(200);
  expect(ok.data.imported).toBe(1);
  expect(pinnedCalls).toEqual([
    {
      hostname: "feed.example",
      pinned: [{ address: "93.184.216.34", family: 4 }],
    },
  ]);
  expect(dns).toHaveBeenCalledWith(
    "feed.example",
    expect.objectContaining({ all: true }),
  );

  // Mixed answers: one private address among public ones refuses the whole
  // host before any socket is opened.
  pinnedCalls.length = 0;
  standInRequests = 0;
  mockDns([
    {
      records: [
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.1", family: 4 },
      ],
    },
  ]);
  const mixed = await importFeed({
    name: "Mixed",
    url: "http://mixed.example/calendar.ics",
  });
  expect(mixed.status).toBe(400);
  expect(mixed.data.code).toBe("ics-url-not-allowed");
  expect(standInRequests).toBe(0);

  mockDns([{ records: [...PUBLIC, { address: "::ffff:a00:5", family: 6 }] }]);
  const mapped = await importFeed({
    name: "Mapped",
    url: "https://mixed.example/calendar.ics",
  });
  expect(mapped.status).toBe(400);
  expect(mapped.data.code).toBe("ics-url-not-allowed");
  expect(standInRequests).toBe(0);

  // Rebinding: the same hostname's DNS answer changes between the first
  // hop and the redirect hop — the second resolution is re-guarded, so the
  // changed answer is refused and no second connection is made.
  pinnedCalls.length = 0;
  standInRequests = 0;
  dnsCalls = 0;
  mockDns([
    { records: PUBLIC },
    { records: [{ address: "127.0.0.1", family: 4 }] },
  ]);
  respond = (_req, res) => {
    res.writeHead(302, { Location: "http://anchor.example/other.ics" });
    res.end();
  };
  const rebind = await importFeed({
    name: "Rebind",
    url: "http://anchor.example/feed.ics",
  });
  expect(rebind.status).toBe(400);
  expect(rebind.data.code).toBe("ics-url-not-allowed");
  expect(standInRequests).toBe(1);
  expect(dnsCalls).toBe(2);

  // A redirect whose target host resolves private is refused the same way.
  pinnedCalls.length = 0;
  standInRequests = 0;
  dnsCalls = 0;
  mockDns([
    { records: PUBLIC },
    { records: [{ address: "169.254.169.254", family: 4 }] },
  ]);
  respond = (_req, res) => {
    res.writeHead(302, { Location: "http://metadata.example/feed.ics" });
    res.end();
  };
  const redirected = await importFeed({
    name: "Redirected",
    url: "http://anchor.example/feed.ics",
  });
  expect(redirected.status).toBe(400);
  expect(redirected.data.code).toBe("ics-url-not-allowed");
  expect(standInRequests).toBe(1);
});

test("null-body upstream statuses answer named errors without touching the process", async () => {
  transport = null; // native connector
  const PUBLIC = [{ address: "93.184.216.34", family: 4 as const }];
  vi.spyOn(dnsPromises, "lookup").mockImplementation(
    (async () => PUBLIC) as unknown as typeof dnsPromises.lookup,
  );
  lowLevelBoundary = (options, callback) =>
    httpRequest(
      standInUrl,
      { signal: options.signal, path: options.path },
      callback,
    );

  // 204/205/304 carry no body: the adapter must not construct an invalid
  // Response (which would throw past the promise) — each upstream answer
  // comes back as a bounded named failure and the server keeps serving.
  for (const status of [204, 205, 304]) {
    respond = (_req, res) => {
      res.writeHead(status);
      res.end();
    };
    const res = await importFeed({
      name: "NullBody",
      url: "http://feed.example/calendar.ics",
    });
    expect(res.status, String(status)).toBe(502);
    expect((res.data as { code?: string }).code, String(status)).toBe(
      "ics-fetch-failed",
    );
  }
  const healthy = await api("/calendars");
  expect(healthy.status).toBe(200);
});

test("a JSON-escaped in-limit feed imports; escaped over-limit feeds answer ics-too-large", async () => {
  transport = null;
  const feedWith = (quotes: number) =>
    lines(
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:q@example",
      "DTSTART:20261214T090000Z",
      "DTEND:20261214T100000Z",
      "DESCRIPTION:" + '"'.repeat(quotes),
      "SUMMARY:Q",
      "END:VEVENT",
      "END:VCALENDAR",
    );

  // 3.5 MB decoded (inside the 5 MB contract), ~7 MB on the wire once JSON
  // escapes the quotes — past the ordinary 1 MB bodies, so only the
  // import envelope's bound makes this reachable.
  const inLimit = feedWith(3_500_000);
  expect(Buffer.byteLength(inLimit, "utf8")).toBeLessThanOrEqual(
    5 * 1024 * 1024,
  );
  const escaped = await importFeed({ name: "Escaped", content: inLimit });
  expect(escaped.status).toBe(200);
  expect(escaped.data.imported).toBe(1);

  // Just past the decoded cap with the same heavy escaping: the decoded
  // check stays authoritative and answers the named error.
  const over = await importFeed({ name: "Over", content: feedWith(5_300_000) });
  expect(over.status).toBe(413);
  expect(over.data.code).toBe("ics-too-large");

  // A client that escapes every character (\uXXXX, six bytes each) pushes
  // even the envelope: the overflow still answers the named contract.
  const envelope = await fetch(base + "/api/calendars/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"name":"Envelope","content":"' + "\\u0041".repeat(5_600_000) + '"}',
  });
  expect(envelope.status).toBe(413);
  expect(((await envelope.json()) as { code?: string }).code).toBe(
    "ics-too-large",
  );
});
