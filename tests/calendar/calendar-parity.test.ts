/**
 * Calendar-surface parity harness (review fix 5): ONE set of scenarios runs
 * against the real HTTP routes and against the demo double, and each must
 * answer the same status, message, code and leave byte-comparable storage
 * behind. Rule drift fails here because both backends execute the same
 * scenario steps and the results are compared verbatim.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { DEMO_STORAGE_KEY, createDemoApi } from "../../src/client/demo";
import type { Calendar, Event, Task } from "../../shared/types";

let root: string, server: Server, base: string;
let data: Map<string, string>,
  storage: StoragePair,
  demo: ReturnType<typeof createDemoApi>;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-parity-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  data = new Map<string, string>();
  storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
  demo = createDemoApi(storage);
  await demo.tasks(); // materialize the demo fixture storage
});
afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  await rm(root, { recursive: true, force: true });
});

type StoragePair = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

type Failure = { ok: false; status: number; error: string; code?: string };
type Success = { ok: true; value: unknown };
type Outcome = Success | Failure;
type Op<T> = Promise<Outcome & { value?: T }>;

class HttpFailure extends Error {
  constructor(
    readonly status: number,
    readonly message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** Every scenario step speaks this one surface; both backends implement it. */
type Client = {
  createCalendar(input: Record<string, unknown>): Op<Calendar>;
  updateCalendar(
    calendar: Calendar,
    changes: Record<string, unknown>,
  ): Op<Calendar>;
  /** Raw PATCH for parity cases the typed client cannot express (no revision). */
  patchCalendarRaw(id: string, body: Record<string, unknown>): Op<Calendar>;
  deleteCalendar(calendar: Calendar): Op<{ id: string }>;
  deleteCalendarRaw(
    id: string,
    body?: Record<string, unknown>,
  ): Op<{ id: string }>;
  createEvent(input: Record<string, unknown>): Op<Event>;
  updateEvent(event: Event, changes: Record<string, unknown>): Op<Event>;
  deleteEvent(event: Event): Op<{ id: string }>;
  createTask(title: string, brief: string): Op<Task>;
  updateTask(task: Task, changes: Record<string, unknown>): Op<Task>;
  listCalendars(): Op<Calendar[]>;
  setTaskDue(task: Task, dueAt: string | null, dueAllDay: boolean): Op<Task>;
  listEventsBadRange(from: string): Op<unknown>;
  /** Raw store seeding for rows no API can create (system deadline kind). */
  injectCalendar(row: Record<string, unknown>): Promise<void>;
  injectEvent(row: Record<string, unknown>): Promise<void>;
  digest(): Promise<{
    calendars: unknown[];
    events: unknown[];
    tasks: unknown[];
  }>;
};

async function httpJson<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const res = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await res.json();
  if (!res.ok)
    throw new HttpFailure(
      res.status,
      payload.error as string,
      payload.code as string | undefined,
    );
  return payload as T;
}

