/**
 * Event-type store (calendar plan Task 5). The server routes and the demo
 * double must enforce the same contract over the shared seed and rules:
 * the six built-ins seed on first list (no migration, no re-seed churn),
 * custom rows validate name/glyph/colour/duration, a built-in row is never
 * removable, a row any event still uses answers 409 `type-in-use`, and the
 * events `?type=` filter keeps matching opaque ids. `Event.type` stays an
 * opaque string: creating an event that names a type the store has never
 * seeded is not a referential error.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { createDemoApi } from "../../src/client/demo";
import { ApiError } from "../../src/client/api-error";
import { BUILTIN_EVENT_TYPES } from "../../shared/types";
import type { EventType } from "../../shared/types";

let root: string, server: Server, base: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-event-types-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
});
// Untyped like calendar-api.test.ts: every response parses once here.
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

test("event types: the six built-ins seed server and demo verbatim", async () => {
  const serverRows = (await api("/event-types")).data as EventType[];
  expect(serverRows).toEqual(BUILTIN_EVENT_TYPES);
  expect(serverRows.map((row) => row.id)).toEqual([
    "meeting",
    "deep-work",
    "review",
    "errand",
    "workout",
    "personal",
  ]);
  expect(serverRows.every((row) => row.builtin === true)).toBe(true);

  // The demo double seeds the same rows through the same shared constant.
  const demo = createDemoApi(memoryStorage());
  expect(await demo.listEventTypes()).toEqual(BUILTIN_EVENT_TYPES);
  // Second reads are stable: the seed happens once, not per list.
  expect(await demo.listEventTypes()).toEqual(BUILTIN_EVENT_TYPES);
  // The server store persists the seed too: a re-read is not re-seeded
  // into a different shape.
  expect((await api("/event-types")).data).toEqual(BUILTIN_EVENT_TYPES);
});

test("event types: create validates and fields carry the documented defaults", async () => {
  expect((await api("/event-types", "POST", { name: "" })).status).toBe(400);
  expect((await api("/event-types", "POST", {})).status).toBe(400);
  // A blank glyph is not a value: it keeps the default instead.
  const blankGlyh = await api("/event-types", "POST", {
    name: "Coaching",
    glyph: "   ",
  });
  expect(blankGlyh.status).toBe(400);
  const defaulted = await api("/event-types", "POST", { name: "Coaching" });
  expect(defaulted.status).toBe(201);
  expect(defaulted.data).toMatchObject({
    name: "Coaching",
    glyph: "•",
    color: "#6b7280",
    duration: 60,
    builtin: false,
  });
  expect(typeof defaulted.data.id).toBe("string");

  expect(
    (await api("/event-types", "POST", { name: "x", color: "red" })).status,
  ).toBe(400);
  expect(
    (await api("/event-types", "POST", { name: "x", duration: 0 })).status,
  ).toBe(400);
  expect(
    (await api("/event-types", "POST", { name: "x", duration: 30.5 })).status,
  ).toBe(400);
  expect(
    (await api("/event-types", "POST", { name: "x", duration: "60" })).status,
  ).toBe(400);

  const full = await api("/event-types", "POST", {
    name: "Coaching",
    glyph: "🎯",
    color: "#16a34a",
    duration: 45,
  });
  expect(full.status).toBe(201);
  expect(full.data).toMatchObject({
    name: "Coaching",
    glyph: "🎯",
    color: "#16a34a",
    duration: 45,
    builtin: false,
  });

  // The demo double answers with the same shapes and the same refusals.
  const demo = createDemoApi(memoryStorage());
  const demoRow = await demo.createEventType({ name: "Coaching" });
  expect(demoRow).toMatchObject({
    name: "Coaching",
    glyph: "•",
    color: "#6b7280",
    duration: 60,
    builtin: false,
  });
  await expectDemoError(() => demo.createEventType({ name: "" }), 400);
  await expectDemoError(
    () => demo.createEventType({ name: "x", duration: 0 }),
    400,
  );
  // "builtin" is a store decision: create never mints a built-in row.
  expect(demoRow.builtin).toBe(false);
});

test("event types: delete is revision-gated; used types and built-ins refuse", async () => {
  const created = (await api("/event-types", "POST", { name: "Coaching" }))
    .data as EventType;
  expect(created.revision).toBe(1);
  const calendar = (await api("/calendars", "POST", { name: "Work" })).data;

  // The built-in refusal precedes the token comparison: they cannot be
  // removed at all, correctly- or wrongly-tokened.
  const builtin = (await api("/event-types")).data as EventType[];
  expect(builtin.length).toBe(7); // six built-ins + the custom row above
  const meeting = builtin.find((row) => row.id === "meeting")!;
  expect(meeting.revision).toBe(1);
  expect(
    (await api("/event-types/" + meeting.id, "DELETE")).data,
  ).toMatchObject({ code: "type-builtin" });
  expect(
    (await api("/event-types/" + meeting.id, "DELETE", { revision: 1 })).status,
  ).toBe(409);

  // Every destructive write carries a revision (plan Global Constraint 19):
  // a missing or stale token answers 409 and the row survives verbatim.
  expect(
    (await api("/event-types/" + created.id, "DELETE")).data,
  ).toMatchObject({ code: "event-type-changed" });
  expect((await api("/event-types/" + created.id, "DELETE")).status).toBe(409);
  expect(
    (await api("/event-types/" + created.id, "DELETE", { revision: 2 })).data,
  ).toMatchObject({ code: "event-type-changed" });
  expect(
    ((await api("/event-types")).data as EventType[]).some(
      (row) => row.id === created.id,
    ),
  ).toBe(true);

  // A row in use refuses with the in-use code even under a current token,
  // and deletes once the referencing event is gone.
  const event = (
    await api("/events", "POST", {
      ...timed,
      calendar_id: calendar.id,
      title: "Coaching call",
      type: created.id,
    })
  ).data;
  expect(
    (await api("/event-types/" + created.id, "DELETE", { revision: 1 })).data,
  ).toMatchObject({ code: "type-in-use" });
  await api("/events/" + event.id, "DELETE", { revision: event.revision });
  expect(
    (await api("/event-types/" + created.id, "DELETE", { revision: 1 })).status,
  ).toBe(200);

  // An unused custom row deletes under its own token only.
  const spare = (await api("/event-types", "POST", { name: "Spare" }))
    .data as EventType;
  expect(
    (await api("/event-types/" + spare.id, "DELETE", { revision: 9 })).status,
  ).toBe(409);
  expect(
    (await api("/event-types/" + spare.id, "DELETE", { revision: 1 })).status,
  ).toBe(200);
  expect(
    ((await api("/event-types")).data as EventType[]).some(
      (row) => row.id === spare.id,
    ),
  ).toBe(false);

  expect(
    (await api("/event-types/nope", "DELETE", { revision: 1 })).status,
  ).toBe(404);
});

test("events: the ?type= filter matches opaque ids (built-in and custom)", async () => {
  const calendar = (await api("/calendars", "POST", { name: "Work" })).data;
  const custom = (await api("/event-types", "POST", { name: "Coaching" }))
    .data as EventType;
  const meeting = (
    await api("/events", "POST", {
      ...timed,
      calendar_id: calendar.id,
      title: "Standup",
    })
  ).data; // defaults to type "meeting"
  const coaching = (
    await api("/events", "POST", {
      ...timed,
      starts_at: "2026-12-14T11:00:00Z",
      ends_at: "2026-12-14T12:00:00Z",
      calendar_id: calendar.id,
      title: "Coaching call",
      type: custom.id,
    })
  ).data;

  const byMeeting = (await api("/events?type=meeting")).data as Array<{
    id: string;
  }>;
  expect(byMeeting.map((row) => row.id)).toEqual([meeting.id]);
  const byCustom = (await api("/events?type=" + encodeURIComponent(custom.id)))
    .data as Array<{ id: string }>;
  expect(byCustom.map((row) => row.id)).toEqual([coaching.id]);

  // The demo double's list accepts the same filter.
  const demo = createDemoApi(memoryStorage());
  const demoCalendar = await demo.createCalendar({ name: "Work" });
  const demoCustom = await demo.createEventType({ name: "Coaching" });
  await demo.createEvent({
    calendar_id: demoCalendar.id,
    title: "Standup",
    ...timed,
  });
  const demoCoaching = await demo.createEvent({
    calendar_id: demoCalendar.id,
    title: "Coaching call",
    starts_at: "2026-12-14T11:00:00Z",
    ends_at: "2026-12-14T12:00:00Z",
    type: demoCustom.id,
  });
  expect(
    (await demo.listEvents({ type: demoCustom.id })).map((row) => row.id),
  ).toEqual([demoCoaching.id]);
});

test("demo double: same delete gates, same codes, same vocabulary", async () => {
  const demo = createDemoApi(memoryStorage());
  const rows = await demo.listEventTypes();
  expect(rows.map((row) => row.id)).toEqual(
    BUILTIN_EVENT_TYPES.map((row) => row.id),
  );
  expect(rows.every((row) => row.revision === 1)).toBe(true);

  // Built-in refusal, before any token comparison.
  await expectDemoError(
    () => demo.deleteEventType(rows[0]),
    409,
    "type-builtin",
  );

  const custom = await demo.createEventType({ name: "Coaching" });
  expect(custom.revision).toBe(1);
  await expectDemoError(
    () =>
      demo.deleteEventType({
        id: "nope",
        name: "x",
        glyph: "•",
        color: "#000000",
        duration: 1,
        revision: 1,
        builtin: false,
      }),
    404,
  );
  // A stale or missing token deletes nothing, exactly like the server.
  await expectDemoError(
    () => demo.deleteEventType({ ...custom, revision: 2 }),
    409,
    "event-type-changed",
  );
  await expectDemoError(
    () => demo.deleteEventType({ ...custom, revision: 0 }),
    409,
    "event-type-changed",
  );

  const calendar = await demo.createCalendar({ name: "Work" });
  const event = await demo.createEvent({
    calendar_id: calendar.id,
    title: "Coaching call",
    ...timed,
    type: custom.id,
  });
  await expectDemoError(
    () => demo.deleteEventType({ ...custom, revision: 1 }),
    409,
    "type-in-use",
  );
  await demo.deleteEvent(event);
  await demo.deleteEventType({ ...custom, revision: 1 });
  expect(
    (await demo.listEventTypes()).some((row) => row.id === custom.id),
  ).toBe(false);
});

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  };
}

const expectDemoError = async (
  run: () => Promise<unknown>,
  status: number,
  code?: string,
): Promise<void> => {
  try {
    await run();
    throw new Error(`expected an ApiError ${status}`);
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(status);
    if (code) expect((error as ApiError).data).toMatchObject({ code });
  }
};
