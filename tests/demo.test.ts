import { expect, test, vi } from "vitest";
import { createDemoApi, DEMO_STORAGE_KEY } from "../src/demo";

test("demo note lifecycle validates paths, creates parents, rejects stale and colliding operations", async () => {
  const api = createDemoApi(storage());
  await api.folder("Projects");
  await expect(api.folder("Missing/child")).rejects.toMatchObject({
    status: 404,
  });
  for (const path of [
    "../bad.md",
    "/bad.md",
    ".secret/a.md",
    "bad.txt",
    "a\\b.md",
  ]) {
    await expect(api.create(path)).rejects.toMatchObject({ status: 400 });
  }
  const note = await api.create("Projects/nested/a.md", "exact\r\ncontent");
  expect(await api.entries()).toContainEqual({
    path: "Projects/nested",
    kind: "folder",
  });
  await expect(api.folder(note.path)).rejects.toMatchObject({ status: 409 });
  await expect(api.create("Projects")).rejects.toMatchObject({ status: 400 });
  await api.create("occupied.md");
  await expect(api.rename(note, "occupied.md")).rejects.toMatchObject({
    status: 409,
  });
  const moved = await api.rename(note, "Notes/moved.md");
  await expect(api.trash(note)).rejects.toMatchObject({ status: 404 });
  const saved = await api.save(moved, "updated");
  await expect(api.rename(moved, "stale.md")).rejects.toMatchObject({
    status: 409,
  });
  await expect(api.trash(moved)).rejects.toMatchObject({ status: 409 });
  const trashed = await api.trash(saved);
  expect(await api.trashList()).toEqual([trashed]);
  await api.create(saved.path);
  await expect(api.restore(trashed.id)).rejects.toMatchObject({ status: 409 });
  expect((await api.restore(trashed.id, "restored.md")).content).toBe(
    "updated",
  );
  expect(await api.trashList()).toEqual([]);
  await expect(api.restore(trashed.id)).rejects.toMatchObject({ status: 404 });
});

test("demo tasks preserve transition guards, revisions, simulation and reload persistence", async () => {
  const store = storage(),
    api = createDemoApi(store);
  expect((await api.tasks()).length).toBeGreaterThan(0);
  await expect(api.createTask(" ", "")).rejects.toMatchObject({ status: 400 });
  const inbox = await api.createTask("Test", "");
  await expect(api.simulate(inbox)).rejects.toMatchObject({ status: 400 });
  await expect(api.updateTask(inbox, { status: "done" })).rejects.toMatchObject(
    { status: 400 },
  );
  await expect(
    api.updateTask(inbox, { status: "ready" }),
  ).rejects.toMatchObject({ status: 400 });
  const ready = await api.updateTask(inbox, {
    status: "ready",
    brief: "A bounded brief",
  });
  await expect(api.updateTask(inbox, { title: "stale" })).rejects.toMatchObject(
    { status: 409 },
  );
  await expect(api.simulate(inbox)).rejects.toMatchObject({ status: 409 });
  const output = await api.simulate(ready);
  expect(output).toMatchObject({
    taskId: ready.id,
    brief: ready.brief,
    simulated: true,
  });
  expect(output.output).toContain("SIMULATION — no agent ran");
  const doing = await api.updateTask(ready, {
    status: "doing",
    id: "ignored",
    revision: 999,
  });
  expect(doing.id).toBe(ready.id);
  await expect(api.updateTask(doing, { status: "done" })).rejects.toMatchObject(
    { status: 400 },
  );
  const done = await api.updateTask(doing, {
    status: "done",
    outcome: "Manually checked",
  });
  expect(
    (await createDemoApi(store).tasks()).find((t) => t.id === done.id),
  ).toEqual(done);
});

