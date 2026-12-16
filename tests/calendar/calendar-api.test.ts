import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import type { Calendar, Event } from "../../shared/types";
import { deadlineSystemCalendar } from "../../shared/types";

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
  // The system Deadlines calendar seeds on boot (Task 10); user CRUD starts
  // from exactly that one row.
  expect((await api("/calendars")).data).toEqual([deadlineSystemCalendar()]);
  const created = await api("/calendars", "POST", {
    name: "Work",
    color: "#34d399",
  });
  expect(created.status).toBe(201);
  expect(created.data).toMatchObject({
    name: "Work",
    color: "#34d399",
    kind: "local",
    revision: 1,
    read_only: false,
    settings: { deadlinePosition: "end", deadlineMinutes: 30 },
  });
  expect(typeof created.data.id).toBe("string");

  const listed = (await api("/calendars")).data as Calendar[];
  expect(listed.filter((calendar) => calendar.kind !== "deadline").length).toBe(
    1,
  );
  expect((await api("/calendars", "POST", { name: "" })).status).toBe(400);
  expect(
    (await api("/calendars", "POST", { name: "x", kind: "webcal" })).status,
  ).toBe(400);
  // Untyped JSON can carry explicit null too: the server's undefined-only
  // default rejects it, and the demo double must behave identically.
  expect(
    (await api("/calendars", "POST", { name: "x", kind: null })).status,
  ).toBe(400);
  expect(
    (await api("/calendars", "POST", { name: "x", color: "red" })).status,
  ).toBe(400);
  // The Deadlines calendar is system-seeded later in the plan.
  expect(
    (await api("/calendars", "POST", { name: "Deadlines", kind: "deadline" }))
      .status,
  ).toBe(400);

  // Every calendar mutation carries a revision: a correct one lands.
  const renamed = await api("/calendars/" + created.data.id, "PATCH", {
    revision: 1,
    name: "Deep work",
  });
  expect(renamed.status).toBe(200);
  expect(renamed.data.name).toBe("Deep work");
  expect(renamed.data.revision).toBe(2);
  // Absent and stale revisions answer 409 and keep the stored row verbatim.
  const absent = await api("/calendars/" + created.data.id, "PATCH", {
    name: "Unversioned write",
  });
  expect(absent.status).toBe(409);
  expect(absent.data.code).toBe("calendar-changed");
  const stale = await api("/calendars/" + created.data.id, "PATCH", {
    revision: 1,
    name: "Stale write",
  });
  expect(stale.status).toBe(409);
  expect(stale.data.code).toBe("calendar-changed");
  expect(
    ((await api("/calendars")).data as Calendar[]).filter(
      (calendar) => calendar.kind !== "deadline",
    ),
  ).toEqual([expect.objectContaining({ name: "Deep work", revision: 2 })]);
  expect(
    (
      await api("/calendars/" + created.data.id, "PATCH", {
        revision: 2,
        name: "",
      })
    ).status,
  ).toBe(400);
  expect(
    (await api("/calendars/nope", "PATCH", { revision: 1, name: "x" })).status,
  ).toBe(404);

  const removed = await api("/calendars/" + created.data.id, "DELETE", {
    revision: 2,
  });
  expect(removed.status).toBe(200);
  // The system calendar survives a user calendar's delete; user rows are gone.
  expect((await api("/calendars")).data).toEqual([deadlineSystemCalendar()]);
  expect((await api("/calendars/nope", "DELETE", { revision: 1 })).status).toBe(
    404,
  );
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
  expect((await api("/events?from=not-a-date")).data.error).toBeTruthy();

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
  expect(
    (
      await api("/events/" + created.data.id, "PATCH", {
        revision: 1,
        title: "x",
      })
    ).data.code,
  ).toBe("event-changed");
  expect(
    (await api("/events/" + created.data.id, "DELETE", { revision: 1 })).data
      .code,
  ).toBe("event-changed");
  // DELETE revisions ride the body only: a query token is not a supported
  // fallback (express query values are strings and can never match), so the
  // row survives and the conflict code names the contract.
  const queryFallback = await api(
    "/events/" + created.data.id + "?revision=2",
    "DELETE",
  );
  expect(queryFallback.status).toBe(409);
  expect(queryFallback.data.code).toBe("event-changed");
  // A malformed (string) body revision can never match the numeric one.
  const malformed = await api("/events/" + created.data.id, "DELETE", {
    revision: "2",
  });
  expect(malformed.status).toBe(409);
  expect(malformed.data.code).toBe("event-changed");
  expect(
    ((await api("/events/" + created.data.id)).data as Event).revision,
  ).toBe(2);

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
  // Timed events store an absolute instant: a floating local timestamp and a
  // date-only value are both refused even though Date.parse accepts them.
  expect(
    (
      await api("/events", "POST", {
        ...base,
        calendar_id: a.id,
        title: "x",
        starts_at: "2026-12-14T09:00:00",
        ends_at: "2026-12-14T10:00:00Z",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await api("/events", "POST", {
        ...base,
        calendar_id: a.id,
        title: "x",
        starts_at: "2026-12-14",
        ends_at: "2026-12-14T10:00:00Z",
      })
    ).status,
  ).toBe(400);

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
  expect(((await api("/events")).data as Event[]).map((e) => e.id)).toEqual([
    meeting.id,
    deep.id,
  ]);
});

