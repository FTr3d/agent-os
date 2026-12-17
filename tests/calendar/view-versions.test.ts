/**
 * Saved-view version store (calendar plan Task 4). The server routes and the
 * demo double must enforce the same append-only version contract:
 * create writes v1, every update appends the next version, history rows are
 * never rewritten in place, a restore is an ordinary update carrying an
 * older snapshot's values (which appends a new version), and a deleted
 * calendar stops filtering the live view while its versions stay verbatim.
 * The per-field diff strings share one implementation (`shared/calendar/view-rules.ts`)
 * and are asserted here so the history UI and the store agree word for word.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { Calendars } from "../../domain/calendar/calendar.js";
import { Store } from "../../domain/core/store.js";
import { Views } from "../../domain/calendar/views.js";
import { createDemoApi } from "../../src/client/demo";
import { ApiError } from "../../src/client/api-error";
import {
  diffViewFields,
  formatViewValue,
} from "../../shared/calendar/view-rules";
import type {
  Calendar,
  View,
  ViewConfig,
  ViewVersion,
} from "../../shared/types";

let root: string, server: Server, base: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-view-versions-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  // Closing can release files a beat after the rm's directory read, so a
  // fast tmpdir occasionally answers ENOTEMPTY (the suite's known flake
  // class); fs.rm's own bounded retries absorb it without masking failures.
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

const configA: ViewConfig = {
  calendars: [],
  types: ["meeting"],
  search: "standup",
  hours: { start: 9, end: 17 },
  linkedOnly: false,
  density: "comfortable",
};
const configB: ViewConfig = {
  calendars: [],
  types: [],
  search: "",
  hours: { start: 7, end: 22 },
  linkedOnly: true,
  density: "compact",
};

async function createWorkCalendar(): Promise<Calendar> {
  const created = await api("/calendars", "POST", {
    name: "Work",
    color: "#34d399",
  });
  expect(created.status).toBe(201);
  return created.data as Calendar;
}
function expectView(row: unknown): View {
  expect(row).toBeTruthy();
  return row as View;
}

test("views: create writes v1, update appends v2, the gate refuses stale writes", async () => {
  const work = await createWorkCalendar();
  const created = await api("/views", "POST", {
    name: "Work week",
    layout: "week",
    config: { ...configA, calendars: [work.id] },
  });
  expect(created.status).toBe(201);
  const view = expectView(created.data);
  expect(view.surface).toBe("Kanban");
  expect(view.version).toBe(1);
  expect(view.created_at).toBe(view.updated_at);
  expect(view.config.calendars).toEqual([work.id]);

  const listed = (await api("/views")).data as View[];
  expect(listed.map((v) => v.id)).toEqual([view.id]);

  const updated = await api("/views/" + view.id, "PATCH", {
    version: 1,
    name: "Standups",
  });
  expect(updated.status).toBe(200);
  expect((updated.data as View).version).toBe(2);
  expect((updated.data as View).name).toBe("Standups");
  // Untouched fields survive a partial patch.
  expect((updated.data as View).layout).toBe("week");
  expect((updated.data as View).config).toEqual({
    ...configA,
    calendars: [work.id],
  });

  const versions = (await api(`/views/${view.id}/versions`))
    .data as ViewVersion[];
  expect(versions.map((v) => v.version)).toEqual([1, 2]);
  expect(versions[0].name).toBe("Work week");
  expect(versions[1].name).toBe("Standups");
  expect(versions.every((v) => v.view_id === view.id)).toBe(true);

  // The version field is the mutation gate: absent and stale both answer
  // 409 and leave the stored row untouched.
  const absent = await api("/views/" + view.id, "PATCH", { name: "No gate" });
  expect(absent.status).toBe(409);
  expect((absent.data as { code?: string }).code).toBe("view-changed");
  const stale = await api("/views/" + view.id, "PATCH", {
    version: 1,
    name: "Stale",
  });
  expect(stale.status).toBe(409);
  expect((stale.data as { code?: string }).code).toBe("view-changed");
  const staleDelete = await api("/views/" + view.id, "DELETE", { version: 1 });
  expect(staleDelete.status).toBe(409);
  expect((staleDelete.data as { code?: string }).code).toBe("view-changed");
  expect(((await api("/views")).data as View[]).length).toBe(1);

  const removed = await api("/views/" + view.id, "DELETE", { version: 2 });
  expect(removed.status).toBe(200);
  expect(((await api("/views")).data as View[]).length).toBe(0);
  // Removing the view removes its snapshots with it (history is never
  // reachable as orphans), and both routes answer 404 afterwards.
  expect((await api(`/views/${view.id}/versions`)).status).toBe(404);
  expect(
    (await api("/views/" + view.id, "PATCH", { version: 2, name: "x" })).status,
  ).toBe(404);
});

test("history never mutates: three updates leave v1 and v2 byte-identical", async () => {
  await createWorkCalendar();
  const created = await api("/views", "POST", {
    name: "Work week",
    config: configA,
  });
  const view = expectView(created.data);
  await api("/views/" + view.id, "PATCH", { version: 1, config: configB });
  await api("/views/" + view.id, "PATCH", { version: 2, name: "Renamed" });

  const versions = (await api(`/views/${view.id}/versions`))
    .data as ViewVersion[];
  expect(versions.length).toBe(3);
  expect(versions.map((v) => v.version)).toEqual([1, 2, 3]);
  expect(JSON.stringify(versions[0].config)).toBe(JSON.stringify(configA));
  expect(versions[0].name).toBe("Work week");
  expect(versions[0].created_at).toBe(view.created_at);
  expect(JSON.stringify(versions[1].config)).toBe(JSON.stringify(configB));
  expect(versions[2].name).toBe("Renamed");
  expect(JSON.stringify(versions[2].config)).toBe(JSON.stringify(configB));

  // Clients cannot corrupt history through a returned copy.
  versions[0].config.calendars.push("c-tampered");
  versions[0].name = "Tampered";
  const refetched = (await api(`/views/${view.id}/versions`))
    .data as ViewVersion[];
  expect(refetched[0].name).toBe("Work week");
  expect(JSON.stringify(refetched[0].config)).toBe(JSON.stringify(configA));
});

test("diffViewFields lists exactly the changed fields with reader strings", () => {
  const v1: ViewVersion = {
    view_id: "v1",
    version: 1,
    name: "Work week",
    layout: "week",
    config: {
      calendars: ["c1", "c2"],
      types: ["meeting"],
      search: "",
      hours: { start: 7, end: 22 },
      linkedOnly: false,
      density: "comfortable",
    },
    created_at: "2026-12-13T00:00:00Z",
  };
  const v2: ViewVersion = {
    ...v1,
    version: 2,
    name: "Standups",
    config: {
      calendars: ["c1"],
      types: ["meeting"],
      search: "standup",
      hours: { start: 9, end: 17 },
      linkedOnly: true,
      density: "comfortable",
    },
  };
  expect(diffViewFields(v1, v2)).toEqual([
    { field: "name", from: "Work week", to: "Standups" },
    { field: "calendars", from: "c1, c2", to: "c1" },
    { field: "search", from: "(empty)", to: "standup" },
    { field: "hours", from: "07:00–22:00", to: "09:00–17:00" },
    { field: "linkedOnly", from: "off", to: "on" },
  ]);
  // Identical snapshots produce no rows; an emptied list reads "(empty)".
  expect(diffViewFields(v2, v2)).toEqual([]);
  expect(formatViewValue([])).toBe("(empty)");
});

test("diffViewFields compares raw values, not their display strings", () => {
  const base: ViewVersion = {
    view_id: "v",
    version: 1,
    name: "Same",
    layout: "month",
    config: {
      calendars: [],
      types: [],
      search: "",
      hours: { start: 9, end: 17 },
      linkedOnly: false,
      density: "comfortable",
    },
    created_at: "2026-12-13T00:00:00Z",
  };
  // An empty search versus a literal "(empty)" filter behave differently in
  // the renderer, even though both display "(empty)" — the raw comparison
  // must still report the change (and keep the colliding display strings).
  const literalEmpty: ViewVersion = {
    ...base,
    version: 2,
    config: { ...base.config, search: "(empty)" },
  };
  expect(diffViewFields(base, literalEmpty)).toEqual([
    { field: "search", from: "(empty)", to: "(empty)" },
  ]);

  // One type id containing a comma versus two type ids render identically —
  // the raw array comparison must still report the change.
  const oneWithComma: ViewVersion = {
    ...base,
    version: 2,
    config: { ...base.config, types: ["a, b"] },
  };
  const twoPlain: ViewVersion = {
    ...base,
    version: 2,
    config: { ...base.config, types: ["a", "b"] },
  };
  const commaDiff = diffViewFields(oneWithComma, twoPlain);
  expect(commaDiff).toEqual([{ field: "types", from: "a, b", to: "a, b" }]);
});

test("restore appends v3 with the restored values — updateView is the restore path", async () => {
  const work = await createWorkCalendar();
  const created = await api("/views", "POST", {
    name: "Work week",
    config: { ...configA, calendars: [work.id] },
  });
  const view = expectView(created.data);
  await api("/views/" + view.id, "PATCH", { version: 1, config: configB });

  const restored = await api("/views/" + view.id, "PATCH", {
    version: 2,
    name: view.name,
    layout: view.layout,
    config: view.config,
  });
  expect(restored.status).toBe(200);
  expect((restored.data as View).version).toBe(3);
  expect((restored.data as View).name).toBe("Work week");

  const versions = (await api(`/views/${view.id}/versions`))
    .data as ViewVersion[];
  expect(versions.map((v) => v.version)).toEqual([1, 2, 3]);
  expect(JSON.stringify(versions[2].config)).toBe(
    JSON.stringify({ ...configA, calendars: [work.id] }),
  );
  // The diff the history UI shows for restoring v1 over v2, from the v2
  // values to what v3 now carries. The name did not change between v2 and
  // v3, so only the config fields appear.
  expect(diffViewFields(versions[1], versions[2])).toEqual([
    { field: "calendars", from: "(empty)", to: work.id },
    { field: "types", from: "(empty)", to: "meeting" },
    { field: "search", from: "(empty)", to: "standup" },
    { field: "hours", from: "07:00–22:00", to: "09:00–17:00" },
    { field: "linkedOnly", from: "on", to: "off" },
    { field: "density", from: "compact", to: "comfortable" },
  ]);
});

test("deleted calendar filtering: live rows prune, version snapshots stay verbatim", async () => {
  const work = await createWorkCalendar();
  const side = await api("/calendars", "POST", { name: "Side" });
  const sideRow = side.data as Calendar;

  const created = await api("/views", "POST", {
    name: "Both",
    config: { ...configA, calendars: [work.id, sideRow.id] },
  });
  const view = expectView(created.data);
  expect(view.config.calendars).toEqual([work.id, sideRow.id]);

  const removed = await api("/calendars/" + sideRow.id, "DELETE", {
    revision: sideRow.revision,
  });
  expect(removed.status).toBe(200);

  const listed = (await api("/views")).data as View[];
  expect(listed.length).toBe(1);
  expect(listed[0].config.calendars).toEqual([work.id]);

  // History records what was saved, so v1 still names the removed calendar.
  const versions = (await api(`/views/${view.id}/versions`))
    .data as ViewVersion[];
  expect(versions.length).toBe(1);
  expect(versions[0].config.calendars).toEqual([work.id, sideRow.id]);

  // A write prunes too: unknown ids never reach a stored row.
  const pruned = await api("/views/" + view.id, "PATCH", {
    version: 1,
    config: { ...configA, calendars: [work.id, "c-ghost"] },
  });
  expect(pruned.status).toBe(200);
  expect((pruned.data as View).config.calendars).toEqual([work.id]);
});

test("view validation: required name, known layout/fields, ordered hours", async () => {
  await createWorkCalendar();
  const bad = async (body: Record<string, unknown>): Promise<number> =>
    (await api("/views", "POST", body)).status;
  expect(await bad({})).toBe(400);
  expect(await bad({ name: "  " })).toBe(400);
  expect(await bad({ name: "X", layout: "board" })).toBe(400);
  expect(await bad({ name: "X", config: "nope" })).toBe(400);
  expect(await bad({ name: "X", config: { calendars: [123] } })).toBe(400);
  expect(await bad({ name: "X", config: { types: [7] } })).toBe(400);
  expect(await bad({ name: "X", config: { linkedOnly: "yes" } })).toBe(400);
  expect(await bad({ name: "X", config: { density: "cozy" } })).toBe(400);
  expect(
    await bad({ name: "X", config: { hours: { start: 20, end: 9 } } }),
  ).toBe(400);
  expect(
    await bad({ name: "X", config: { hours: { start: 25, end: 9 } } }),
  ).toBe(400);
  expect(
    await bad({ name: "X", config: { hours: { start: 9, end: "17" } } }),
  ).toBe(400);
  // A minimal body still fills the plan defaults.
  const ok = await api("/views", "POST", { name: "Default" });
  expect(ok.status).toBe(201);
  const view = expectView(ok.data);
  expect(view.layout).toBe("month");
  expect(view.config).toEqual({
    calendars: [],
    types: [],
    search: "",
    hours: { start: 7, end: 22 },
    linkedOnly: false,
    density: "comfortable",
  });
  expect((await api("/views/none/versions")).status).toBe(404);
});

/* ----------------------------- demo double ------------------------------ */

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