const http: Client = {
  async createCalendar(input) {
    try {
      return {
        ok: true,
        value: await httpJson<Calendar>("/calendars", "POST", input),
      };
    } catch (error) {
      return httpFailure(error);
    }
  },
  async updateCalendar(calendar, changes) {
    return outcome(() =>
      httpJson<Calendar>(
        "/calendars/" + encodeURIComponent(calendar.id),
        "PATCH",
        { ...changes, revision: calendar.revision },
      ),
    );
  },
  async patchCalendarRaw(id, body) {
    return outcome(() =>
      httpJson<Calendar>("/calendars/" + encodeURIComponent(id), "PATCH", body),
    );
  },
  async deleteCalendar(calendar) {
    return outcome(() =>
      httpJson<{ id: string }>(
        "/calendars/" + encodeURIComponent(calendar.id),
        "DELETE",
        { revision: calendar.revision },
      ),
    );
  },
  async deleteCalendarRaw(id, body) {
    return outcome(() =>
      httpJson<{ id: string }>(
        "/calendars/" + encodeURIComponent(id),
        "DELETE",
        body,
      ),
    );
  },
  async createEvent(input) {
    return outcome(() => httpJson<Event>("/events", "POST", input));
  },
  async updateEvent(event, changes) {
    return outcome(() =>
      httpJson<Event>("/events/" + encodeURIComponent(event.id), "PATCH", {
        ...changes,
        revision: event.revision,
      }),
    );
  },
  async deleteEvent(event) {
    return outcome(() =>
      httpJson<{ id: string }>(
        "/events/" + encodeURIComponent(event.id),
        "DELETE",
        { revision: event.revision },
      ),
    );
  },
  async createTask(title: string, brief: string) {
    return outcome(() => httpJson<Task>("/tasks", "POST", { title, brief }));
  },
  async updateTask(task, changes) {
    return outcome(() =>
      httpJson<Task>("/tasks/" + encodeURIComponent(task.id), "PATCH", {
        ...changes,
        revision: task.revision,
      }),
    );
  },
  async listCalendars() {
    return outcome(() => httpJson<Calendar[]>("/calendars"));
  },
  async setTaskDue(task, dueAt, dueAllDay) {
    return outcome(() =>
      httpJson<Task>("/tasks/" + encodeURIComponent(task.id) + "/due", "POST", {
        dueAt,
        dueAllDay,
        revision: task.revision,
      }),
    );
  },
  async listEventsBadRange(from) {
    return outcome(() =>
      httpJson<Event[]>("/events?from=" + encodeURIComponent(from)),
    );
  },
  async injectCalendar(row) {
    // The system Deadlines calendar seeds inside the app's `ready` (Task
    // 10); this raw fixture write must read the SETTLED store, never race
    // the boot — one cheap read forces the boot to finish before the file
    // is read and appended to.
    await httpJson("/calendars");
    await mkdir(join(root, "state"), { recursive: true });
    const path = join(root, "state", "calendars.json");
    const rows = JSON.parse(
      await readFile(path, "utf8").catch(() => "[]"),
    ) as unknown[];
    await writeFile(path, JSON.stringify([...rows, row], null, 2) + "\n");
  },
  async injectEvent(row) {
    await mkdir(join(root, "state"), { recursive: true });
    const path = join(root, "state", "events.json");
    const rows = JSON.parse(
      await readFile(path, "utf8").catch(() => "[]"),
    ) as unknown[];
    await writeFile(path, JSON.stringify([...rows, row], null, 2) + "\n");
  },
  async digest() {
    const calendars = (await httpJson<Calendar[]>("/calendars")).map(
      normalizeCalendar,
    );
    const nameById = new Map(
      (await httpJson<Calendar[]>("/calendars")).map((calendar) => [
        calendar.id,
        calendar.name,
      ]),
    );
    const events = (await httpJson<Event[]>("/events")).map((event) =>
      normalizeEvent(event, nameById),
    );
    const tasks = (await httpJson<Task[]>("/tasks"))
      .filter((task) => task.brief === "parity")
      .map(normalizeTask);
    return {
      calendars: calendars.sort(byName),
      events: events.sort(byStart),
      tasks: tasks.sort(byTitle),
    };
  },
};

function httpFailure(error: unknown): Failure {
  if (error instanceof HttpFailure)
    return {
      ok: false,
      status: error.status,
      error: error.message,
      code: error.code,
    };
  throw error;
}
async function outcome<T>(run: () => Promise<T>): Op<T> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return httpFailure(error);
  }
}