test("events: all-day rows keep date values; timed rows demand offset instants on every update", async () => {
  const calendar = (await api("/calendars", "POST", { name: "Shapes" })).data;
  const allDay = await api("/events", "POST", {
    calendar_id: calendar.id,
    title: "School run",
    starts_at: "2026-12-14", // date-only values are all-day only
    ends_at: "2026-12-14",
    all_day: true,
  });
  expect(allDay.status).toBe(201);
  expect(allDay.data.starts_at).toBe("2026-12-14");
  // An offset instant is equally acceptable for an all-day row.
  const allDayInstant = await api("/events", "POST", {
    calendar_id: calendar.id,
    title: "Allday instant",
    starts_at: "2026-12-15T00:00:00Z",
    ends_at: "2026-12-15T23:59:59Z",
    all_day: true,
  });
  expect(allDayInstant.status).toBe(201);

  // The shape merge is validated on update too: flipping all_day off while
  // the stored times are date-only is refused, and the row is unchanged.
  const flipped = await api("/events/" + allDay.data.id, "PATCH", {
    revision: 1,
    all_day: false,
  });
  expect(flipped.status).toBe(400);
  expect(
    ((await api("/events/" + allDay.data.id)).data as Event).starts_at,
  ).toBe("2026-12-14");
  expect(
    ((await api("/events/" + allDay.data.id)).data as Event).revision,
  ).toBe(1);

  // A timed event accepts offset times, refuses a floated or date-only retouch,
  // and keeps its row on the failures.
  const timedRow = (
    await api("/events", "POST", {
      calendar_id: calendar.id,
      title: "Deep work",
      starts_at: "2026-12-16T09:00:00Z",
      ends_at: "2026-12-16T10:00:00Z",
    })
  ).data;
  const allDayFlip = await api("/events/" + timedRow.id, "PATCH", {
    revision: 1,
    all_day: true,
    starts_at: "2026-12-16",
    ends_at: "2026-12-16",
  });
  expect(allDayFlip.status).toBe(200);
  expect(allDayFlip.data.starts_at).toBe("2026-12-16");
  // ... and back to timed with explicit instants.
  const backToTimed = await api("/events/" + timedRow.id, "PATCH", {
    revision: 2,
    all_day: false,
    starts_at: "2026-12-17T09:00:00+01:00",
    ends_at: "2026-12-17T10:00:00+01:00",
  });
  expect(backToTimed.status).toBe(200);
  expect(backToTimed.data.starts_at).toBe("2026-12-17T09:00:00+01:00");
  for (const starts_at of ["2026-12-18T09:00:00", "2026-12-18"]) {
    const refused = await api("/events/" + timedRow.id, "PATCH", {
      revision: backToTimed.data.revision,
      starts_at,
      ends_at: "2026-12-18T10:00:00Z",
    });
    expect(refused.status).toBe(400);
    expect(
      ((await api("/events/" + timedRow.id)).data as Event).starts_at,
    ).toBe("2026-12-17T09:00:00+01:00");
  }
  // A valid positive offset beyond Z still lands (Nepal's +05:45).
  const nepal = await api("/events/" + timedRow.id, "PATCH", {
    revision: backToTimed.data.revision,
    starts_at: "2026-12-18T09:00:00+05:45",
    ends_at: "2026-12-18T10:00:00+05:45",
  });
  expect(nepal.status).toBe(200);
  expect(nepal.data.starts_at).toBe("2026-12-18T09:00:00+05:45");
});