test("demo double: the same version contract over the shared rules", async () => {
  const demo = createDemoApi(memoryStorage());
  const calendar = await demo.createCalendar({ name: "Work" });

  const view = await demo.createView({
    name: "Work week",
    layout: "week",
    config: { ...configA, calendars: [calendar.id] },
  });
  expect(view.version).toBe(1);
  expect(view.surface).toBe("Kanban");

  const updated = await demo.updateView(view, {
    name: "Standups",
    config: configB,
  });
  expect(updated.version).toBe(2);
  expect(updated.name).toBe("Standups");
  expect(JSON.stringify(updated.config)).toBe(JSON.stringify(configB));

  const versions = await demo.listViewVersions(view);
  expect(versions.map((v) => v.version)).toEqual([1, 2]);
  expect(versions[0].name).toBe("Work week");
  expect(JSON.stringify(versions[0].config)).toBe(
    JSON.stringify({ ...configA, calendars: [calendar.id] }),
  );

  // Gate: a stale copy of the row is refused exactly like the server.
  await expectDemoError(
    () => demo.updateView(view, { name: "Stale" }),
    409,
    "view-changed",
  );
  await expectDemoError(() => demo.deleteView(view), 409, "view-changed");

  // Immutability: mutating a returned snapshot cannot touch the store.
  versions[0].config.calendars.push("c-tampered");
  versions[0].name = "Tampered";
  const refetched = await demo.listViewVersions(updated);
  expect(refetched[0].name).toBe("Work week");
  expect(JSON.stringify(refetched[0].config)).toBe(
    JSON.stringify({ ...configA, calendars: [calendar.id] }),
  );

  // Restore: update with v1's values appends v3 with them.
  const fresh = await demo.listViewVersions(updated);
  const restored = await demo.updateView(updated, {
    name: fresh[0].name,
    layout: fresh[0].layout,
    config: fresh[0].config,
  });
  expect(restored.version).toBe(3);
  expect(restored.name).toBe("Work week");
  const history = await demo.listViewVersions(restored);
  expect(history.map((v) => v.version)).toEqual([1, 2, 3]);
  expect(JSON.stringify(history[2].config)).toBe(
    JSON.stringify({ ...configA, calendars: [calendar.id] }),
  );
  expect(diffViewFields(history[1], history[2])).toEqual([
    { field: "name", from: "Standups", to: "Work week" },
    { field: "calendars", from: "(empty)", to: calendar.id },
    { field: "types", from: "(empty)", to: "meeting" },
    { field: "search", from: "(empty)", to: "standup" },
    { field: "hours", from: "07:00–22:00", to: "09:00–17:00" },
    { field: "linkedOnly", from: "on", to: "off" },
    { field: "density", from: "compact", to: "comfortable" },
  ]);

  // Deleted calendar filtering: the live list prunes, versions stay verbatim.
  await demo.deleteCalendar(calendar);
  const listed = await demo.listViews();
  expect(listed[0].config.calendars).toEqual([]);
  const verbatim = await demo.listViewVersions(restored);
  expect(verbatim[0].config.calendars).toEqual([calendar.id]);

  // Validation errors carry the same statuses and codes as the server. The
  // probes pass untyped JSON, exactly like the wire does, so the rule
  // engine's runtime rejection is what is under test.
  const wire = (body: unknown): Parameters<typeof demo.createView>[0] =>
    body as unknown as Parameters<typeof demo.createView>[0];
  await expectDemoError(() => demo.createView(wire({ name: "" })), 400);
  await expectDemoError(
    () => demo.createView(wire({ name: "X", layout: "board" })),
    400,
  );
  await expectDemoError(
    () => demo.createView(wire({ name: "X", config: { density: "cozy" } })),
    400,
  );
  await expectDemoError(
    () =>
      demo.createView(
        wire({ name: "X", config: { hours: { start: 20, end: 9 } } }),
      ),
    400,
  );
  await expectDemoError(
    () => demo.listViewVersions({ ...restored, id: "missing-view" }),
    404,
  );
  await expectDemoError(
    // Deleting with a stale row answers 409 before any state changes.
    () => demo.deleteView({ ...restored, version: 1 }),
    409,
    "view-changed",
  );
  const afterDelete = await demo.deleteView(restored);
  expect(afterDelete).toEqual({ id: restored.id });
  await expectDemoError(() => demo.listViewVersions(restored), 404);
});