const demoClient: Client = {
  async createCalendar(input) {
    return run(() => demo.createCalendar(input as never));
  },
  async updateCalendar(calendar, changes) {
    return run(() => demo.updateCalendar(calendar, changes as never));
  },
  async patchCalendarRaw(id, body) {
    return run(async () => {
      // Mirror an untyped HTTP PATCH: no revision rides the body unless the
      // raw body carries one, so the snapshot's revision is undefined.
      const row = await demo
        .listCalendars()
        .then(
          (rows) =>
            rows.find((entry) => entry.id === id) ??
            failureLike(404, "Calendar not found"),
        );
      return demo.updateCalendar(
        { ...row, revision: body.revision } as unknown as Calendar,
        body,
      );
    });
  },
  async deleteCalendar(calendar) {
    return run(() => demo.deleteCalendar(calendar));
  },
  async deleteCalendarRaw(id, body) {
    return run(async () => {
      const row = await demo
        .listCalendars()
        .then(
          (rows) =>
            rows.find((entry) => entry.id === id) ??
            failureLike(404, "Calendar not found"),
        );
      return demo.deleteCalendar({
        ...row,
        revision: body?.revision,
      } as unknown as Calendar);
    });
  },
  async createEvent(input) {
    return run(() => demo.createEvent(input as never));
  },
  async updateEvent(event, changes) {
    return run(() => demo.updateEvent(event, changes as never));
  },
  async deleteEvent(event) {
    return run(() => demo.deleteEvent(event));
  },
  async createTask(title: string, brief: string) {
    return run(() => demo.createTask(title, brief));
  },
  async updateTask(task, changes) {
    return run(() => demo.updateTask(task, changes as never));
  },
  async listCalendars() {
    return run(() => demo.listCalendars());
  },
  async setTaskDue(task, dueAt, dueAllDay) {
    return run(() => demo.setTaskDue(task, dueAt, dueAllDay));
  },
  async listEventsBadRange(from) {
    return run(() => demo.listEvents({ from }));
  },
  async injectCalendar(row) {
    const s = parseStorage();
    const rows = (s.calendars ?? []) as unknown[];
    s.calendars = [...rows, row];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(s));
  },
  async injectEvent(row) {
    const s = parseStorage();
    const rows = (s.events ?? []) as unknown[];
    s.events = [...rows, row];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(s));
  },
  async digest() {
    const stored = await demo.listCalendars();
    const calendars = stored.map(normalizeCalendar);
    const nameById = new Map(
      stored.map((calendar) => [calendar.id, calendar.name]),
    );
    const events = (await demo.listEvents({})).map((event) =>
      normalizeEvent(event, nameById),
    );
    const tasks = (await demo.tasks())
      .filter((task) => task.brief === "parity")
      .map(normalizeTask);
    return {
      calendars: calendars.sort(byName),
      events: events.sort(byStart),
      tasks: tasks.sort(byTitle),
    };
  },
};

function parseStorage(): Record<string, unknown> {
  return JSON.parse(storage.getItem(DEMO_STORAGE_KEY) ?? "{}") as Record<
    string,
    unknown
  >;
}
async function run<T>(run2: () => Promise<T>): Op<T> {
  try {
    return { ok: true, value: await run2() };
  } catch (error) {
    const err = error as {
      status?: number;
      message?: string;
      data?: { code?: string };
    };
    if (typeof err.status !== "number") throw error;
    return {
      ok: false,
      status: err.status,
      error: err.message ?? "",
      code: err.data?.code,
    };
  }
}

function normalizeCalendar(calendar: Calendar) {
  const { id, ...rest } = calendar;
  void id;
  return rest;
}
/**
 * Rows in the digest are compared across backends, so the two random keys tie
 * to stable names: the calendar link becomes the referenced calendar's name,
 * and every other volatile field (ids, uid, timestamps) drops out.
 */
function normalizeEvent(event: Event, calendarNameById: Map<string, string>) {
  const { id, uid, created_at, updated_at, ...rest } = event;
  void id;
  void uid;
  void created_at;
  void updated_at;
  return {
    ...rest,
    calendar_id: calendarNameById.get(event.calendar_id) ?? event.calendar_id,
    task_id: event.task_id === null ? null : "linked",
  };
}
function normalizeTask(task: Task) {
  const { id, ...rest } = task;
  void id;
  return rest;
}
const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name);
const byStart = (
  a: { starts_at: string; title: string },
  b: { starts_at: string; title: string },
) => a.starts_at.localeCompare(b.starts_at) || a.title.localeCompare(b.title);
const byTitle = (a: { title: string }, b: { title: string }) =>
  a.title.localeCompare(b.title);

