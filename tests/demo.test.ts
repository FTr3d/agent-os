import { expect, test, vi } from "vitest";
import type { Note } from "../shared/types";
import { DEMO_STORAGE_KEY } from "../src/demo";
import { ApiError } from "../src/api-error";
import { reviewedDemoApi as createDemoApi } from "./policy-fixture";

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
  const restored = (await api.restore(trashed.id, "restored.md")) as Note;
  expect(restored.content).toBe("updated");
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
  expect((await api.file("x-canonical", "Assets/raw.bin")).bytes).toEqual(
    bytes,
  );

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

test("migratedV5HistoryIdsPersistAcrossOperations", async () => {
  const store = storage();
  const seeded = createDemoApi(store);
  await seeded.note("Notes/Welcome.md");
  const raw = JSON.parse(store.getItem(DEMO_STORAGE_KEY)!);
  const v5 = JSON.stringify({ ...raw, version: 5, history: undefined });
  store.setItem(DEMO_STORAGE_KEY, v5);

  const api = createDemoApi(store);
  const [snapshot] = await api.snapshots("x-canonical");
  expect(snapshot.cause).toBe("migration");
  expect((await api.snapshots("x-canonical"))[0].id).toBe(snapshot.id);

  const bytes = await api.snapshotFile(
    "x-canonical",
    snapshot.id,
    "Notes/Welcome.md",
  );
  expect(new TextDecoder().decode(bytes.bytes)).toContain("Welcome");
  const preview = await api.restorePreview(
    "x-canonical",
    snapshot.id,
    "Notes/Welcome.md",
  );
  expect(preview.snapshotId).toBe(snapshot.id);

  const fresh = createDemoApi(store);
  expect((await fresh.snapshots("x-canonical"))[0].id).toBe(snapshot.id);
  expect(
    (await fresh.restorePreview("x-canonical", snapshot.id, "Notes/Welcome.md"))
      .snapshotId,
  ).toBe(snapshot.id);
  expect(JSON.parse(store.getItem(DEMO_STORAGE_KEY)!).version).toBe(6);

  const blocked = storage();
  blocked.setItem(DEMO_STORAGE_KEY, v5);
  const full = createDemoApi({
    getItem: blocked.getItem,
    setItem() {
      throw new Error("QuotaExceededError");
    },
  });
  await expect(full.snapshots("x-canonical")).rejects.toThrow(
    /Browser storage.*full/,
  );
  expect(blocked.getItem(DEMO_STORAGE_KEY)).toBe(v5);
});

test("binaryOverwriteOfNotePreservesBytesAndHistory", async () => {
  const api = createDemoApi(storage());
  const path = "Notes/mixed.md";
  const note = await api.create(path, "plain text");
  const bytes = new Uint8Array([0, 255, 0, 1, 2, 254]);
  const meta = await api.saveWorkspaceFile(
    "x-canonical",
    path,
    note.revision,
    bytes,
  );
  expect(meta.kind).toBe("binary");
  await expect(api.note(path)).rejects.toMatchObject({ status: 404 });

  const read = await api.file("x-canonical", path);
  expect(read.file.kind).toBe("binary");
  expect(read.bytes).toEqual(bytes);

  const history = await api.snapshots("x-canonical");
  const written = history.find((snapshot) => snapshot.cause === "file:write")!;
  const original = history.find(
    (snapshot) => snapshot.cause === "file:create",
  )!;
  const writtenBytes = await api.snapshotFile("x-canonical", written.id, path);
  expect(writtenBytes.file.kind).toBe("binary");
  expect(writtenBytes.bytes).toEqual(bytes);
  expect(
    new TextDecoder().decode(
      (await api.snapshotFile("x-canonical", original.id, path)).bytes,
    ),
  ).toBe("plain text");

  const text = await api.saveWorkspaceFile(
    "x-canonical",
    path,
    meta.revision,
    new TextEncoder().encode("later text"),
  );
  expect(text.kind).toBe("text");
  const preview = await api.restorePreview("x-canonical", written.id, path);
  expect(preview.changes).toEqual([
    expect.objectContaining({ path, action: "change", kind: "binary" }),
  ]);
  await api.applyRestore("x-canonical", preview.token, false);

  const restored = await api.file("x-canonical", path);
  expect(restored.file.kind).toBe("binary");
  expect(restored.bytes).toEqual(bytes);
  const head = (await api.snapshots("x-canonical"))[0];
  expect(head.cause).toBe("restore");
  expect((await api.snapshotFile("x-canonical", head.id, path)).bytes).toEqual(
    bytes,
  );
});