/* ----------------- atomicity and persistence (review fix 1) -------------- */

type FaultyStore = Store & { putJson?: unknown };

/** Redirects every write into a failure, as a crashed disk would. */
function failDiskWrites(store: FaultyStore): void {
  store.putJson = async () => {
    throw new Error("disk full during write");
  };
}
function allowDiskWrites(store: FaultyStore): void {
  // The instance slot shadows the prototype method; deleting it restores the
  // real writes without touching the class.
  delete (store as { putJson?: unknown }).putJson;
}

test("atomicity: a failed write never leaves a live revision without its snapshot", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-view-atomic-"));
  const store = new Store(root);
  try {
    await store.init();
    const calendars = new Calendars(store);
    const views = new Views(store, calendars);
    await calendars.create({ name: "Work" });
    const view = await views.create({ name: "Work week", config: configA });

    // Inject a failing disk on the next write: the update must fail as a
    // whole. No live revision may exist without its snapshot afterwards.
    failDiskWrites(store);
    await expect(
      views.update(view.id, { version: 1, name: "Standups" }),
    ).rejects.toThrow("disk full during write");
    await expect(
      views.update(view.id, { version: 1, name: "Standups" }),
    ).rejects.toThrow("disk full during write");
    allowDiskWrites(store);

    const survived = await views.require(view.id);
    expect(survived.version).toBe(1);
    expect(survived.name).toBe("Work week");
    expect((await views.versions(view.id)).map((v) => v.version)).toEqual([1]);
    // The stored document still holds exactly the pre-fault pair.
    const doc = await store.json<unknown>("views", null);
    expect(doc).toMatchObject({
      views: [{ id: view.id, version: 1 }],
      versions: [{ view_id: view.id, version: 1 }],
    });

    // Recovery: the same update rides the still-valid v1 gate.
    const updated = await views.update(view.id, {
      version: 1,
      name: "Standups",
    });
    expect(updated.version).toBe(2);
    expect((await views.versions(view.id)).map((v) => v.version)).toEqual([
      1, 2,
    ]);
  } finally {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});