test("demo projects link existing samples, reject stale or incomplete writes and migrate v1 browser data", async () => {
  const store = storage(),
    seeded = createDemoApi(store);
  await seeded.projects();
  const raw = JSON.parse(store.getItem(DEMO_STORAGE_KEY)!);
  store.setItem(
    DEMO_STORAGE_KEY,
    JSON.stringify({
      version: 1,
      notes: raw.notes,
      folders: raw.folders,
      trash: raw.trash,
      tasks: raw.tasks,
    }),
  );
  const api = createDemoApi(store);
  expect(await api.projects()).toEqual([]);
  const task = (await api.tasks())[0];
  await expect(
    api.createProject({
      title: " ",
      outcome: "",
      status: "planned",
      taskIds: [],
      notePaths: [],
    }),
  ).rejects.toMatchObject({ status: 400 });
  const project = await api.createProject({
    title: "Demo project",
    outcome: "",
    status: "active",
    taskIds: [task.id, task.id],
    notePaths: ["Notes/Welcome.md"],
  });
  expect(project.taskIds).toEqual([task.id]);
  await expect(
    api.updateProject(project, { status: "completed" }),
  ).rejects.toMatchObject({ status: 400 });
  const saved = await createDemoApi(store).updateProject(project, {
    status: "completed",
    outcome: "Done by hand",
  });
  expect(saved.revision).toBe(2);
  expect(
    (await createDemoApi(store).projects()).find((p) => p.id === project.id),
  ).toEqual(saved);
  await expect(
    createDemoApi(store).updateProject(project, { title: "stale" }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    createDemoApi(store).deleteProject(project),
  ).rejects.toMatchObject({ status: 409 });
  await expect(createDemoApi(store).deleteProject(saved)).rejects.toMatchObject(
    { status: 400 },
  );
  const added = await createDemoApi(store).addTaskToProject(
    saved,
    "From the project",
  );
  expect(added.project.taskIds).toContain(added.task.id);
  expect(added.task.status).toBe("inbox");
  const noteLink = await createDemoApi(store).addNoteToProject(
    added.project,
    "Projects/brief.md",
  );
  expect(noteLink.project.notePaths).toContain("Projects/brief.md");
  const archived = await createDemoApi(store).archiveProject(noteLink.project);
  expect(archived.archivedAt).toBeTruthy();
  const restored = await createDemoApi(store).restoreProject(archived);
  expect(restored.archivedAt).toBeNull();
  await expect(
    createDemoApi(store).archiveProject(archived),
  ).rejects.toMatchObject({ status: 409 });
  await createDemoApi(store).deleteProject(
    await createDemoApi(store).archiveProject(restored),
  );
  expect(
    (await createDemoApi(store).projects()).find((p) => p.id === project.id),
  ).toBeUndefined();
  expect(
    (await createDemoApi(store).tasks()).some((t) => t.id === task.id),
  ).toBe(true);
});

test("invalid or incompatible stored data is preserved and reported, never silently reset", async () => {
  const store = storage();
  const valid = (() => {
    const s = createDemoApi(store);
    return s.entries();
  })();
  await valid;
  const seed = JSON.parse(store.getItem(DEMO_STORAGE_KEY)!);
  for (const raw of [
    "not json",
    JSON.stringify({ ...seed, version: 99 }),
    JSON.stringify({ ...seed, notes: [{ path: "../bad.md", content: 3 }] }),
    JSON.stringify({
      ...seed,
      tasks: [{ ...seed.tasks[0], status: "invalid" }],
    }),
    JSON.stringify({ ...seed, folders: ["Notes", "Notes"] }),
  ]) {
    store.setItem(DEMO_STORAGE_KEY, raw);
    await expect(createDemoApi(store).entries()).rejects.toThrow(
      /Demo data.*(invalid|version)/,
    );
    expect(store.getItem(DEMO_STORAGE_KEY)).toBe(raw);
  }
});
test("unavailable or full browser storage reports an actionable error and leaves saved state intact", async () => {
  const blocked = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };
  await expect(createDemoApi(blocked).entries()).rejects.toThrow(
    /Browser storage.*unavailable/,
  );
  const store = storage(),
    api = createDemoApi(store),
    note = await api.create("test.md");
  const full = createDemoApi({
    getItem: store.getItem,
    setItem: blocked.setItem,
  });
  await expect(full.save(note, "must not succeed")).rejects.toThrow(
    /Browser storage.*full/,
  );
  expect((await api.note(note.path)).content).toBe("");
});