const TIMED = {
  starts_at: "2026-12-14T09:00:00+01:00",
  ends_at: "2026-12-14T10:00:00+01:00",
};
/** The row the future ICS import will carry; written into both stores. */
const IMPORTED_CALENDAR = {
  id: "cal-imported",
  name: "Feed",
  color: "#6b7280",
  kind: "imported",
  revision: 1,
  read_only: true,
  settings: { deadlinePosition: "end", deadlineMinutes: 30 },
};
const IMPORTED_EVENT = {
  id: "evt-imported",
  calendar_id: "cal-imported",
  uid: "feed-uid-1",
  title: "Feed event",
  description: "",
  location: "",
  starts_at: "2026-12-14T09:00:00Z",
  ends_at: "2026-12-14T10:00:00Z",
  all_day: false,
  timezone: "UTC",
  rrule: null,
  exdates: [],
  rdates: [],
  recurrence_id: null,
  status: "confirmed",
  type: "meeting",
  source: "https://example.invalid/feed.ics",
  etag: '"abc"',
  revision: 3,
  task_id: null,
  note_path: null,
  created_at: "2026-12-13T00:00:00Z",
  updated_at: "2026-12-13T00:00:00Z",
};
const DEADLINE_CALENDAR = {
  id: "cal-deadline",
  name: "Deadlines",
  color: "#6b7280",
  kind: "deadline",
  revision: 1,
  read_only: false,
  settings: { deadlinePosition: "start", deadlineMinutes: 15 },
};

type Scenario = (client: Client) => Promise<Outcome>;