test("atomicity: a failed create or delete leaves no half state", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-view-atomic2-"));
  const store = new Store(root);
  try {
    await store.init();
    const calendars = new Calendars(store);
    const views = new Views(store, calendars);
    await calendars.create({ name: "Work" });

    // Creation: the failed write must not leave a row (orphaned from its v1).
    failDiskWrites(store);
    await expect(
      views.create({ name: "Work week", config: configA }),
    ).rejects.toThrow("disk full during write");
    allowDiskWrites(store);
    expect(await views.list()).toEqual([]);

    // Deletion: the failed write must not orphan the snapshots either.
    const view = await views.create({ name: "Work week", config: configA });
    const updated = await views.update(view.id, {
      version: 1,
      name: "Standups",
    });
    failDiskWrites(store);
    await expect(views.remove(view.id, updated.version)).rejects.toThrow(
      "disk full during write",
    );
    allowDiskWrites(store);
    expect((await views.list()).length).toBe(1);
    expect((await views.versions(view.id)).length).toBe(2);
    // Recovery: the delete then removes the row and its history together.
    const removed = await views.remove(view.id, updated.version);
    expect(removed).toEqual({ id: view.id });
    expect(await views.list()).toEqual([]);
    const doc = await store.json<unknown>("views", null);
    expect(doc).toEqual({ views: [], versions: [] });
  } finally {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});

