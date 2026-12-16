import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { DEMO_STORAGE_KEY, createDemoApi } from "../../src/client/demo";
import type { Calendar, Event, Task } from "../../shared/types";
import { deadlineSystemCalendar } from "../../shared/types";

let root: string, server: Server, base: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-deadlines-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  // The runner's /tmp churn has raced this removal before (the series-edit
  // teardown documents it); retries wait out a straggler store write.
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
const setDue = (id: string, body: unknown) =>
  api("/tasks/" + id + "/due", "POST", body);
const allEvents = async (): Promise<Event[]> =>
  (await api("/events")).data as Event[];
const taskDeadlineRows = async (taskId: string): Promise<Event[]> =>
  (await allEvents()).filter((row) => row.task_id === taskId);

test("the Deadlines calendar seeds once and stays generated-only", async () => {
  const listed = (await api("/calendars")).data as Calendar[];
  expect(listed).toEqual([deadlineSystemCalendar()]);
  expect(listed[0]).toEqual({
    id: "deadlines",
    name: "Deadlines",
    color: "#dc2626",
    kind: "deadline",
    revision: 1,
    read_only: true,
    settings: { deadlinePosition: "end", deadlineMinutes: 30 },
  });

  // No manual events, no second write path of any kind.
  const manual = await api("/events", "POST", {
    calendar_id: "deadlines",
    title: "manual row",
    starts_at: "2026-12-14T09:00:00Z",
    ends_at: "2026-12-14T10:00:00Z",
  });
  expect(manual.status).toBe(409);
  expect((manual.data as { code?: string }).code).toBe("deadline-readonly");
  const patched = await api("/events/nope", "PATCH", {
    revision: 1,
    title: "Renamed row",
  });
  expect(patched.status).toBe(404);
  expect(
    (await api("/calendars/deadlines", "DELETE", { revision: 1 })).status,
  ).toBe(409);

  // An import never lands in it: a feed creates its own imported calendar,
  // the system row survives verbatim beside it.
  const imported = await api("/calendars/import", "POST", {
    name: "Feed",
    content: [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:feed-1@example",
      "DTSTART:20261214T090000Z",
      "DTEND:20261214T100000Z",
      "SUMMARY:Feed row",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n"),
  });
  expect(imported.status).toBe(200);
  const after = (await api("/calendars")).data as Calendar[];
  expect(
    after
      .map((calendar) => calendar.kind)
      .sort()
      .join(","),
  ).toBe("deadline,imported");
  expect(
    ((await allEvents()) as Event[]).filter(
      (row) => row.calendar_id === "deadlines",
    ),
  ).toEqual([]);
});

test("setting a due upserts exactly one row; moving moves it; clearing removes it", async () => {
  const task = (await api("/tasks", "POST", { title: "File report" }))
    .data as Task;

  // Date-only due → one all-day row spanning the due date.
  const dated = (
    await setDue(task.id, { dueAt: "2026-12-24", dueAllDay: true, revision: 1 })
  ).data as Task;
  expect(dated.dueAt).toBe("2026-12-24");
  let rows = await taskDeadlineRows(task.id);
  expect(rows).toHaveLength(1);
  const row = rows[0];
  expect(row).toMatchObject({
    calendar_id: "deadlines",
    uid: `deadline:${task.id}`,
    title: "File report",
    description: "",
    location: "",
    starts_at: "2026-12-24",
    ends_at: "2026-12-24",
    all_day: true,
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
    task_id: task.id,
    note_path: null,
  });

  // Moving the due moves the row (same identity): the due date anchors the
  // end under the default mapping (end, 30 minutes).
  const moved = (
    await setDue(task.id, {
      dueAt: "2026-12-26T17:30:00+01:00",
      dueAllDay: false,
      revision: dated.revision,
    })
  ).data as Task;
  rows = await taskDeadlineRows(task.id);
  expect(rows).toHaveLength(1);
  expect(rows[0].id).toBe(row.id);
  expect(rows[0]).toMatchObject({
    starts_at: "2026-12-26T16:00:00.000Z",
    ends_at: "2026-12-26T17:30:00+01:00",
    all_day: false,
    revision: 2,
  });
  expect(moved.dueAt).toBe("2026-12-26T17:30:00+01:00");

  // The same due again writes nothing: one row, unchanged revision.
  const again = (
    await setDue(task.id, {
      dueAt: "2026-12-26T17:30:00+01:00",
      dueAllDay: false,
      revision: moved.revision,
    })
  ).data as Task;
  rows = await taskDeadlineRows(task.id);
  expect(rows).toHaveLength(1);
  expect(rows[0].revision).toBe(2);
  expect(rows[0].id).toBe(row.id);
  expect(again.revision).toBe(4);

  // Clearing the due removes the derived row.
  const cleared = (
    await setDue(task.id, {
      dueAt: null,
      dueAllDay: false,
      revision: again.revision,
    })
  ).data as Task;
  expect(cleared.dueAt).toBe(null);
  expect(cleared.dueAllDay).toBe(false);
  expect(await taskDeadlineRows(task.id)).toEqual([]);
});

test("the mapping follows the Deadlines calendar settings: both positions and every duration", async () => {
  const deadline = ((await api("/calendars")).data as Calendar[]).find(
    (calendar) => calendar.kind === "deadline",
  ) as Calendar;

  // Default mapping: the due is the END of a 30-minute block.
  const first = (await api("/tasks", "POST", { title: "Default mapping" }))
    .data as Task;
  await setDue(first.id, {
    dueAt: "2026-12-25T09:00:00Z",
    dueAllDay: false,
    revision: first.revision,
  });
  expect((await taskDeadlineRows(first.id))[0]).toMatchObject({
    starts_at: "2026-12-25T08:30:00.000Z",
    ends_at: "2026-12-25T09:00:00Z",
  });

  // Switch to the anchored start with a 15-minute block: the patch itself
  // re-derives the stored rows (finding 3), and a new write uses the same
  // mapping.
  const patched = await api("/calendars/" + deadline.id, "PATCH", {
    settings: { deadlinePosition: "start", deadlineMinutes: 15 },
    revision: deadline.revision,
  });
  expect(patched.status).toBe(200);
  const second = (await api("/tasks", "POST", { title: "Start mapping" }))
    .data as Task;
  await setDue(second.id, {
    dueAt: "2026-12-25T09:00:00Z",
    dueAllDay: false,
    revision: second.revision,
  });
  expect((await taskDeadlineRows(second.id))[0]).toMatchObject({
    starts_at: "2026-12-25T09:00:00Z",
    ends_at: "2026-12-25T09:15:00.000Z",
  });

  // A 60-minute block after a second settings write.
  const grown = await api("/calendars/" + deadline.id, "PATCH", {
    settings: { deadlinePosition: "start", deadlineMinutes: 60 },
    revision: (patched.data as Calendar).revision,
  });
  expect(grown.status).toBe(200);
  const third = (await api("/tasks", "POST", { title: "Hour block" }))
    .data as Task;
  const thirdDated = (
    await setDue(third.id, {
      dueAt: "2026-12-25T09:00:00Z",
      dueAllDay: false,
      revision: third.revision,
    })
  ).data as Task;
  expect(thirdDated.revision).toBe(2);
  expect((await taskDeadlineRows(third.id))[0]).toMatchObject({
    starts_at: "2026-12-25T09:00:00Z",
    ends_at: "2026-12-25T10:00:00.000Z",
  });

  // A date-only due is the whole day regardless of the mapping.
  await setDue(third.id, {
    dueAt: "2026-12-30",
    dueAllDay: true,
    revision: thirdDated.revision,
  });
  expect((await taskDeadlineRows(third.id))[0]).toMatchObject({
    starts_at: "2026-12-30",
    ends_at: "2026-12-30",
    all_day: true,
  });
});

test("a mapping change re-derives the existing timed row; date-only rows stand untouched", async () => {
  const deadline = ((await api("/calendars")).data as Calendar[]).find(
    (calendar) => calendar.kind === "deadline",
  ) as Calendar;

  // One timed row (default mapping: the due ends the 30-minute block) and
  // one all-day mapping-independent row, both created before the change.
  const timed = (await api("/tasks", "POST", { title: "Existing timed" }))
    .data as Task;
  await setDue(timed.id, {
    dueAt: "2026-12-26T09:00:00Z",
    dueAllDay: false,
    revision: timed.revision,
  });
  const wholeDay = (
    await api("/tasks", "POST", { title: "Existing whole day" })
  ).data as Task;
  await setDue(wholeDay.id, {
    dueAt: "2026-12-27",
    dueAllDay: true,
    revision: wholeDay.revision,
  });
  const before = (await taskDeadlineRows(timed.id))[0];
  expect(before).toMatchObject({
    starts_at: "2026-12-26T08:30:00.000Z",
    ends_at: "2026-12-26T09:00:00Z",
    all_day: false,
    revision: 1,
  });

  const patched = await api("/calendars/" + deadline.id, "PATCH", {
    settings: { deadlinePosition: "start", deadlineMinutes: 15 },
    revision: deadline.revision,
  });
  expect(patched.status).toBe(200);

  // The row moves to the new mapping NOW, keeping its identity, and the
  // authoritative due date is untouched by the mapping change.
  const after = (await taskDeadlineRows(timed.id))[0];
  expect(after.id).toBe(before.id);
  expect(after).toMatchObject({
    starts_at: "2026-12-26T09:00:00Z",
    ends_at: "2026-12-26T09:15:00.000Z",
    all_day: false,
    revision: 2,
    task_id: timed.id,
  });
  expect(
    ((await api("/tasks")).data as Task[]).find((t) => t.id === timed.id)
      ?.dueAt,
  ).toBe("2026-12-26T09:00:00Z");

  // The mapping-independent row stands: same identity, dates, revision.
  const stillAllDay = (await taskDeadlineRows(wholeDay.id))[0];
  expect(stillAllDay).toMatchObject({
    starts_at: "2026-12-27",
    ends_at: "2026-12-27",
    all_day: true,
    revision: 1,
  });
});

test("a done task hides its row without losing it; reopening restores it untouched", async () => {
  const task = (
    await api("/tasks", "POST", { title: "Hiding row", brief: "Will finish" })
  ).data as Task;
  await setDue(task.id, {
    dueAt: "2026-12-24",
    dueAllDay: true,
    revision: task.revision,
  });
  const before = (await taskDeadlineRows(task.id))[0];
  expect(before.revision).toBe(1);

  // inbox → ready → in progress → done (the board's transition gates).
  const ready = await api("/tasks/" + task.id, "PATCH", {
    revision: 2,
    status: "ready",
  });
  expect(ready.status).toBe(200);
  const doing = await api("/tasks/" + task.id, "PATCH", {
    revision: 3,
    status: "doing",
  });
  expect(doing.status).toBe(200);
  const done = await api("/tasks/" + task.id, "PATCH", {
    revision: 4,
    status: "done",
    outcome: "Finished",
  });
  expect(done.status).toBe(200);

  // Done: the due date is kept, the row is hidden — filtered lists and the
  // plain events listing answer the same.
  const stored = (done.data as Task).dueAt;
  expect(stored).toBe("2026-12-24");
  expect((await api("/events?calendar=deadlines")).data).toEqual([]);
  expect(await taskDeadlineRows(task.id)).toEqual([]);

  // Reopening restores the same row, unchanged in body and revision.
  const reopened = await api("/tasks/" + task.id, "PATCH", {
    revision: 5,
    status: "ready",
  });
  expect(reopened.status).toBe(200);
  const restored = await taskDeadlineRows(task.id);
  expect(restored).toHaveLength(1);
  expect(restored[0]).toEqual(before);
});

test("the row follows the task's title, and events routes are not its write path", async () => {
  const task = (await api("/tasks", "POST", { title: "Original title" }))
    .data as Task;
  await setDue(task.id, {
    dueAt: "2026-12-24",
    dueAllDay: true,
    revision: task.revision,
  });
  const row = (await taskDeadlineRows(task.id))[0];

  const renamed = await api("/tasks/" + task.id, "PATCH", {
    revision: 2,
    title: "Renamed report",
  });
  expect(renamed.status).toBe(200);
  const rows = await taskDeadlineRows(task.id);
  expect(rows).toHaveLength(1);
  expect(rows[0].id).toBe(row.id);
  expect(rows[0]).toMatchObject({ title: "Renamed report", revision: 2 });

  // The row cannot be edited or deleted as an event: its only write path is
  // the task's due route.
  const edited = await api("/events/" + row.id, "PATCH", {
    revision: row.revision,
    title: "Edited directly",
  });
  expect(edited.status).toBe(409);
  expect((edited.data as { code?: string }).code).toBe("deadline-readonly");
  const removed = await api("/events/" + row.id, "DELETE", {
    revision: row.revision,
  });
  expect(removed.status).toBe(409);
  expect((removed.data as { code?: string }).code).toBe("deadline-readonly");
  expect(await taskDeadlineRows(task.id)).toHaveLength(1);
});

test("a store written before Task 10 gains the calendar and its rows on boot", async () => {
  const legacyRoot = await mkdtemp(join(tmpdir(), "agent-os-deadline-legacy-"));
  seedReviewedPolicySync(legacyRoot);
  // A pre-Task-10 tasks row with a due date, a stray event linked to the
  // system calendar but to no task, and no calendar store at all.
  await mkdir(join(legacyRoot, "state"), { recursive: true });
  await writeFile(
    join(legacyRoot, "state", "tasks.json"),
    JSON.stringify(
      [
        {
          id: "legacy-dated",
          title: "Legacy dated task",
          brief: "Stored before the rows existed",
          status: "ready",
          outcome: "",
          revision: 1,
          dueAt: "2026-12-24",
          dueAllDay: true,
        },
        {
          id: "legacy-plain",
          title: "Legacy undated task",
          brief: "No due date",
          status: "inbox",
          outcome: "",
          revision: 1,
        },
      ],
      null,
      2,
    ) + "\n",
  );
  const now = "2026-12-13T00:00:00Z";
  await writeFile(
    join(legacyRoot, "state", "events.json"),
    JSON.stringify(
      [
        {
          id: "stray",
          calendar_id: "deadlines",
          uid: "stray",
          title: "Stray row",
          description: "",
          location: "",
          starts_at: "2026-12-24",
          ends_at: "2026-12-24",
          all_day: true,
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
          created_at: now,
          updated_at: now,
        },
      ],
      null,
      2,
    ) + "\n",
  );
  const legacyServer = createApp(legacyRoot).listen(0, "127.0.0.1");
  try {
    await new Promise<void>((r) => legacyServer.once("listening", r));
    base = `http://127.0.0.1:${(legacyServer.address() as { port: number }).port}`;

    expect((await api("/calendars")).data).toEqual([deadlineSystemCalendar()]);
    const rows = (await allEvents()) as Event[];
    // The undated task has no row, the dated task derives exactly one, and
    // a row linked to no task is not a row (hidden at read).
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      calendar_id: "deadlines",
      uid: "deadline:legacy-dated",
      title: "Legacy dated task",
      starts_at: "2026-12-24",
      ends_at: "2026-12-24",
      all_day: true,
      task_id: "legacy-dated",
    });
  } finally {
    await new Promise<void>((r, j) =>
      legacyServer.close((e) => (e ? j(e) : r())),
    );
    await rm(legacyRoot, { recursive: true, force: true });
  }
});