test("imported calendars refuse event writes; local links of an imported event still move", async () => {
  const local = (await api("/calendars", "POST", { name: "Local" })).data;
  const localEvent = (
    await api("/events", "POST", {
      ...timed,
      calendar_id: local.id,
      title: "Local row",
    })
  ).data as Event;
  // The ICS import route arrives later in the plan; these are the exact rows
  // it will produce, written straight into the stores so the read-only gates
  // are pinned now.
  const imported: Calendar = {
    id: "cal-imported",
    name: "Feed",
    color: "#6b7280",
    kind: "imported",
    revision: 1,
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
  // An imported row is read-only, deletion included: even the current
  // revision is refused with the named code and the row survives verbatim.
  const removed = await api("/events/evt-imported", "DELETE", { revision: 4 });
  expect(removed.status).toBe(409);
  expect(removed.data.code).toBe("imported-readonly");
  const survivor = (await api("/events/evt-imported")).data as Event;
  expect(survivor.title).toBe("Feed event");
  expect(survivor.note_path).toBe("Meetings/2026-12-14 Feed event.md");
  expect(survivor.revision).toBe(4);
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
          revision: 1,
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
  // Its settings stay editable — that is the toggle the spec names — but the
  // edit still carries a revision like every other calendar mutation.
  const patched = await api("/calendars/cal-deadline", "PATCH", {
    settings: { deadlinePosition: "start", deadlineMinutes: 60 },
  });
  expect(patched.status).toBe(409);
  expect(patched.data.code).toBe("calendar-changed");
  const versioned = await api("/calendars/cal-deadline", "PATCH", {
    revision: 1,
    settings: { deadlinePosition: "start", deadlineMinutes: 60 },
  });
  expect(versioned.status).toBe(200);
  expect(versioned.data.settings).toEqual({
    deadlinePosition: "start",
    deadlineMinutes: 60,
  });
  expect(versioned.data.revision).toBe(2);
  // The system kind is refused even with a valid revision token.
  const removeVersioned = await api("/calendars/cal-deadline", "DELETE", {
    revision: 2,
  });
  expect(removeVersioned.status).toBe(409);
  expect(removeVersioned.data.code).toBe("deadline-readonly");
});

test("removing a calendar removes its events with it", async () => {
  const calendar = (await api("/calendars", "POST", { name: "Gone soon" }))
    .data;
  const event = (
    await api("/events", "POST", {
      ...timed,
      calendar_id: calendar.id,
      title: "Orphan bait",
    })
  ).data;
  expect((await api("/events/" + event.id)).status).toBe(200);
  // A stale revision refuses the cascade and keeps the calendar and its rows.
  const stale = await api("/calendars/" + calendar.id, "DELETE", {
    revision: 9,
  });
  expect(stale.status).toBe(409);
  expect(stale.data.code).toBe("calendar-changed");
  expect((await api("/events/" + event.id)).status).toBe(200);
  expect(
    (await api("/calendars/" + calendar.id, "DELETE", { revision: 1 })).status,
  ).toBe(200);
  expect((await api("/events/" + event.id)).status).toBe(404);
});

test("legacy calendar rows without a revision normalize; unversioned writes are refused and events survive", async () => {
  const kept = (await api("/calendars", "POST", { name: "Kept" })).data;
  const template = (
    await api("/events", "POST", {
      ...timed,
      calendar_id: kept.id,
      title: "Template",
    })
  ).data as Event;
  // Seed the reviewed-base Calendar shape (no revision field at all), the
  // way an upgraded store carries it, next to an already-versioned row; an
  // event is linked to the legacy calendar so survival is observable.
  const legacy = {
    id: "cal-legacy",
    name: "Legacy calendar",
    color: "#6b7280",
    kind: "local",
    read_only: false,
    settings: { deadlinePosition: "end", deadlineMinutes: 30 },
  };
  const legacyEvent = {
    ...template,
    id: "evt-legacy",
    calendar_id: "cal-legacy",
    title: "Legacy event",
    revision: 1,
  };
  const listed = (await api("/calendars")).data as Calendar[];
  await mkdir(join(root, "state"), { recursive: true });
  await writeFile(
    join(root, "state", "calendars.json"),
    JSON.stringify([...listed, legacy], null, 2) + "\n",
  );
  await writeFile(
    join(root, "state", "events.json"),
    JSON.stringify([template, legacyEvent], null, 2) + "\n",
  );

  // The complete row reads back with its stable initial revision.
  const rows = (await api("/calendars")).data as Calendar[];
  const legacyRow = rows.find((row) => row.id === "cal-legacy") as Calendar;
  expect(legacyRow.revision).toBe(1);
  expect(legacyRow).toMatchObject({
    id: "cal-legacy",
    name: "Legacy calendar",
    color: "#6b7280",
    kind: "local",
    read_only: false,
    settings: { deadlinePosition: "end", deadlineMinutes: 30 },
  });
  // The already-versioned sibling row passes through untouched.
  expect(rows.find((row) => row.id === kept.id)?.revision).toBe(1);

  // The N1 regression: missing-on-both-sides must never authorize a write.
  const absentPatch = await api("/calendars/cal-legacy", "PATCH", {
    name: "Unversioned write",
  });
  expect(absentPatch.status).toBe(409);
  expect(absentPatch.data.code).toBe("calendar-changed");
  const absentDelete = await api("/calendars/cal-legacy", "DELETE");
  expect(absentDelete.status).toBe(409);
  expect(absentDelete.data.code).toBe("calendar-changed");
  expect((await api("/events/evt-legacy")).data).toMatchObject({
    id: "evt-legacy",
    revision: 1,
  });

  // A versioned mutation lands and persists through the normal write path.
  const versioned = await api("/calendars/cal-legacy", "PATCH", {
    revision: 1,
    name: "Legacy renamed",
  });
  expect(versioned.status).toBe(200);
  expect(versioned.data.revision).toBe(2);
  expect(
    ((await api("/calendars")).data as Calendar[]).find(
      (row) => row.id === "cal-legacy",
    )?.revision,
  ).toBe(2);

  // Stale tokens (and malformed ones, which can never match the numeric
  // revision) are refused, and the rejected deletion leaves the event alive.
  const staleDelete = await api("/calendars/cal-legacy", "DELETE", {
    revision: 1,
  });
  expect(staleDelete.status).toBe(409);
  expect(staleDelete.data.code).toBe("calendar-changed");
  const malformedPatch = await api("/calendars/cal-legacy", "PATCH", {
    revision: "2",
    name: "Malformed write",
  });
  expect(malformedPatch.status).toBe(409);
  expect(malformedPatch.data.code).toBe("calendar-changed");
  expect((await api("/events/evt-legacy")).status).toBe(200);
});

test("stored calendar rows with a malformed revision are rejected, not guessed", async () => {
  const local = (await api("/calendars", "POST", { name: "Local one" })).data;
  await mkdir(join(root, "state"), { recursive: true });
  await writeFile(
    join(root, "state", "calendars.json"),
    // A stored revision that exists but is unusable is state corruption:
    // the loader may not invent a number for it.
    JSON.stringify([{ ...local, revision: "1" }], null, 2) + "\n",
  );
  const listed = await api("/calendars");
  expect(listed.status).toBe(500);
  expect(listed.data.code).toBe("state-corrupted");
  // The same corruption is enforced on paths that resolve calendar rows.
  const create = await api("/events", "POST", {
    ...timed,
    calendar_id: local.id,
    title: "Blocked",
  });
  expect(create.status).toBe(500);
  expect(create.data.code).toBe("state-corrupted");
});

test("a reversed range answers an empty listing, never a spanning event's bounds (Task 11 fix)", async () => {
  const calendar = (await api("/calendars", "POST", { name: "Work" })).data;
  await api("/events", "POST", {
    calendar_id: calendar.id,
    title: "Spanning",
    // Long enough to cover both sides of the reversed pair, which the old
    // overlap arithmetic (end >= from, start <= to) would have returned.
    starts_at: "2026-12-01T00:00:00Z",
    ends_at: "2026-12-31T00:00:00Z",
  });
  const forward = await api("/events?from=2026-12-14&to=2026-12-20");
  expect(forward.status).toBe(200);
  expect((forward.data as unknown[]).length).toBe(1);
  const reversed = await api("/events?from=2026-12-20&to=2026-12-14");
  expect(reversed.status).toBe(200);
  expect(reversed.data).toEqual([]);
});