test("persistence: legacy row/version pair files are adopted and collapse into one document", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-view-legacy-"));
  const store = new Store(root);
  try {
    await store.init();
    const calendars = new Calendars(store);
    const row: View = {
      id: "v-legacy",
      surface: "Kanban",
      name: "Legacy",
      layout: "month",
      version: 1,
      config: configA,
      created_at: "2026-12-13T00:00:00Z",
      updated_at: "2026-12-13T00:00:00Z",
    };
    const snapshot: ViewVersion = {
      view_id: row.id,
      version: 1,
      name: row.name,
      layout: row.layout,
      config: row.config,
      created_at: row.created_at,
    };
    // The first Task 4 commit stored two files; plant that layout.
    await store.putJson("views", [row]);
    await store.putJson("view-versions", [snapshot]);

    const views = new Views(store, calendars);
    expect((await views.list()).map((v) => v.id)).toEqual([row.id]);
    expect((await views.versions(row.id)).map((v) => v.version)).toEqual([1]);

    // The next write persists the combined document (legacy pair adopted,
    // v2 snapshot written with it, never rewritten).
    const updated = await views.update(row.id, { version: 1, name: "Renamed" });
    expect(updated.version).toBe(2);
    const doc = await store.json<unknown>("views", null);
    expect(doc).toMatchObject({
      views: [{ id: row.id, version: 2, name: "Renamed" }],
      versions: [
        { view_id: row.id, version: 1, name: "Legacy" },
        { view_id: row.id, version: 2, name: "Renamed" },
      ],
    });
    expect((await views.versions(row.id)).map((v) => v.version)).toEqual([
      1, 2,
    ]);
  } finally {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});

