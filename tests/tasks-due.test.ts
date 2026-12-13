import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "./policy-fixture";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";
import type { Task } from "../shared/types";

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
    await api("/tasks", "POST", { title: "File report", brief: "Bring receipts" })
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
  const newer = (
    ((await api("/tasks")).data as Task[]).find(
      (t) => t.id === task.id,
    ) as Task
  );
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
  const task = (
    await api("/tasks", "POST", { title: "Validate me" })
  ).data as Task;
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

  // A real leap day passes.
  const leap = await attempt("2028-02-29", true);
  expect(leap.status).toBe(200);
  expect((leap as { data: Task }).data.dueAllDay).toBe(true);

  // Unknown task: 404, never a silent success.
  expect((await due("nope", { dueAt: null, dueAllDay: false, revision: 1 })).status)
    .toBe(404);
});