test("demo general files are versioned fixtures, preserve v4 data and reject host registration", async () => {
  const store = storage();
  const seeded = createDemoApi(store);
  const initial = await seeded.files("x-canonical");
  expect(initial).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: "Assets/browser-demo.png",
        kind: "binary",
      }),
      expect.objectContaining({ path: "Attachments/readme.txt", kind: "text" }),
      expect.objectContaining({ path: "Notes/Welcome.md", kind: "text" }),
    ]),
  );
  const image = await seeded.file("x-canonical", "Assets/browser-demo.png");
  expect(image.file.kind).toBe("binary");
  expect(image.bytes.length).toBe(image.file.size);
  expect(image.bytes[0]).toBe(0x89);

  const first = await seeded.filesPage("x-canonical", { limit: 1 });
  expect(first.files).toHaveLength(1);
  expect(first.nextCursor).toBeTruthy();
  expect(first.warnings).toEqual([]);
  const rest = await seeded.filesPage("x-canonical", {
    cursor: first.nextCursor!,
    limit: 100,
  });
  expect(rest.files.length).toBeGreaterThan(0);
  expect(
    new Set([...first.files, ...rest.files].map((file) => file.path)).size,
  ).toBeGreaterThan(1);
  await expect(
    seeded.filesPage("x-canonical", { cursor: "bad" }),
  ).rejects.toMatchObject({ status: 400 });

  const raw = JSON.parse(store.getItem(DEMO_STORAGE_KEY)!);
  expect(raw.version).toBe(6);
  const v4 = { ...raw, version: 4 };
  delete v4.files;
  store.setItem(DEMO_STORAGE_KEY, JSON.stringify(v4));

  const migrated = createDemoApi(store);
  expect(await migrated.note("Notes/Welcome.md")).toEqual(
    expect.objectContaining({ path: "Notes/Welcome.md" }),
  );
  expect((await migrated.files("x-canonical")).length).toBeGreaterThan(0);
  await expect(
    migrated.file("x-canonical", ".git/config"),
  ).rejects.toMatchObject({ status: 400 });
  await expect(migrated.file("x-canonical", ".env")).rejects.toMatchObject({
    status: 403,
  });
  await expect(
    migrated.file("x-canonical", ".git-credentials"),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    migrated.registerWorkspace({ path: "/host/only" }),
  ).rejects.toMatchObject({ status: 501 });
});

test("demo history snapshots, restore previews and purge preserve tasks and report limits", async () => {
  const store = storage();
  const api = createDemoApi(store);
  const tasksBefore = await api.tasks();
  const note = await api.create("Notes/history.md", "one");
  const snapshot = await api.createSnapshot("x-canonical", {
    cause: "manual",
    label: "before edit",
    actor: "demo",
  });
  const saved = await api.save(note, "two");
  expect((await api.snapshots("x-canonical"))[0].cause).toBe("file:save");
  expect(
    (await api.snapshots("x-canonical", "Notes/history.md")).length,
  ).toBeGreaterThan(0);
  const bytes = await api.snapshotFile(
    "x-canonical",
    snapshot.id,
    "Notes/history.md",
  );
  expect(new TextDecoder().decode(bytes.bytes)).toBe("one");
  expect(bytes.file.revision).toBe(note.revision);

  const preview = await api.restorePreview(
    "x-canonical",
    snapshot.id,
    "Notes/history.md",
  );
  expect(preview.changes).toEqual([
    expect.objectContaining({
      path: "Notes/history.md",
      action: "change",
      kind: "text",
    }),
  ]);
  expect(preview.changes[0].diff).toContain("+one");
  expect(preview.warnings.join(" ")).toMatch(/not host Git protection/i);
  const applied = await api.applyRestore("x-canonical", preview.token, false);
  expect(applied.cause).toBe("restore");
  expect((await api.note("Notes/history.md")).content).toBe("one");
  expect(await api.tasks()).toEqual(tasksBefore);
  expect((await api.snapshots("x-canonical"))[0].cause).toBe("restore");

  const purge = await api.purgePreview("x-canonical");
  expect(purge.secureErase).toBe(false);
  expect(purge.warnings.join(" ")).toMatch(/No secure-erasure guarantee/i);
  await expect(
    api.purgeHistory("x-canonical", purge.token, false),
  ).rejects.toMatchObject({ status: 400 });
  const purged = await api.purgeHistory("x-canonical", purge.token, true);
  expect(purged).toMatchObject({ secureErase: false });
  expect(purged.detail).toMatch(/No secure-erasure guarantee/i);
  expect(await api.snapshots("x-canonical")).toEqual([]);
  expect((await api.note("Notes/history.md")).content).toBe("one");
  expect(await api.tasks()).toEqual(tasksBefore);

  expect(saved.revision).toBeTruthy();
});