test("persistence: primitive stored state fails closed and is never overwritten", async () => {
  for (const primitive of [false, 0, "damaged", null]) {
    const root = await mkdtemp(join(tmpdir(), "agent-os-view-corrupt-"));
    try {
      const store = new Store(root);
      await store.init();
      // Valid JSON with the wrong top-level shape: the reader must refuse
      // it — never normalize it into an empty store the next save overwrites
      // (fix N1).
      await store.putJson("views", primitive);
      const views = new Views(store, new Calendars(store));
      await expect(views.list()).rejects.toMatchObject({
        status: 500,
        code: "state-corrupted",
      });
      await expect(views.create({ name: "X" })).rejects.toMatchObject({
        status: 500,
        code: "state-corrupted",
      });
      // The damaged document was not modified by either attempt.
      const bytes = await readFile(join(root, "state", "views.json"), "utf8");
      expect(JSON.parse(bytes)).toEqual(primitive);
    } finally {
      await rm(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    }
  }
});

test("persistence: a primitive view-versions sidecar fails closed too", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-view-corrupt2-"));
  try {
    const store = new Store(root);
    await store.init();
    await store.putJson("views", []);
    await store.putJson("view-versions", "damaged");
    const views = new Views(store, new Calendars(store));
    await expect(views.list()).rejects.toMatchObject({
      status: 500,
      code: "state-corrupted",
    });
    // The damaged sidecar's bytes were not touched.
    const bytes = await readFile(
      join(root, "state", "view-versions.json"),
      "utf8",
    );
    expect(JSON.parse(bytes)).toBe("damaged");
  } finally {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});

/* ---------------- partial config merges (review fix 4) ------------------- */

test("partial config patches preserve id lists; explicit empty arrays clear them", async () => {
  const work = await createWorkCalendar();
  const created = await api("/views", "POST", {
    name: "Work",
    config: { ...configA, calendars: [work.id] },
  });
  const view = expectView(created.data);

  // One filter edited: the two id lists are untouched.
  const searched = await api("/views/" + view.id, "PATCH", {
    version: 1,
    config: { search: "standup" },
  });
  expect(searched.status).toBe(200);
  expect((searched.data as View).config).toEqual({
    ...configA,
    calendars: [work.id],
    search: "standup",
  });

  // An empty patch preserves everything.
  const empty = await api("/views/" + view.id, "PATCH", {
    version: 2,
    config: {},
  });
  expect(empty.status).toBe(200);
  expect((empty.data as View).config).toEqual({
    ...configA,
    calendars: [work.id],
    search: "standup",
  });

  // Explicit empty list clears exactly that filter.
  const cleared = await api("/views/" + view.id, "PATCH", {
    version: 3,
    config: { calendars: [] },
  });
  expect(cleared.status).toBe(200);
  expect((cleared.data as View).config).toEqual({ ...configA, calendars: [] });
});

test("demo double: partial config patches preserve id lists", async () => {
  const demo = createDemoApi(memoryStorage());
  const calendar = await demo.createCalendar({ name: "Work" });
  const view = await demo.createView({
    name: "Work",
    config: { ...configA, calendars: [calendar.id] },
  });
  // The wire carries partial JSON; the rules decide what it means.
  const partial = (value: unknown): ViewConfig =>
    value as unknown as ViewConfig;

  const searched = await demo.updateView(view, {
    config: partial({ search: "x" }),
  });
  expect(searched.config).toEqual({
    ...configA,
    calendars: [calendar.id],
    search: "x",
  });

  const cleared = await demo.updateView(searched, {
    config: partial({ types: [] }),
  });
  expect(cleared.config).toEqual({
    ...configA,
    calendars: [calendar.id],
    search: "x",
    types: [],
  });
});

test("version-checked saves serialize: the loser of a race answers 409", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-os-view-race-"));
  const store = new Store(root);
  try {
    await store.init();
    const calendars = new Calendars(store);
    const views = new Views(store, calendars);
    await calendars.create({ name: "Work" });
    const view = await views.create({ name: "Work week", config: configA });
    // Reads straddle a macrotask boundary, so two unqueued saves would both
    // pass the version check against the same snapshot.
    const straddling = {
      root: store.root,
      json: async (key: string, fallback: unknown) => {
        const rows = await store.json(key, fallback);
        await new Promise((resolve) => setTimeout(resolve, 5));
        return rows;
      },
      putJson: (key: string, value: unknown) => store.putJson(key, value),
    } as unknown as Store;
    const racing = new Views(straddling, calendars);
    const results = await Promise.allSettled([
      racing.update(view.id, { version: 1, name: "A" }),
      racing.update(view.id, { version: 1, name: "B" }),
    ]);
    expect(results.filter((row) => row.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((row) => row.status === "rejected") as
      PromiseRejectedResult | undefined;
    expect((rejected?.reason as { code?: string }).code).toBe("view-changed");
    // One accepted save, one snapshot: history never records a lost write.
    expect((await views.versions(view.id)).map((row) => row.version)).toEqual([
      1, 2,
    ]);
  } finally {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});
