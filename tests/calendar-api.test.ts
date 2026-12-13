import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "./policy-fixture";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";
import type { Calendar, Event } from "../shared/types";

let root: string, server: Server, base: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-calendar-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  await rm(root, { recursive: true, force: true });
});
async function api(path: string, method = "GET", body?: unknown) {
  const res = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}
const timed = {
  starts_at: "2026-12-14T09:00:00Z",
  ends_at: "2026-12-14T10:00:00Z",
};

test("calendars: CRUD, default settings, and the system-only deadline kind", async () => {
  expect((await api("/calendars")).data).toEqual([]);
  const created = await api("/calendars", "POST", {
    name: "Work",
    color: "#34d399",
  });
  expect(created.status).toBe(201);
  expect(created.data).toMatchObject({
    name: "Work",
    color: "#34d399",
    kind: "local",
    read_only: false,
    settings: { deadlinePosition: "end", deadlineMinutes: 30 },
  });
  expect(typeof created.data.id).toBe("string");

  const listed = (await api("/calendars")).data;
  expect(listed.length).toBe(1);
  expect((await api("/calendars", "POST", { name: "" })).status).toBe(400);
  expect(
    (await api("/calendars", "POST", { name: "x", kind: "webcal" })).status,
  ).toBe(400);
  expect((await api("/calendars", "POST", { name: "x", color: "red" })).status)
    .toBe(400);
  // The Deadlines calendar is system-seeded later in the plan.
  expect(
    (await api("/calendars", "POST", { name: "Deadlines", kind: "deadline" }))
      .status,
  ).toBe(400);

  const renamed = await api("/calendars/" + created.data.id, "PATCH", {
    name: "Deep work",
  });
  expect(renamed.status).toBe(200);
  expect(renamed.data.name).toBe("Deep work");
  expect(renamed.data.color).toBe("#34d399");
  expect(
    (await api("/calendars/" + created.data.id, "PATCH", { name: "" })).status,
  ).toBe(400);
  expect((await api("/calendars/nope", "PATCH", { name: "x" })).status).toBe(
    404,
  );

  const removed = await api("/calendars/" + created.data.id, "DELETE");
  expect(removed.status).toBe(200);
  expect((await api("/calendars")).data).toEqual([]);
  expect((await api("/calendars/nope", "DELETE")).status).toBe(404);
});

test("events: CRUD in a local calendar, range filter, stale-revision 409", async () => {
  const calendar = (await api("/calendars", "POST", { name: "Work" })).data;
  const created = await api("/events", "POST", {
    calendar_id: calendar.id,
    title: "Weekly review",
    description: "Plan the week",
    location: "Home",
    ...timed,
  });
  expect(created.status).toBe(201);
  expect(created.data).toMatchObject({
    calendar_id: calendar.id,
    title: "Weekly review",
    description: "Plan the week",
    location: "Home",
    all_day: false,
    timezone: "UTC",
    rrule: null,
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
  });
  expect(typeof created.data.uid).toBe("string");
  expect(typeof created.data.id).toBe("string");

  const inRange = (
    await api("/events?from=2026-12-13T00:00:00Z&to=2026-12-16T00:00:00Z")
  ).data as Event[];
  expect(inRange.map((event) => event.id)).toEqual([created.data.id]);
  expect(
    (await api("/events?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z"))
      .data,
  ).toEqual([]);
  expect(
    (await api("/events?from=not-a-date")).data.error,
  ).toBeTruthy();

  const patched = await api("/events/" + created.data.id, "PATCH", {
    revision: 1,
    title: "Weekly review (moved)",
    starts_at: "2026-12-15T09:00:00+01:00",
    ends_at: "2026-12-15T10:00:00+01:00",
  });
  expect(patched.status).toBe(200);
  expect(patched.data.revision).toBe(2);
  expect(patched.data.title).toBe("Weekly review (moved)");
  expect(patched.data.starts_at).toBe("2026-12-15T09:00:00+01:00");
  expect(patched.data.updated_at >= created.data.updated_at).toBe(true);

  // A stale revision never lands: the row keeps the newer content.
  expect(
    (
      await api("/events/" + created.data.id, "PATCH", {
        revision: 1,
        title: "stale",
      })
    ).status,
  ).toBe(409);
  expect(
    (await api("/events/" + created.data.id, "DELETE", { revision: 1 })).status,
  ).toBe(409);
  expect(((await api("/events/" + created.data.id)).data as Event).title).toBe(
    "Weekly review (moved)",
  );

  expect((await api("/events/nope")).status).toBe(404);
  const removed = await api("/events/" + created.data.id, "DELETE", {
    revision: 2,
  });
  expect(removed.status).toBe(200);
  expect((await api("/events/" + created.data.id)).status).toBe(404);
});