const scenarios: { name: string; run: Scenario }[] = [
  {
    name: "stale local event patch is refused with the HTTP code",
    run: async (c) => {
      const calendar = unwrap(await c.createCalendar({ name: "Parity" }));
      const event = unwrap(
        await c.createEvent({
          ...TIMED,
          calendar_id: calendar.id,
          title: "Weekly",
        }),
      );
      unwrap(await c.updateEvent(event as Event, { title: "Moved" }));
      return c.updateEvent(event as Event, { title: "Stale" });
    },
  },
  {
    name: "stale event delete is refused and the digest proves survival",
    run: async (c) => {
      const calendar = unwrap(await c.createCalendar({ name: "Parity" }));
      const event = unwrap(
        await c.createEvent({
          ...TIMED,
          calendar_id: calendar.id,
          title: "Weekly",
        }),
      );
      // Bump to revision 2, then delete with the stale revision-1 snapshot.
      unwrap(await c.updateEvent(event as Event, { title: "Moved" }));
      return c.deleteEvent(event as Event);
    },
  },
  {
    name: "imported calendar refuses event creation",
    run: async (c) => {
      await c.injectCalendar(IMPORTED_CALENDAR);
      return c.createEvent({
        ...TIMED,
        calendar_id: IMPORTED_CALENDAR.id,
        title: "x",
      });
    },
  },
  {
    name: "imported remote-field write is refused",
    run: async (c) => {
      await c.injectCalendar(IMPORTED_CALENDAR);
      await c.injectEvent(IMPORTED_EVENT);
      return c.updateEvent(IMPORTED_EVENT as unknown as Event, {
        title: "Renamed locally",
      });
    },
  },
  {
    name: "imported local links move on a same-value resend",
    run: async (c) => {
      await c.injectCalendar(IMPORTED_CALENDAR);
      await c.injectEvent(IMPORTED_EVENT);
      return c.updateEvent(IMPORTED_EVENT as unknown as Event, {
        title: IMPORTED_EVENT.title,
        note_path: "Meetings/Parity.md",
      });
    },
  },
  {
    name: "imported event delete is refused",
    run: async (c) => {
      await c.injectCalendar(IMPORTED_CALENDAR);
      await c.injectEvent(IMPORTED_EVENT);
      return c.deleteEvent(IMPORTED_EVENT as unknown as Event);
    },
  },
  {
    name: "deadline calendar refuses manual events",
    run: async (c) => {
      await c.injectCalendar(DEADLINE_CALENDAR);
      return c.createEvent({
        ...TIMED,
        calendar_id: DEADLINE_CALENDAR.id,
        title: "manual row",
      });
    },
  },
  {
    name: "deadline calendar settings patch without revision is refused",
    run: async (c) => {
      await c.injectCalendar(DEADLINE_CALENDAR);
      return c.patchCalendarRaw(DEADLINE_CALENDAR.id, {
        settings: { deadlinePosition: "start", deadlineMinutes: 60 },
      });
    },
  },
  {
    name: "deadline calendar settings patch with revision lands",
    run: async (c) => {
      await c.injectCalendar(DEADLINE_CALENDAR);
      return c.updateCalendar(DEADLINE_CALENDAR as unknown as Calendar, {
        settings: { deadlinePosition: "start", deadlineMinutes: 60 },
      });
    },
  },
  {
    name: "deadline calendar delete is refused with or without revision",
    run: async (c) => {
      await c.injectCalendar(DEADLINE_CALENDAR);
      const withoutRevision = await c.deleteCalendarRaw(DEADLINE_CALENDAR.id);
      if (!withoutRevision.ok) return withoutRevision;
      return c.deleteCalendar(DEADLINE_CALENDAR as unknown as Calendar);
    },
  },
  {
    name: "stale calendar patch is refused with the HTTP code",
    run: async (c) => {
      const calendar = unwrap(await c.createCalendar({ name: "Parity" }));
      unwrap(await c.updateCalendar(calendar as Calendar, { name: "Moved" }));
      return c.updateCalendar(calendar as Calendar, { name: "Stale" });
    },
  },
  {
    name: "calendar patch without revision is refused",
    run: async (c) => {
      const calendar = unwrap(await c.createCalendar({ name: "Parity" }));
      return c.patchCalendarRaw((calendar as Calendar).id, {
        name: "Unversioned",
      });
    },
  },
  {
    name: "stale calendar delete is refused and rows survive",
    run: async (c) => {
      const calendar = unwrap(await c.createCalendar({ name: "Parity" }));
      unwrap(
        await c.createEvent({
          ...TIMED,
          calendar_id: calendar.id,
          title: "Rows",
        }),
      );
      // Bump to revision 2, then delete with the stale revision-1 snapshot.
      unwrap(await c.updateCalendar(calendar as Calendar, { name: "Grown" }));
      return c.deleteCalendar(calendar as Calendar);
    },
  },
  {
    name: "calendar delete with revision cascades",
    run: async (c) => {
      const calendar = unwrap(await c.createCalendar({ name: "Parity" }));
      unwrap(
        await c.createEvent({
          ...TIMED,
          calendar_id: calendar.id,
          title: "Rows",
        }),
      );
      return c.deleteCalendar({
        ...(calendar as Calendar),
        revision: (calendar as Calendar).revision,
      });
    },
  },
  {
    name: "createCalendar kind null is refused",
    run: (c) => c.createCalendar({ name: "Null kind", kind: null }),
  },
  {
    name: "createCalendar kind deadline is refused",
    run: (c) => c.createCalendar({ name: "Deadlines", kind: "deadline" }),
  },
  {
    name: "event create refuses a floating local time",
    run: async (c) => {
      const calendar = unwrap(await c.createCalendar({ name: "Parity" }));
      return c.createEvent({
        calendar_id: calendar.id,
        title: "Floated",
        starts_at: "2026-12-14T09:00:00",
        ends_at: "2026-12-14T10:00:00Z",
      });
    },
  },
  {
    name: "event create refuses a date-only timed row",
    run: async (c) => {
      const calendar = unwrap(await c.createCalendar({ name: "Parity" }));
      return c.createEvent({
        calendar_id: calendar.id,
        title: "Date-only timed",
        starts_at: "2026-12-14",
        ends_at: "2026-12-14T10:00:00Z",
      });
    },
  },
  {
    name: "event create refuses a missing title",
    run: async (c) => {
      const calendar = unwrap(await c.createCalendar({ name: "Parity" }));
      return c.createEvent({ ...TIMED, calendar_id: calendar.id, title: "" });
    },
  },
  {
    name: "task due with an impossible offset is refused",
    run: async (c) => {
      const task = unwrap(await c.createTask("Due parity", "parity"));
      return c.setTaskDue(task as Task, "2026-12-25T09:00:00+99:99", false);
    },
  },
  {
    name: "stale due write is refused and the date survives",
    run: async (c) => {
      const task = unwrap(await c.createTask("Stale due", "parity"));
      unwrap(await c.setTaskDue(task as Task, "2026-12-24", true));
      return c.setTaskDue(task as Task, "2026-12-25", true);
    },
  },
  {
    name: "due set and clear round-trip",
    run: async (c) => {
      // Each successful mutation returns the refreshed row; the next step
      // must use that snapshot, exactly like a real client.
      const created = unwrap(
        await c.createTask("Lifecycle due", "parity"),
      ) as Task;
      const dated = unwrap(
        await c.setTaskDue(created, "2026-12-24", true),
      ) as Task;
      const timed = unwrap(
        await c.setTaskDue(dated, "2026-12-25T09:00:00+01:00", false),
      ) as Task;
      const touched = unwrap(
        await c.updateTask(timed, { outcome: "" }),
      ) as Task;
      return c.setTaskDue(touched, null, false);
    },
  },
  {
    name: "a mapping change re-derives the stored generated row for both backends",
    run: async (c) => {
      // Rows exist while this scenario ends: the digest compares the row's
      // mapped shape under the changed mapping, on the identical calendar
      // and task identities, without a later due write.
      await c.injectCalendar(DEADLINE_CALENDAR);
      const calendars = unwrap(await c.listCalendars());
      const system = calendars.find(
        (entry) => entry.kind === "deadline",
      ) as Calendar;
      const task = unwrap(
        await c.createTask("Mapping resync", "parity"),
      ) as Task;
      unwrap(await c.setTaskDue(task, "2026-12-26T09:00:00Z", false));
      return c.updateCalendar(system, {
        settings: { deadlinePosition: "start", deadlineMinutes: 60 },
      });
    },
  },
  {
    name: "listEvents with an unparseable range bound answers the same",
    run: (c) => c.listEventsBadRange("not-a-date"),
  },
];