test("purgeRejectsNewSnapshotsAfterPreview", async () => {
  const api = createDemoApi(storage());
  const preview = await api.purgePreview("x-canonical");
  const newer = await api.createSnapshot("x-canonical", { cause: "manual" });
  await expect(
    api.purgeHistory("x-canonical", preview.token, true),
  ).rejects.toMatchObject({ status: 409 });
  const remaining = await api.snapshots("x-canonical");
  expect(remaining.map((snapshot) => snapshot.id)).toContain(newer.id);
  expect(remaining.length).toBe(preview.snapshots.length + 1);
});

test("directoryOnlyRestorePreservesFolders", async () => {
  const store = storage();
  const api = createDemoApi(store);
  await api.folder("empty");
  const snapshot = await api.createSnapshot("x-canonical", { cause: "manual" });

  const strip = () => {
    const raw = JSON.parse(store.getItem(DEMO_STORAGE_KEY)!);
    raw.folders = raw.folders.filter((path: string) => path !== "empty");
    store.setItem(DEMO_STORAGE_KEY, JSON.stringify(raw));
  };
  strip();

  const preview = await api.restorePreview("x-canonical", snapshot.id);
  const directory = preview.changes.find((change) => change.path === "empty");
  expect(directory).toMatchObject({ path: "empty", action: "add" });
  expect((directory as { entryKind?: string }).entryKind).toBe("folder");
  expect(preview.changes.every((change) => change.path === "empty")).toBe(true);

  const applied = await api.applyRestore("x-canonical", preview.token, true);
  expect(applied.cause).toBe("restore");
  expect(await api.entries()).toContainEqual({
    path: "empty",
    kind: "folder",
  });

  strip();
  const replay = await api.restorePreview("x-canonical", applied.id);
  expect(
    replay.changes.some(
      (change) =>
        change.path === "empty" &&
        change.action === "add" &&
        (change as { entryKind?: string }).entryKind === "folder",
    ),
  ).toBe(true);
  await api.applyRestore("x-canonical", replay.token, true);
  expect(await api.entries()).toContainEqual({
    path: "empty",
    kind: "folder",
  });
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

test("binaryConvertedNotePathStaysUniqueAndReadable", async () => {
  const store = storage();
  const api = createDemoApi(store);
  const path = "Notes/converted.md";
  const note = await api.create(path, "text");
  const bytes = new Uint8Array([0, 255, 1, 2]);
  await api.saveWorkspaceFile("x-canonical", path, note.revision, bytes);

  await expect(api.create(path, "replacement")).rejects.toMatchObject({
    status: 409,
  });
  await expect(api.folder(path)).rejects.toMatchObject({ status: 409 });

  const fresh = createDemoApi(store);
  const file = (await fresh.files("x-canonical")).find(
    (entry) => entry.path === path,
  );
  expect(file).toMatchObject({ path, kind: "binary" });
  expect((await fresh.file("x-canonical", path)).bytes).toEqual(bytes);
});

test("generalMarkdownOutsideNoteBoundaryStaysGeneralFile", async () => {
  const store = storage();
  const api = createDemoApi(store);
  const path = ".github/guide.md";
  const bytes = new TextEncoder().encode("# Guide\n");
  const created = await api.createWorkspaceFile("x-canonical", path, bytes);
  expect(created.kind).toBe("text");

  const fresh = createDemoApi(store);
  expect(
    (await fresh.files("x-canonical")).find((file) => file.path === path),
  ).toMatchObject({ path, kind: "text" });
  expect((await fresh.file("x-canonical", path)).bytes).toEqual(bytes);
  expect(await fresh.entries()).not.toContainEqual({
    path: ".github",
    kind: "folder",
  });
});

test("scopedFolderRestoreRejectsFileCreatedAfterPreview", async () => {
  const store = storage();
  const api = createDemoApi(store);
  await api.folder("scope");
  const note = await api.create("scope/a.md", "snapshot text");
  const snapshot = await api.createSnapshot("x-canonical", {
    cause: "manual",
  });

  const raw = JSON.parse(store.getItem(DEMO_STORAGE_KEY)!);
  raw.notes = raw.notes.filter(
    (entry: { path: string }) => entry.path !== note.path,
  );
  store.setItem(DEMO_STORAGE_KEY, JSON.stringify(raw));

  const preview = await api.restorePreview("x-canonical", snapshot.id, "scope");
  expect(preview.changes).toContainEqual(
    expect.objectContaining({
      path: "scope/a.md",
      action: "add",
      entryKind: "file",
    }),
  );

  await api.create("scope/a.md", "new unreviewed text");
  await expect(
    api.applyRestore("x-canonical", preview.token, false),
  ).rejects.toMatchObject({ status: 409 });
  expect((await api.note("scope/a.md")).content).toBe("new unreviewed text");
  expect((await api.snapshots("x-canonical"))[0].cause).toBe("file:create");
});

test("scopedFolderRestoreRejectsNewDescendantAfterPreview", async () => {
  const store = storage();
  const api = createDemoApi(store);
  await api.folder("empty");
  const snapshot = await api.createSnapshot("x-canonical", {
    cause: "manual",
  });

  const raw = JSON.parse(store.getItem(DEMO_STORAGE_KEY)!);
  raw.folders = raw.folders.filter((path: string) => path !== "empty");
  store.setItem(DEMO_STORAGE_KEY, JSON.stringify(raw));

  const preview = await api.restorePreview("x-canonical", snapshot.id, "empty");
  expect(preview.changes).toContainEqual(
    expect.objectContaining({
      path: "empty",
      action: "add",
      kind: "directory",
      entryKind: "folder",
    }),
  );

  await api.create("empty/new.md", "new descendant");
  await expect(
    api.applyRestore("x-canonical", preview.token, false),
  ).rejects.toMatchObject({ status: 409 });
  expect((await api.note("empty/new.md")).content).toBe("new descendant");
  expect((await api.snapshots("x-canonical"))[0].cause).toBe("file:create");
});

test("scopedRestoreOfSnapshotDirectoryOccupiedByFileRecreatesDirectory", async () => {
  const store = storage();
  const api = createDemoApi(store);
  await api.folder("empty");
  const snapshot = await api.createSnapshot("x-canonical", {
    cause: "manual",
  });

  const raw = JSON.parse(store.getItem(DEMO_STORAGE_KEY)!);
  raw.folders = raw.folders.filter((path: string) => path !== "empty");
  raw.files.push({
    path: "empty",
    kind: "binary",
    revision: crypto.randomUUID(),
    size: 2,
    mediaType: "application/octet-stream",
    content: "AQI=",
    encoding: "base64",
  });
  store.setItem(DEMO_STORAGE_KEY, JSON.stringify(raw));

  const preview = await api.restorePreview("x-canonical", snapshot.id, "empty");
  expect(preview.changes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: "empty",
        action: "remove",
        kind: "binary",
        entryKind: "file",
      }),
      expect.objectContaining({
        path: "empty",
        action: "add",
        kind: "directory",
        entryKind: "folder",
      }),
    ]),
  );
  await api.applyRestore("x-canonical", preview.token, false);

  const fresh = createDemoApi(store);
  expect(await fresh.entries()).toContainEqual({
    path: "empty",
    kind: "folder",
  });
  expect(
    (await fresh.files("x-canonical")).some((file) => file.path === "empty"),
  ).toBe(false);
});

