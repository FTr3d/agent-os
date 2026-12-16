import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import type { Task } from "../../shared/types";

let root: string, server: Server, base: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-due-"));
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
const due = (id: string, body: unknown) =>
  api("/tasks/" + id + "/due", "POST", body);

test("a task starts unscheduled; dueAt is set, moved, stale-gated and cleared through one path", async () => {
  const task = (
    await api("/tasks", "POST", {
      title: "File report",
      brief: "Bring receipts",
    })
  ).data as Task;
  expect(task.dueAt).toBe(null);
  expect(task.dueAllDay).toBe(false);

  const allDay = (await due(task.id, {
    dueAt: "2026-12-24",
    dueAllDay: true,
    revision: 1,
  })) as { status: number; data: Task };
  expect(allDay.status).toBe(200);
  expect(allDay.data.dueAt).toBe("2026-12-24");
  expect(allDay.data.dueAllDay).toBe(true);
  expect(allDay.data.revision).toBe(2);

  // The board's PATCH route is not a second due-date write path.
  const viaPatch = (await api("/tasks/" + task.id, "PATCH", {
    revision: 2,
    dueAt: "2026-12-30T09:00:00+01:00",
    dueAllDay: true,
  })) as { status: number; data: Task };
  expect(viaPatch.status).toBe(200);
  expect(viaPatch.data.dueAt).toBe("2026-12-24");
  expect(viaPatch.data.dueAllDay).toBe(true);

  // A stale client cannot overwrite the newer date.
  const stale = await due(task.id, {
    dueAt: "2026-12-25",
    dueAllDay: true,
    revision: 1,
  });
  expect(stale.status).toBe(409);
  const newer = ((await api("/tasks")).data as Task[]).find(
    (t) => t.id === task.id,
  ) as Task;
  expect(newer.dueAt).toBe("2026-12-24");

  const timed = (await due(newer.id, {
    dueAt: "2026-12-24T17:30:00+01:00",
    dueAllDay: false,
    revision: newer.revision,
  })) as { status: number; data: Task };
  expect(timed.status).toBe(200);
  expect(timed.data.dueAt).toBe("2026-12-24T17:30:00+01:00");
  expect(timed.data.dueAllDay).toBe(false);

  const cleared = (await due(timed.data.id, {
    dueAt: null,
    dueAllDay: false,
    revision: timed.data.revision,
  })) as { status: number; data: Task };
  expect(cleared.status).toBe(200);
  expect(cleared.data.dueAt).toBe(null);
  expect(cleared.data.dueAllDay).toBe(false);
});

test("dueAt validation: the shape must match dueAllDay and both must be real dates", async () => {
  const task = (await api("/tasks", "POST", { title: "Validate me" }))
    .data as Task;
  const attempt = (dueAt: unknown, dueAllDay: unknown, revision = 1) =>
    due(task.id, { dueAt, dueAllDay, revision });

  // Shape mismatches.
  expect((await attempt("2026-12-24", false)).status).toBe(400);
  expect((await attempt("2026-12-24T09:00:00+01:00", true)).status).toBe(400);
  expect((await attempt("2026-12-24", "yes")).status).toBe(400);
  // Non-shapes and impossible dates.
  expect((await attempt("tomorrow", true)).status).toBe(400);
  expect((await attempt("12/24/2026", true)).status).toBe(400);
  expect((await attempt(42, false)).status).toBe(400);
  expect((await attempt("2026-02-30", true)).status).toBe(400);
  expect((await attempt("2026-02-29", true)).status).toBe(400);
  // A time component needs an explicit offset.
  expect((await attempt("2026-12-25T09:00:00", false)).status).toBe(400);
  expect((await attempt("2026-12-25T25:00:00Z", false)).status).toBe(400);
  // The offset token itself must name a real boundary: hours 00-23, minutes
  // 00-59. Regex-shaped but impossible offsets are refused, positive or
  // negative, and never silently rewritten.
  expect((await attempt("2026-12-25T09:00:00+99:99", false)).status).toBe(400);
  expect((await attempt("2026-12-25T09:00:00+01:99", false)).status).toBe(400);
  expect((await attempt("2026-12-25T09:00:00-99:00", false)).status).toBe(400);
  expect((await attempt("2026-12-25T09:00:00+24:00", false)).status).toBe(400);
  expect((await attempt("2026-12-25T09:00:00+00:60", false)).status).toBe(400);

  // A real leap day passes.
  const leap = await attempt("2028-02-29", true);
  expect(leap.status).toBe(200);
  expect((leap as { data: Task }).data.dueAllDay).toBe(true);

  // Valid offsets beyond Z land with their supplied token preserved.
  const nepal = await due(task.id, {
    dueAt: "2026-12-25T09:00:00+05:45",
    dueAllDay: false,
    revision: 2,
  });
  expect(nepal.status).toBe(200);
  expect((nepal as { data: Task }).data.dueAt).toBe(
    "2026-12-25T09:00:00+05:45",
  );
  const pacific = await due(task.id, {
    dueAt: "2026-12-25T09:00:00-08:00",
    dueAllDay: false,
    revision: 3,
  });
  expect(pacific.status).toBe(200);
  expect((pacific as { data: Task }).data.dueAt).toBe(
    "2026-12-25T09:00:00-08:00",
  );

  // Unknown task: 404, never a silent success.
  expect(
    (await due("nope", { dueAt: null, dueAllDay: false, revision: 1 })).status,
  ).toBe(404);
});

test("legacy stored rows gain the required fields on read and update stays lossless", async () => {
  // A pre-calendar tasks.json row has neither field; it must still read back
  // as a complete Task and survive an ordinary update.
  await mkdir(join(root, "state"), { recursive: true });
  const legacy = {
    id: "legacy-row",
    title: "Stored before the calendar existed",
    brief: "Old row",
    status: "ready",
    outcome: "",
    revision: 1,
  };
  await writeFile(
    join(root, "state", "tasks.json"),
    JSON.stringify([legacy], null, 2) + "\n",
  );

  const listed = (await api("/tasks")).data as Task[];
  expect(listed).toEqual([{ ...legacy, dueAt: null, dueAllDay: false }]);
  const renamed = (await api("/tasks/legacy-row", "PATCH", {
    revision: 1,
    title: "Renamed legacy row",
  })) as { status: number; data: Task };
  expect(renamed.status).toBe(200);
  expect(renamed.data).toEqual({
    ...legacy,
    title: "Renamed legacy row",
    revision: 2,
    dueAt: null,
    dueAllDay: false,
  });

  const dueApplied = await due("legacy-row", {
    dueAt: "2026-12-24",
    dueAllDay: true,
    revision: 2,
  });
  expect(dueApplied.status).toBe(200);
  expect((dueApplied as { data: Task }).data.dueAt).toBe("2026-12-24");
});