/** Resolves the current id... removed: scenarios capture created rows directly. */
function unwrap<T>(result: Outcome & { value?: T }): T {
  if (!result.ok)
    throw new Error(
      `parity setup step failed unexpectedly: ${JSON.stringify(result)}`,
    );
  return result.value as T;
}

/** ok results carry backend-generated rows; only the outcome shape must agree. */
function stripValue(outcome: Outcome): unknown {
  return outcome.ok ? { ok: true } : outcome;
}

/**
 * Mirrors an HTTP 404 inside a demo step: the demo's typed surface throws
 * ApiErrors, so a raw missing row must raise the same outcome shape.
 */
function failureLike(status: number, message: string): never {
  throw Object.assign(new Error(message), {
    status,
    data: undefined,
  });
}

for (const scenario of scenarios)
  test(`parity: ${scenario.name}`, async () => {
    const httpOutcome = await scenario.run(http);
    const httpDigest = await http.digest();
    const demoOutcome = await scenario.run(demoClient);
    const demoDigest = await demoClient.digest();
    // Success values carry backend-generated ids/timestamps; the outcome that
    // must agree is the shape — and the storage digests carry every value.
    expect(stripValue(demoOutcome)).toEqual(stripValue(httpOutcome));
    expect(demoDigest).toEqual(httpDigest);
  });