test("v1 browser data migrates through every version and note admission counts UTF-8 bytes", async () => {
  const store = storage();
  const seeded = createDemoApi(store);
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
  expect((await api.tasks()).length).toBe(raw.tasks.length);
  expect(await api.projects()).toEqual([]);
  const persisted = JSON.parse(store.getItem(DEMO_STORAGE_KEY)!);
  expect(persisted.version).toBe(6);
  expect(persisted.projects).toEqual([]);
  expect(persisted.files.length).toBeGreaterThan(0);
  expect(persisted.history[0]).toEqual(
    expect.objectContaining({
      cause: "migration",
      label: "Preserved browser data",
    }),
  );
  expect(persisted.notes.map((note: { path: string }) => note.path)).toEqual(
    expect.arrayContaining(
      raw.notes.map((note: { path: string }) => note.path),
    ),
  );

  // A body whose UTF-16 length is under the cap but whose exact UTF-8 byte
  // length is over it must be refused before it is stored.
  const limit = 8 * 1024 * 1024;
  const multibyte = "é".repeat(Math.ceil((limit + 1) / 2));
  expect(multibyte.length).toBeLessThanOrEqual(limit);
  const overflow = await api.create("Notes/utf8-over.md", multibyte).then(
    () => null,
    (error: unknown) => error as { status?: number; data?: { code?: string } },
  );
  expect(overflow).not.toBeNull();
  expect(overflow?.status).toBe(413);
  expect(overflow?.data?.code).toBe("NOTE_TOO_LARGE");
  await expect(api.note("Notes/utf8-over.md")).rejects.toMatchObject({
    status: 404,
  });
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

test("demo errors are real ApiErrors with the HTTP error-body shape", async () => {
  const api = createDemoApi(storage());
  const [agent] = await api.agents();
  // The seeded agent has a bound session: deletion is refused with 409.
  const error = await api.deleteAgent(agent.id).then(
    () => null,
    (e: unknown) => e,
  );
  // CHANGED (finding 7 ruling): demo errors match the real error contract —
  // `instanceof ApiError` with `data` shaped like the HTTP error body, so the
  // Agents surface's force-delete branch behaves exactly as in HTTP mode.
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(409);
  expect((error as ApiError).data).toMatchObject({
    error: "Agent still has chat sessions",
    code: "agent-in-use",
  });
});

test("demo chat/session/agent deletion creates chat-session trash entries with HTTP semantics and restores by kind", async () => {
  const api = createDemoApi(storage());
  const [seeded] = await api.chatSessions();
  // A turn so the transcript rides along in the trash record.
  await api.createChatTurn(seeded.id, "Hello", "turn-1");
  const before = (await api.trashList()).length;
  await api.deleteChatSession(seeded.id);
  const trash = await api.trashList();
  expect(trash.length).toBe(before + 1);
  const item = trash[trash.length - 1];
  expect((item as { kind?: string }).kind).toBe("chat-session");
  const payload = JSON.parse(item.content) as {
    session: { id: string };
    messages: unknown[];
  };
  expect(payload.session.id).toBe(seeded.id);
  expect(payload.messages.length).toBe(2);
  // File-target overrides for chat records are rejected, exactly like HTTP.
  await expect(api.restore(item.id, "leaked.md")).rejects.toMatchObject({
    status: 400,
  });
  // Default restoration writes back into the sessions/messages stores.
  const restored = await api.restore(item.id);
  expect(restored).toMatchObject({ id: seeded.id });
  const detail = await api.chatSession(seeded.id);
  expect(detail.messages.length).toBe(2);
  expect((await api.trashList()).length).toBe(before);
  // Force-deleting an agent trashes its sessions with the same semantics.
  // The seeded agent has two bound sessions now (the restored one + this one).
  const [agent] = await api.agents();
  const created = await api.createChatSession({ agentId: agent.id });
  await expect(api.deleteAgent(agent.id)).rejects.toMatchObject({
    status: 409,
  });
  await api.deleteAgent(agent.id, true);
  const after = await api.trashList();
  expect(after.length).toBe(before + 2);
  for (const entry of after.slice(before))
    expect((entry as { kind?: string }).kind).toBe("chat-session");
  expect(
    after.some(
      (entry) =>
        (JSON.parse(entry.content) as { session: { id: string } }).session
          .id === created.id,
    ),
  ).toBe(true);
});