test("events: create validation and list filters (calendar, type, free text)", async () => {
  const a = (await api("/calendars", "POST", { name: "A" })).data;
  const b = (await api("/calendars", "POST", { name: "B" })).data;
  const base = { ...timed };
  expect(
    (await api("/events", "POST", { ...base, title: "", calendar_id: a.id }))
      .status,
  ).toBe(400);
  expect(
    (
      await api("/events", "POST", {
        ...base,
        calendar_id: a.id,
        title: "x",
        starts_at: "not-a-date",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await api("/events", "POST", {
        ...base,
        calendar_id: a.id,
        title: "x",
        ends_at: "2026-12-14T08:00:00Z",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await api("/events", "POST", {
        ...base,
        calendar_id: a.id,
        title: "x",
        timezone: "Mars/Olympus",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await api("/events", "POST", {
        ...base,
        calendar_id: a.id,
        title: "x",
        status: "archived",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await api("/events", "POST", {
        ...base,
        calendar_id: a.id,
        title: "x",
        task_id: "missing-task",
      })
    ).status,
  ).toBe(400);
  expect(
    (await api("/events", "POST", { ...base, title: "x", calendar_id: "nope" }))
      .status,
  ).toBe(404);

  const deep = (
    await api("/events", "POST", {
      ...base,
      calendar_id: a.id,
      title: "Deep work",
      type: "deep-work",
    })
  ).data;
  const meeting = (
    await api("/events", "POST", {
      ...base,
      calendar_id: b.id,
      title: "1:1 with Sam",
    })
  ).data;
  expect(
    ((await api("/events?calendar=" + a.id)).data as Event[]).map((e) => e.id),
  ).toEqual([deep.id]);
  expect(
    ((await api("/events?type=deep-work")).data as Event[]).map((e) => e.id),
  ).toEqual([deep.id]);
  expect(
    ((await api("/events?q=sam")).data as Event[]).map((e) => e.id),
  ).toEqual([meeting.id]);
  // Equal starts fall back to the deterministic title order.
  expect(
    ((await api("/events")).data as Event[]).map((e) => e.id),
  ).toEqual([meeting.id, deep.id]);
});

test("imported calendars refuse event writes; local links of an imported event still move", async () => {
  const local = (await api("/calendars", "POST", { name: "Local" })).data;
  const localEvent = (
    await api("/events", "POST", { ...timed, calendar_id: local.id, title: "Local row" })
  ).data as Event;
  // The ICS import route arrives later in the plan; these are the exact rows
  // it will produce, written straight into the stores so the read-only gates
  // are pinned now.
  const imported: Calendar = {
    id: "cal-imported",
    name: "Feed",
    color: "#6b7280",
    kind: "imported",
    read_only: true,
    settings: { deadlinePosition: "end", deadlineMinutes: 30 },
  };
  const importedEvent: Event = {
    ...localEvent,
    id: "evt-imported",
    calendar_id: "cal-imported",
    uid: "feed-uid-1",
    title: "Feed event",
    source: "https://example.invalid/feed.ics",
    etag: '"abc"',
    revision: 3,
    created_at: "2026-12-13T00:00:00Z",
    updated_at: "2026-12-13T00:00:00Z",
  };
  const listed = (await api("/calendars")).data as Calendar[];
  await mkdir(join(root, "state"), { recursive: true });
  await writeFile(
    join(root, "state", "calendars.json"),
    JSON.stringify([...listed, imported], null, 2) + "\n",
  );
  await writeFile(
    join(root, "state", "events.json"),
    JSON.stringify([localEvent, importedEvent], null, 2) + "\n",
  );

  // Creating a row in an imported calendar is a write-back: refused.
  expect(
    (
      await api("/events", "POST", {
        ...timed,
        calendar_id: "cal-imported",
        title: "x",
      })
    ).status,
  ).toBe(409);
  const remoteWrite = await api("/events/evt-imported", "PATCH", {
    revision: 3,
    title: "Renamed locally",
  });
  expect(remoteWrite.status).toBe(409);
  expect(remoteWrite.data.code).toBe("imported-readonly");
  // A same-value resend is not a feed write, so the local links ride through.
  const linked = await api("/events/evt-imported", "PATCH", {
    revision: 3,
    title: "Feed event",
    note_path: "Meetings/2026-12-14 Feed event.md",
  });
  expect(linked.status).toBe(200);
  expect(linked.data.revision).toBe(4);
  expect(linked.data.note_path).toBe("Meetings/2026-12-14 Feed event.md");
  // Removing the row is not a write-back either; the refresh re-creates it.
  expect(
    (await api("/events/evt-imported", "DELETE", { revision: 4 })).status,
  ).toBe(200);
});

test("the system Deadlines calendar accepts no manual events and is never removed", async () => {
  await mkdir(join(root, "state"), { recursive: true });
  await writeFile(
    join(root, "state", "calendars.json"),
    JSON.stringify(
      [
        {
          id: "cal-deadline",
          name: "Deadlines",
          color: "#6b7280",
          kind: "deadline",
          read_only: false,
          settings: { deadlinePosition: "start", deadlineMinutes: 15 },
        },
      ],
      null,
      2,
    ) + "\n",
  );
  expect(
    (
      await api("/events", "POST", {
        ...timed,
        calendar_id: "cal-deadline",
        title: "manual row",
      })
    ).status,
  ).toBe(409);
  expect((await api("/calendars/cal-deadline", "DELETE")).status).toBe(409);
  // Its settings stay editable — that is the toggle the spec names.
  const patched = await api("/calendars/cal-deadline", "PATCH", {
    settings: { deadlinePosition: "start", deadlineMinutes: 60 },
  });
  expect(patched.status).toBe(200);
  expect(patched.data.settings).toEqual({
    deadlinePosition: "start",
    deadlineMinutes: 60,
  });
});

test("removing a calendar removes its events with it", async () => {
  const calendar = (await api("/calendars", "POST", { name: "Gone soon" })).data;
  const event = (
    await api("/events", "POST", {
      ...timed,
      calendar_id: calendar.id,
      title: "Orphan bait",
    })
  ).data;
  expect((await api("/events/" + event.id)).status).toBe(200);
  expect((await api("/calendars/" + calendar.id, "DELETE")).status).toBe(200);
  expect((await api("/events/" + event.id)).status).toBe(404);
});