test("a pre-Task-10 demo state gains its dated tasks' rows on load, once and stably", async () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
  const stale = createDemoApi(storage) as {
    tasks(): Promise<unknown>;
  };
  await stale.tasks(); // materialize the pre-edit fixture storage

  // Rewrite the persisted v7 state as a pre-Task-10 store: no system
  // calendar, no events, one dated task plus the undated visitor tasks.
  const stored = JSON.parse(data.get(DEMO_STORAGE_KEY) ?? "{}") as Record<
    string,
    unknown
  >;
  stored.calendars = [];
  stored.events = [];
  stored.tasks = [
    {
      id: "legacy-dated",
      title: "Legacy demo due",
      brief: "Stored before the rows existed",
      status: "ready",
      outcome: "",
      revision: 1,
      dueAt: "2026-12-24",
      dueAllDay: true,
    },
    {
      id: "legacy-plain",
      title: "Legacy undated demo task",
      brief: "No due date",
      status: "inbox",
      outcome: "",
      revision: 1,
    },
  ];
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(stored));

  const demo = createDemoApi(storage) as {
    listEvents(options?: {
      from?: string;
    }): Promise<
      Array<{ id: string; task_id: string | null; calendar_id: string }>
    >;
    listCalendars(): Promise<Array<{ id: string; kind: string }>>;
  };

  // The upgrade is effective on the very first read — before any due or
  // task write — and the derived row never disappears between reads.
  const firstRows = (await demo.listEvents({})).filter(
    (row) => row.task_id === "legacy-dated",
  );
  expect(firstRows).toHaveLength(1);
  const first = firstRows[0];
  const calendars = await demo.listCalendars();
  expect(calendars.some((calendar) => calendar.kind === "deadline")).toBe(true);
  expect(first.calendar_id).toBe(
    calendars.find((calendar) => calendar.kind === "deadline")?.id,
  );

  // A second load reconciles nothing: the row keeps the generated identity.
  const secondRows = (await demo.listEvents({})).filter(
    (row) => row.task_id === "legacy-dated",
  );
  expect(secondRows).toHaveLength(1);
  expect(secondRows[0].id).toBe(first.id);
});