test("demo general files round-trip binary through history and update with revisions", async () => {
  const api = createDemoApi(storage());
  const bytes = new Uint8Array([0, 255, 1, 2, 3]);
  const created = await api.createWorkspaceFile(
    "x-canonical",
    "Assets/raw.bin",
    bytes,
  );
  expect(created.kind).toBe("binary");
  expect((await api.file("x-canonical", "Assets/raw.bin")).bytes).toEqual(bytes);

  const updated = await api.saveWorkspaceFile(
    "x-canonical",
    "Assets/raw.bin",
    created.revision,
    new TextEncoder().encode("plain"),
  );
  expect(updated.kind).toBe("text");
  await expect(
    api.saveWorkspaceFile(
      "x-canonical",
      "Assets/raw.bin",
      created.revision,
      new TextEncoder().encode("stale"),
    ),
  ).rejects.toMatchObject({ status: 409 });
  const snapshots = await api.snapshots("x-canonical");
  expect(snapshots.map((snapshot) => snapshot.cause)).toContain("file:create");
  expect(snapshots.map((snapshot) => snapshot.cause)).toContain("file:write");
});

test("demo history migration preserves v5 browser data and reports quota failure", async () => {
  const store = storage();
  const seeded = createDemoApi(store);
  await seeded.note("Notes/Welcome.md");
  const raw = JSON.parse(store.getItem(DEMO_STORAGE_KEY)!);
  const v5 = { ...raw, version: 5 };
  delete v5.history;
  store.setItem(DEMO_STORAGE_KEY, JSON.stringify(v5));

  const migrated = createDemoApi(store);
  expect(await migrated.note("Notes/Welcome.md")).toEqual(
    expect.objectContaining({ path: "Notes/Welcome.md" }),
  );
  expect((await migrated.snapshots("x-canonical")).length).toBe(1);
  expect((await migrated.snapshots("x-canonical"))[0].cause).toBe("migration");

  const full = createDemoApi({
    getItem: store.getItem,
    setItem() {
      throw new Error("QuotaExceededError");
    },
  });
  await expect(
    full.createSnapshot("x-canonical", { cause: "manual" }),
  ).rejects.toThrow(/Browser storage.*full/);
});

function storage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}
test("demo seeds browser-only sample notes and persists edits across instances without fetch", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("no network"));
  try {
    const store = storage(),
      api = createDemoApi(store);
    const entries = await api.entries();
    expect(entries.some((e) => e.kind === "file")).toBe(true);
    const note = await api.create("Notes/test.md", "hello");
    const saved = await api.save(note, "edited");
    expect(saved.revision).not.toBe(note.revision);
    await expect(
      createDemoApi(store).save(note, "other tab stale"),
    ).rejects.toMatchObject({ status: 409 });
    expect(await createDemoApi(store).note(note.path)).toEqual(saved);
    await expect(api.save(note, "stale")).rejects.toMatchObject({
      status: 409,
    });
    expect(store.getItem(DEMO_STORAGE_KEY)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});
