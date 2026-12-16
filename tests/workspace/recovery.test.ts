import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import type { Server } from "node:http";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { promises as fsPromises } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../../domain/app.js";
import { Store } from "../../domain/core/store.js";
import { Policy } from "../../domain/core/policy.js";
import { WriteGate } from "../../domain/core/gate.js";
import {
  WorkspaceFiles,
  WorkspaceRegistry,
} from "../../domain/workspace/files.js";
import { History, HistoryError } from "../../domain/workspace/history.js";
import {
  Recovery,
  type RecoveryIntent,
} from "../../domain/workspace/recovery.js";
import type { RecoveryHealth } from "../../shared/types.js";
import { loadWorkspace } from "../../domain/workspace/workspace.js";
import { RecoveryPolicyStore } from "../../domain/workspace/recovery-policy.js";

// Portable by default; the runtime sets TMPDIR to the agent scratch area.
const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-canonical";

let dataRoot: string;
let primary: string;
let storeRoot: string;
let workspaces: WorkspaceRegistry;
let workspace: Awaited<ReturnType<typeof loadWorkspace>>;
let files: WorkspaceFiles;
let history: History;
let store: Store;
let recovery: Recovery;
let server: Server | null = null;

async function baseSetup(): Promise<void> {
  await mkdir(SCRATCH, { recursive: true });
  dataRoot = await mkdtemp(join(SCRATCH, "agent-os-recovery-"));
  primary = join(dataRoot, "workspace");
  storeRoot = join(dataRoot, "history");
  await mkdir(primary, { recursive: true });
  workspace = await loadWorkspace(dataRoot, { root: primary });
  workspaces = new WorkspaceRegistry(dataRoot, { protectedPaths: [storeRoot] });
  await workspaces.init(workspace);
  files = new WorkspaceFiles(workspaces);
  store = new Store(dataRoot, { workspaceRoot: primary });
  await store.init();
}

async function recoverWith(
  factory: (history: History) => Recovery = (h) =>
    new Recovery(dataRoot, workspaces, files, h),
): Promise<void> {
  history = new History(dataRoot, workspaces, {
    storeRoot,
    readAttempts: 3,
    retryDelayMs: 5,
    debounceMs: 5,
    scanIntervalMs: 0,
  });
  await history.init();
  recovery = factory(history);
  await recovery.init();
}

beforeEach(async () => {
  await baseSetup();
  await recoverWith();
});

afterEach(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server!.close((error) => (error ? reject(error) : resolve())),
    );
  server = null;
  await history?.stop();
  await rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

async function startApp() {
  seedReviewedPolicySync(dataRoot);
  const app = createApp(dataRoot, {
    workspaceRoot: primary,
    historyStore: storeRoot,
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server!.once("listening", resolve));
  const base = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
  const call = async (path: string, method = "GET", body?: unknown) => {
    const response = await fetch(base + "/api" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      data: text ? (JSON.parse(text) as unknown) : null,
    };
  };
  return { app, base, call };
}

async function snapshotIds(): Promise<string[]> {
  return (await history.list(WORKSPACE_ID)).map((snapshot) => snapshot.id);
}

async function latestCause(): Promise<string | null> {
  const list = await history.list(WORKSPACE_ID);
  return list[0]?.cause ?? null;
}

/** Every mutation in this suite is made through a real owning service. */
test("checkpointsEveryMutationPath", async () => {
  const { app, call } = await startApp();
  const appHistory = app.locals.history as History;
  const appRecovery = app.locals.recovery as Recovery;
  expect(appHistory).toBeTruthy();
  expect(appRecovery).toBeTruthy();

  // User create + save through the public note API.
  const created = await call("/files", "POST", {
    path: "Notes/user.md",
    content: "# One\n",
  });
  expect(created.status).toBe(201);
  const saved = await call("/file", "PUT", {
    path: "Notes/user.md",
    revision: (created.data as { revision: string }).revision,
    content: "# Two\n",
  });
  expect(saved.status).toBe(200);

  // An approved agent write through the real write gate.
  const policy = new Policy(store, WORKSPACE_ID);
  await policy.create({
    principal: "agent:test:default",
    scope: { workspaceId: WORKSPACE_ID, notePaths: ["Agent/approved.md"] },
    verbs: ["write"],
  });
  const gate = new WriteGate(store, policy, appRecovery, WORKSPACE_ID);
  const agent = await gate.write({
    principal: "agent:test:default",
    verb: "write",
    path: "Agent/approved.md",
    baseRevision: null,
    content: "agent bytes",
  });
  expect(agent.ok).toBe(true);

  const snapshots = await appHistory.list(WORKSPACE_ID);
  const causes = snapshots.map((s) => s.cause);
  // Every mutation leaves its own checkpoint. An editor save coalesces its
  // pre state with the latest snapshot — a save point is not a new state, so
  // the duplicate commit is skipped (ten autosaves are ten checkpoints) —
  // while a create has no prior snapshot and an agent write keeps an
  // explicit pre.
  for (const cause of ["file:create", "agent:write"]) {
    expect(causes).toContain(cause);
    expect(causes).toContain(`pre:${cause}`);
  }
  expect(causes.filter((cause) => cause === "file:save")).toHaveLength(1);
  expect(causes).not.toContain("pre:file:save");
  // The undo target still exists: the snapshot before the save is the note's
  // pre-change bytes.
  const saveIndex = snapshots.findIndex((s) => s.cause === "file:save");
  expect(
    (
      await appHistory.readFile(
        WORKSPACE_ID,
        snapshots[saveIndex + 1].id,
        "Notes/user.md",
      )
    )?.toString(),
  ).toBe("# One\n");
  const post = snapshots.find((s) => s.cause === "agent:write")!;
  expect(
    (
      await appHistory.readFile(WORKSPACE_ID, post.id, "Agent/approved.md")
    )?.toString(),
  ).toBe("agent bytes");
});

class FailingHistory extends History {
  failPre = false;
  failPost = false;
  override async checkpoint(
    workspaceId: string,
    input: { cause: string; label?: string | null; actor: string },
  ) {
    if (this.failPre && input.cause.startsWith("pre:"))
      throw new HistoryError(
        "STORE_WRITE_FAILED",
        "simulated pre-checkpoint failure",
      );
    if (this.failPost && !input.cause.startsWith("pre:"))
      throw new HistoryError(
        "STORE_WRITE_FAILED",
        "simulated post-checkpoint failure",
      );
    return super.checkpoint(workspaceId, input);
  }
}

test("refusesMutationIfPreCheckpointFails", async () => {
  await writeFile(join(primary, "keep.md"), "before");
  await history.stop();
  await rm(storeRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
  const failing = new FailingHistory(dataRoot, workspaces, {
    storeRoot,
    scanIntervalMs: 0,
  });
  await failing.init();
  failing.failPre = true;
  const guarded = new Recovery(dataRoot, workspaces, files, failing);
  try {
    await guarded.init();
    const intent: RecoveryIntent = { cause: "file:save", actor: "user" };
    await expect(
      guarded.mutate(WORKSPACE_ID, intent, () =>
        store.update("keep.md", "ignored", "after"),
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(await readFile(join(primary, "keep.md"), "utf8")).toBe("before");

    // The failed prerequisite never reaches the mutation; safe reads remain.
    expect((await files.read(WORKSPACE_ID, "keep.md")).bytes.toString()).toBe(
      "before",
    );
    failing.failPre = false;
    const current = await store.read("keep.md");
    const saved = await guarded.mutate(WORKSPACE_ID, intent, () =>
      store.update("keep.md", current.revision, "after"),
    );
    expect(saved.content).toBe("after");
  } finally {
    await failing.stop();
  }
});

test("recoversPostWriteCheckpointFailure", async () => {
  await writeFile(join(primary, "post.md"), "before");
  await history.stop();
  await rm(storeRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
  const failing = new FailingHistory(dataRoot, workspaces, {
    storeRoot,
    scanIntervalMs: 0,
  });
  await failing.init();
  failing.failPost = true;
  const guarded = new Recovery(dataRoot, workspaces, files, failing);
  try {
    await guarded.init();
    const intent: RecoveryIntent = { cause: "file:save", actor: "user" };
    const current = await store.read("post.md");
    await expect(
      guarded.mutate(WORKSPACE_ID, intent, () =>
        store.update("post.md", current.revision, "after"),
      ),
    ).rejects.toMatchObject({ status: 503 });

    // The mutation did happen, but success was never claimed and the journal
    // keeps recovery required until a checkpoint succeeds.
    expect(await readFile(join(primary, "post.md"), "utf8")).toBe("after");
    const blocked: RecoveryHealth = await guarded.status(WORKSPACE_ID);
    expect(blocked.recoveryRequired).toBe(true);
    await expect(
      guarded.mutate(WORKSPACE_ID, { cause: "file:save", actor: "user" }, () =>
        store.update("post.md", "ignored", "later"),
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(await readFile(join(primary, "post.md"), "utf8")).toBe("after");

    // A fresh process resolves the pending journal without losing the file.
    failing.failPost = false;
    const resumed = new Recovery(dataRoot, workspaces, files, failing);
    await resumed.init();
    const state = await resumed.status(WORKSPACE_ID);
    expect(state.recoveryRequired).toBe(false);
    expect(state.pending).toBe(0);
    expect(await readFile(join(primary, "post.md"), "utf8")).toBe("after");
    const latest = await failing.list(WORKSPACE_ID);
    expect(latest[0].cause).toBe("file:save");
    expect(
      (
        await failing.readFile(WORKSPACE_ID, latest[0].id, "post.md")
      )?.toString(),
    ).toBe("after");
  } finally {
    await failing.stop();
  }
});

test("resumesInterruptedRestore", async () => {
  await writeFile(join(primary, "a.txt"), "a0");
  await writeFile(join(primary, "b.txt"), "b0");
  await writeFile(join(primary, "c.txt"), "c0");
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await writeFile(join(primary, "a.txt"), "a1");
  await writeFile(join(primary, "b.txt"), "b1");
  await writeFile(join(primary, "c.txt"), "c1");
  await history.checkpoint(WORKSPACE_ID, { cause: "later", actor: "tester" });

  let calls = 0;
  const interrupted = new Recovery(dataRoot, workspaces, files, history, {
    afterRestoreFile: async () => {
      calls += 1;
      if (calls === 1) throw new Error("simulated process interruption");
    },
  });
  await interrupted.init();
  const preview = await interrupted.previewRestore(WORKSPACE_ID, base.id);
  await expect(interrupted.applyRestore(preview.token, true)).rejects.toThrow(
    /simulated process interruption/,
  );
  expect((await interrupted.status(WORKSPACE_ID)).recoveryRequired).toBe(true);
  expect(await readFile(join(primary, "a.txt"), "utf8")).toBe("a0");
  expect(await readFile(join(primary, "b.txt"), "utf8")).toBe("b1");

  const resumed = new Recovery(dataRoot, workspaces, files, history);
  await resumed.init();
  expect((await resumed.status(WORKSPACE_ID)).recoveryRequired).toBe(false);
  for (const [path, content] of [
    ["a.txt", "a0"],
    ["b.txt", "b0"],
    ["c.txt", "c0"],
  ])
    expect(await readFile(join(primary, path), "utf8")).toBe(content);
  const latest = await history.list(WORKSPACE_ID);
  expect(latest[0].cause).toBe("restore");
  const restored = await history.readFile(WORKSPACE_ID, latest[0].id, "c.txt");
  expect(restored?.toString()).toBe("c0");
});

test("rejectsStalePreviewAndConcurrentAddition", async () => {
  await writeFile(join(primary, "one.txt"), "one");
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await writeFile(join(primary, "one.txt"), "changed");
  await history.checkpoint(WORKSPACE_ID, { cause: "later", actor: "tester" });

  const single = await recovery.previewRestore(
    WORKSPACE_ID,
    base.id,
    "one.txt",
  );
  await writeFile(join(primary, "one.txt"), "external race");
  await expect(
    recovery.applyRestore(single.token, false),
  ).rejects.toMatchObject({ status: 409 });
  expect(await readFile(join(primary, "one.txt"), "utf8")).toBe(
    "external race",
  );

  const whole = await recovery.previewRestore(WORKSPACE_ID, base.id);
  await writeFile(join(primary, "concurrent.txt"), "do not delete");
  await expect(recovery.applyRestore(whole.token, true)).rejects.toMatchObject({
    status: 409,
  });
  expect(await readFile(join(primary, "concurrent.txt"), "utf8")).toBe(
    "do not delete",
  );
  expect(await readFile(join(primary, "one.txt"), "utf8")).toBe(
    "external race",
  );
});

test("blocksWholeRepositoryRemoval", async () => {
  await writeFile(join(primary, "outside.md"), "outside");
  const empty = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await mkdir(join(primary, "repo"), { recursive: true });
  await mkdir(join(primary, "repo", ".git"), { recursive: true });
  await writeFile(
    join(primary, "repo", ".git", "config"),
    "[core]\n\trepositoryformatversion = 0\n",
  );
  await writeFile(join(primary, "repo", "keep.txt"), "working tree");
  await mkdir(join(primary, "pointer"), { recursive: true });
  await writeFile(
    join(primary, "pointer", ".git"),
    "gitdir: ../elsewhere.git\n",
  );
  await writeFile(join(primary, "pointer", "also.txt"), "pointer working tree");
  await history.checkpoint(WORKSPACE_ID, { cause: "later", actor: "tester" });

  await expect(
    recovery.previewRestore(WORKSPACE_ID, empty.id),
  ).rejects.toMatchObject({ status: 409 });
  expect(await readFile(join(primary, "repo", "keep.txt"), "utf8")).toBe(
    "working tree",
  );
  expect(await readFile(join(primary, "pointer", "also.txt"), "utf8")).toBe(
    "pointer working tree",
  );

  // A single working-file removal is still allowed with an explicit preview.
  const single = await recovery.previewRestore(
    WORKSPACE_ID,
    empty.id,
    "repo/keep.txt",
  );
  expect(single.changes).toEqual([
    expect.objectContaining({ path: "repo/keep.txt", action: "remove" }),
  ]);
  await recovery.applyRestore(single.token, false);
  await expect(
    readFile(join(primary, "repo", "keep.txt"), "utf8"),
  ).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(join(primary, "repo", ".git", "config"), "utf8")).toBe(
    "[core]\n\trepositoryformatversion = 0\n",
  );
});

test("doesNotRestoreApplicationState", async () => {
  await writeFile(join(primary, "note.md"), "old");
  await mkdir(join(primary, "repo", ".git"), { recursive: true });
  await writeFile(
    join(primary, "repo", ".git", "HEAD"),
    "ref: refs/heads/main\n",
  );
  await writeFile(join(primary, "repo", ".git", "index"), "native-index");
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await writeFile(join(primary, "note.md"), "new");
  await store.putJson("tasks", [{ id: "task-1", title: "Keep me" }]);
  await store.putJson("grants", [{ id: "grant-1", principal: "user" }]);
  const headBefore = await readFile(join(primary, "repo", ".git", "HEAD"));
  const indexBefore = await readFile(join(primary, "repo", ".git", "index"));

  const preview = await recovery.previewRestore(WORKSPACE_ID, base.id);
  await recovery.applyRestore(preview.token, true);
  expect(await readFile(join(primary, "note.md"), "utf8")).toBe("old");
  expect(await store.json("tasks", [])).toEqual([
    { id: "task-1", title: "Keep me" },
  ]);
  expect(await store.json("grants", [])).toEqual([
    { id: "grant-1", principal: "user" },
  ]);
  expect(
    (await readFile(join(primary, "repo", ".git", "HEAD"))).equals(headBefore),
  ).toBe(true);
  expect(
    (await readFile(join(primary, "repo", ".git", "index"))).equals(
      indexBefore,
    ),
  ).toBe(true);
  const latest = await history.list(WORKSPACE_ID);
  expect(latest[0].cause).toBe("restore");
});

test("purgeNeverClaimsSecureErase", async () => {
  await writeFile(join(primary, "purge.md"), "bytes to forget");
  await history.checkpoint(WORKSPACE_ID, { cause: "save", actor: "tester" });
  await writeFile(join(primary, "purge.md"), "newer bytes");
  await history.checkpoint(WORKSPACE_ID, { cause: "save", actor: "tester" });

  const preview = await recovery.purgePreview(WORKSPACE_ID);
  expect(preview.snapshots.length).toBe(2);
  expect(preview.bytes).toBeGreaterThan(0);
  expect(preview.warnings.join(" ")).toMatch(
    /exclusions affect future capture|historical bytes/i,
  );
  expect(preview.warnings.join(" ")).not.toMatch(
    /secure(ly)? erase(s|d)? (all|the) bytes/i,
  );

  await expect(recovery.purge(preview.token, false)).rejects.toMatchObject({
    status: 400,
  });
  const result = await recovery.purge(preview.token, true);
  expect(result.secureErase).toBe(false);
  expect(result.removedSnapshots).toBe(2);
  expect(result.detail).toMatch(/no secure-erasure guarantee/i);
  expect(await history.list(WORKSPACE_ID)).toEqual([]);
  expect(await readFile(join(primary, "purge.md"), "utf8")).toBe("newer bytes");
});

test("refusesRestoreWhenManifestDisagreesWithCommit", async () => {
  await writeFile(join(primary, "trust.md"), "trusted");
  const snapshot = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  const manifestFile = join(
    storeRoot,
    "manifests",
    WORKSPACE_ID,
    `${snapshot.id}.json`,
  );
  const manifest = JSON.parse(await readFile(manifestFile, "utf8")) as {
    tree: string;
  };
  manifest.tree = "0".repeat(40);
  await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
  await expect(
    recovery.previewRestore(WORKSPACE_ID, snapshot.id),
  ).rejects.toMatchObject({ code: "STORE_INCONSISTENT" });
  expect(await readFile(join(primary, "trust.md"), "utf8")).toBe("trusted");
});

test("restoresEmptyDirectoriesAndDirectoryOnlyDifferences", async () => {
  await mkdir(join(primary, "empty"), { recursive: true });
  await mkdir(join(primary, "nested", "deep"), { recursive: true });
  await writeFile(join(primary, "note.md"), "before");
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await rm(join(primary, "empty"), { recursive: true });
  await rm(join(primary, "nested"), { recursive: true });
  await writeFile(join(primary, "note.md"), "after");

  const preview = await recovery.previewRestore(WORKSPACE_ID, base.id);
  expect(preview.changes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: "empty",
        action: "add",
        kind: "directory",
        entryKind: "folder",
        beforeMode: null,
        afterMode: null,
      }),
      expect.objectContaining({
        path: "nested/deep",
        action: "add",
        kind: "directory",
      }),
    ]),
  );
  await recovery.applyRestore(preview.token, true);
  expect((await stat(join(primary, "empty"))).isDirectory()).toBe(true);
  expect((await stat(join(primary, "nested", "deep"))).isDirectory()).toBe(
    true,
  );
  expect(await readFile(join(primary, "note.md"), "utf8")).toBe("before");

  // Directory-only difference: no file change, only a missing empty dir.
  await rm(join(primary, "empty"), { recursive: true });
  const directoryOnly = await recovery.previewRestore(
    WORKSPACE_ID,
    (await history.list(WORKSPACE_ID))[0].id,
  );
  expect(directoryOnly.changes).toEqual([
    expect.objectContaining({
      path: "empty",
      action: "add",
      kind: "directory",
    }),
  ]);
  await recovery.applyRestore(directoryOnly.token, true);
  expect((await stat(join(primary, "empty"))).isDirectory()).toBe(true);

  // An extra empty directory in the workspace is a reviewed removal.
  const withEmpty = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await mkdir(join(primary, "stray"));
  const removal = await recovery.previewRestore(WORKSPACE_ID, withEmpty.id);
  expect(removal.changes).toEqual([
    expect.objectContaining({
      path: "stray",
      action: "remove",
      kind: "directory",
    }),
  ]);
  await recovery.applyRestore(removal.token, true);
  await expect(stat(join(primary, "stray"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

test("preservesUnsafeDirectoryChildrenDuringWholeRestoreAndRestart", async () => {
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await mkdir(join(primary, "pkg", "node_modules", "dep"), { recursive: true });
  await writeFile(join(primary, "pkg", "node_modules", "dep", "index.js"), "x");
  await writeFile(join(primary, "pkg", ".env"), "SECRET=1");
  await writeFile(join(primary, "pkg", "visible.txt"), "remove me");
  await mkdir(join(primary, "pkg", "repo", ".git"), { recursive: true });
  await writeFile(join(primary, "pkg", "repo", ".git", "config"), "[core]\n");
  await writeFile(join(dataRoot, "outside.txt"), "outside");
  await symlink(
    join(dataRoot, "outside.txt"),
    join(primary, "pkg", "link.txt"),
  );

  const preview = await recovery.previewRestore(WORKSPACE_ID, base.id);
  expect(preview.changes).toEqual([
    expect.objectContaining({
      path: "pkg/visible.txt",
      action: "remove",
    }),
  ]);
  expect(preview.warnings.join(" ")).toMatch(/left in place/i);
  await recovery.applyRestore(preview.token, true);

  await expect(stat(join(primary, "pkg", "visible.txt"))).rejects.toMatchObject(
    {
      code: "ENOENT",
    },
  );
  expect(await readFile(join(primary, "pkg", ".env"), "utf8")).toBe("SECRET=1");
  expect(
    await readFile(
      join(primary, "pkg", "node_modules", "dep", "index.js"),
      "utf8",
    ),
  ).toBe("x");
  expect(
    await readFile(join(primary, "pkg", "repo", ".git", "config"), "utf8"),
  ).toBe("[core]\n");
  expect(
    (await fsPromises.lstat(join(primary, "pkg", "link.txt"))).isSymbolicLink(),
  ).toBe(true);

  const resumed = new Recovery(dataRoot, workspaces, files, history);
  await resumed.init();
  expect((await resumed.status(WORKSPACE_ID)).recoveryRequired).toBe(false);
  expect((await history.list(WORKSPACE_ID))[0].cause).toBe("restore");
  const written = await resumed.mutate(
    WORKSPACE_ID,
    { cause: "file:save", actor: "user" },
    () => store.create("after-restart.md", "still writable"),
  );
  expect(written.content).toBe("still writable");
});

test("resumesRestoreInterruptedBetweenUnlinkAndJournalProgress", async () => {
  const empty = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await writeFile(join(primary, "gone.md"), "delete me");
  const preview = await recovery.previewRestore(WORKSPACE_ID, empty.id);
  expect(preview.changes).toEqual([
    expect.objectContaining({
      path: "gone.md",
      action: "remove",
      kind: "text",
    }),
  ]);

  const interrupted = new Recovery(dataRoot, workspaces, files, history, {
    afterRestoreEffect: async (path, action) => {
      if (path === "gone.md" && action === "remove")
        throw new Error("simulated crash after unlink");
    },
  });
  await interrupted.init();
  const interruptedPreview = await interrupted.previewRestore(
    WORKSPACE_ID,
    empty.id,
  );
  await expect(
    interrupted.applyRestore(interruptedPreview.token, true),
  ).rejects.toThrow(/simulated crash after unlink/);
  await expect(stat(join(primary, "gone.md"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect((await interrupted.status(WORKSPACE_ID)).recoveryRequired).toBe(true);

  // The deletion succeeded even though its journal acknowledgement did not.
  // Resume must treat an absent removal target as complete, not a conflict.
  const resumed = new Recovery(dataRoot, workspaces, files, history);
  await resumed.init();
  expect((await resumed.status(WORKSPACE_ID)).recoveryRequired).toBe(false);
  await expect(stat(join(primary, "gone.md"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect((await history.list(WORKSPACE_ID))[0].cause).toBe("restore");
});

test("applyRevalidatesNewUnsafeChildBeforeDirectoryRemoval", async () => {
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await mkdir(join(primary, "pkg"));
  await writeFile(join(primary, "pkg", "visible.txt"), "remove me");
  const preview = await recovery.previewRestore(WORKSPACE_ID, base.id);
  expect(preview.changes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: "pkg",
        action: "remove",
        kind: "directory",
      }),
      expect.objectContaining({
        path: "pkg/visible.txt",
        action: "remove",
      }),
    ]),
  );

  // Ordinary preview-to-confirm window: an excluded child appears after the
  // preview. Apply must preserve it and the parent rather than partially
  // removing files and blocking every future restart.
  await writeFile(join(primary, "pkg", ".env"), "SECRET=1");
  await recovery.applyRestore(preview.token, true);
  await expect(stat(join(primary, "pkg", "visible.txt"))).rejects.toMatchObject(
    {
      code: "ENOENT",
    },
  );
  expect(await readFile(join(primary, "pkg", ".env"), "utf8")).toBe("SECRET=1");
  expect((await stat(join(primary, "pkg"))).isDirectory()).toBe(true);
  expect((await recovery.status(WORKSPACE_ID)).recoveryRequired).toBe(false);

  const resumed = new Recovery(dataRoot, workspaces, files, history);
  await resumed.init();
  expect((await resumed.status(WORKSPACE_ID)).recoveryRequired).toBe(false);
  expect(await readFile(join(primary, "pkg", ".env"), "utf8")).toBe("SECRET=1");
  const current = await resumed.mutate(
    WORKSPACE_ID,
    { cause: "file:create", actor: "user" },
    () => store.create("post-env.md", "writable"),
  );
  expect(current.content).toBe("writable");
});

test("resumesPendingRestoreWithoutDeletingPreservedDirectoryWhenExcludedChildDisappears", async () => {
  // Snapshot has no pkg; workspace has only a reviewed child to remove.
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await mkdir(join(primary, "pkg"));
  await writeFile(join(primary, "pkg", "visible.txt"), "remove me");
  await history.stop();

  const failing = new FailingHistory(dataRoot, workspaces, {
    storeRoot,
    scanIntervalMs: 0,
  });
  await failing.init();
  failing.failPost = true;

  let injected = false;
  const guarded = new Recovery(dataRoot, workspaces, files, failing, {
    afterRestoreFile: async (path) => {
      if (path === "pkg/visible.txt" && !injected) {
        injected = true;
        // Excluded child appears after review; the parent must be preserved.
        await writeFile(join(primary, "pkg", ".env"), "SECRET=1");
      }
    },
  });
  await guarded.init();
  const preview = await guarded.previewRestore(WORKSPACE_ID, base.id);
  expect(preview.changes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ path: "pkg/visible.txt", action: "remove" }),
      expect.objectContaining({
        path: "pkg",
        action: "remove",
        kind: "directory",
      }),
    ]),
  );

  // Only the final restore checkpoint fails; all file effects committed.
  await expect(guarded.applyRestore(preview.token, true)).rejects.toMatchObject(
    { status: 503 },
  );
  expect(await readFile(join(primary, "pkg", ".env"), "utf8")).toBe("SECRET=1");

  const journalDir = join(dataRoot, "state", "recovery");
  const journalFiles = (await fsPromises.readdir(journalDir)).filter((name) =>
    name.startsWith("journal-"),
  );
  expect(journalFiles).toHaveLength(1);
  const pending = JSON.parse(
    await fsPromises.readFile(join(journalDir, journalFiles[0]), "utf8"),
  ) as {
    phase: string;
    restore: { preservedDirectories?: string[]; applied: string[] };
  };
  expect(pending.phase).toBe("recovery-required");
  expect(pending.restore.preservedDirectories).toContain("pkg");
  expect(pending.restore.applied).toEqual(
    expect.arrayContaining(["pkg/visible.txt", "pkg"]),
  );
  await failing.stop();

  // The excluded child disappears before restart. The persisted preservation
  // decision must still win over the now-empty directory removal replay.
  await rm(join(primary, "pkg", ".env"));

  const restartedWorkspaces = new WorkspaceRegistry(dataRoot, {
    protectedPaths: [storeRoot],
  });
  await restartedWorkspaces.init(workspace);
  const restartedFiles = new WorkspaceFiles(restartedWorkspaces);
  const restartedHistory = new History(dataRoot, restartedWorkspaces, {
    storeRoot,
    readAttempts: 3,
    retryDelayMs: 5,
    debounceMs: 5,
    scanIntervalMs: 0,
  });
  await restartedHistory.init();
  const resumed = new Recovery(
    dataRoot,
    restartedWorkspaces,
    restartedFiles,
    restartedHistory,
  );
  try {
    await resumed.init();
    expect((await resumed.status(WORKSPACE_ID)).recoveryRequired).toBe(false);
    expect((await stat(join(primary, "pkg"))).isDirectory()).toBe(true);
    expect(
      (await fsPromises.readdir(journalDir)).filter((name) =>
        name.startsWith("journal-"),
      ),
    ).toHaveLength(0);
    const written = await resumed.mutate(
      WORKSPACE_ID,
      { cause: "file:create", actor: "user" },
      () => store.create("post-restart.md", "writable"),
    );
    expect(written.content).toBe("writable");
  } finally {
    await restartedHistory.stop();
  }
});

test("abortedJournalCleanupFailureNeverReplaysRefusedRestore", async () => {
  await writeFile(join(primary, "keep.md"), "snapshot");
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await writeFile(join(primary, "keep.md"), "current");
  await history.stop();
  const failing = new FailingHistory(dataRoot, workspaces, {
    storeRoot,
    scanIntervalMs: 0,
  });
  await failing.init();
  failing.failPre = true;
  const journalDir = join(dataRoot, "state", "recovery");
  const originalRm = fsPromises.rm.bind(fsPromises);
  const removeFailure = vi
    .spyOn(fsPromises, "rm")
    .mockImplementation(async (target, options) => {
      if (
        typeof target === "string" &&
        target.startsWith(journalDir) &&
        target.endsWith(".json")
      )
        throw Object.assign(new Error("EACCES: journal removal blocked"), {
          code: "EACCES",
        });
      return originalRm(target as never, options as never);
    });
  try {
    const guarded = new Recovery(dataRoot, workspaces, files, failing);
    await guarded.init();
    const preview = await guarded.previewRestore(
      WORKSPACE_ID,
      base.id,
      "keep.md",
    );
    await expect(
      guarded.applyRestore(preview.token, false),
    ).rejects.toMatchObject({ status: 503 });
    expect(await readFile(join(primary, "keep.md"), "utf8")).toBe("current");
    let journals = (await fsPromises.readdir(journalDir)).filter((name) =>
      name.endsWith(".json"),
    );
    expect(journals.length).toBe(1);
    expect(
      JSON.parse(
        await fsPromises.readFile(join(journalDir, journals[0]), "utf8"),
      ).phase,
    ).toBe("aborted");
    expect((await guarded.status(WORKSPACE_ID)).recoveryRequired).toBe(true);

    // Restart while cleanup is still failing: terminal aborted state must stay
    // monotonic and must never become replayable recovery-required.
    const blockedRestart = new Recovery(dataRoot, workspaces, files, failing);
    await blockedRestart.init();
    journals = (await fsPromises.readdir(journalDir)).filter((name) =>
      name.endsWith(".json"),
    );
    expect(journals.length).toBe(1);
    expect(
      JSON.parse(
        await fsPromises.readFile(join(journalDir, journals[0]), "utf8"),
      ).phase,
    ).toBe("aborted");
    expect((await blockedRestart.status(WORKSPACE_ID)).recoveryRequired).toBe(
      true,
    );
    expect(await readFile(join(primary, "keep.md"), "utf8")).toBe("current");

    // Healthy cleanup removes the aborted journal without applying anything.
    removeFailure.mockRestore();
    failing.failPre = false;
    const healthy = new Recovery(dataRoot, workspaces, files, failing);
    await healthy.init();
    expect((await healthy.status(WORKSPACE_ID)).recoveryRequired).toBe(false);
    expect(await readFile(join(primary, "keep.md"), "utf8")).toBe("current");
    const current = await store.read("keep.md");
    const saved = await healthy.mutate(
      WORKSPACE_ID,
      { cause: "file:save", actor: "user" },
      () => store.update("keep.md", current.revision, "after cleanup"),
    );
    expect(saved.content).toBe("after cleanup");
  } finally {
    removeFailure.mockRestore();
    await failing.stop();
  }
});

test("rejectsFileOverDirectoryTypeConflictBeforeSideEffects", async () => {
  await writeFile(join(primary, "clash"), "snapshot file");
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await rm(join(primary, "clash"));
  await mkdir(join(primary, "clash"));
  await writeFile(join(primary, "clash", "child.txt"), "do not delete");
  await expect(
    recovery.previewRestore(WORKSPACE_ID, base.id),
  ).rejects.toMatchObject({ status: 409 });
  expect(await readFile(join(primary, "clash", "child.txt"), "utf8")).toBe(
    "do not delete",
  );
});

test("refusesRestorePreCheckpointFailureWithoutDeferredAutoApply", async () => {
  await writeFile(join(primary, "keep.md"), "snapshot");
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await writeFile(join(primary, "keep.md"), "current");
  await history.stop();
  const failing = new FailingHistory(dataRoot, workspaces, {
    storeRoot,
    scanIntervalMs: 0,
  });
  await failing.init();
  failing.failPre = true;
  try {
    const guarded = new Recovery(dataRoot, workspaces, files, failing);
    await guarded.init();
    const preview = await guarded.previewRestore(
      WORKSPACE_ID,
      base.id,
      "keep.md",
    );
    await expect(
      guarded.applyRestore(preview.token, false),
    ).rejects.toMatchObject({ status: 503 });
    expect(await readFile(join(primary, "keep.md"), "utf8")).toBe("current");
    expect((await guarded.status(WORKSPACE_ID)).recoveryRequired).toBe(false);
    expect(
      await fsPromises.readdir(join(dataRoot, "state", "recovery")),
    ).toEqual([]);

    failing.failPre = false;
    const resumed = new Recovery(dataRoot, workspaces, files, failing);
    await resumed.init();
    expect((await resumed.status(WORKSPACE_ID)).recoveryRequired).toBe(false);
    expect(await readFile(join(primary, "keep.md"), "utf8")).toBe("current");
    const current = await store.read("keep.md");
    const saved = await resumed.mutate(
      WORKSPACE_ID,
      { cause: "file:save", actor: "user" },
      () => store.update("keep.md", current.revision, "after"),
    );
    expect(saved.content).toBe("after");
  } finally {
    await failing.stop();
  }
});

test("refusesRemovalResumeWhenAbsentTargetBecameDirectoryOrSymlink", async () => {
  const empty = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await writeFile(join(primary, "gone.md"), "delete me");
  const interrupted = new Recovery(dataRoot, workspaces, files, history, {
    afterRestoreEffect: async (path, action) => {
      if (path === "gone.md" && action === "remove")
        throw new Error("simulated crash after unlink");
    },
  });
  await interrupted.init();
  const preview = await interrupted.previewRestore(WORKSPACE_ID, empty.id);
  await expect(interrupted.applyRestore(preview.token, true)).rejects.toThrow(
    /simulated crash after unlink/,
  );
  await mkdir(join(primary, "gone.md"));

  const resumed = new Recovery(dataRoot, workspaces, files, history);
  await resumed.init();
  expect((await resumed.status(WORKSPACE_ID)).recoveryRequired).toBe(true);
  expect((await stat(join(primary, "gone.md"))).isDirectory()).toBe(true);
});

test("rejectsExternalEditorRaceDuringRestorePublish", async () => {
  await writeFile(join(primary, "a.txt"), "snapshot");
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await writeFile(join(primary, "a.txt"), "current");
  const preview = await recovery.previewRestore(WORKSPACE_ID, base.id, "a.txt");
  const racing = new Recovery(dataRoot, workspaces, files, history, {
    beforeRestorePublish: async (path) => {
      if (path === "a.txt")
        await writeFile(join(primary, "a.txt"), "external during temp IO");
    },
  });
  await racing.init();
  const racePreview = await racing.previewRestore(
    WORKSPACE_ID,
    base.id,
    "a.txt",
  );
  await expect(
    racing.applyRestore(racePreview.token, false),
  ).rejects.toMatchObject({ status: 409 });
  expect(await readFile(join(primary, "a.txt"), "utf8")).toBe(
    "external during temp IO",
  );
});

test("rejectsExternalCreateDuringRestorePublish", async () => {
  await writeFile(join(primary, "new.txt"), "snapshot-add");
  const withNew = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await rm(join(primary, "new.txt"));
  const createRace = new Recovery(dataRoot, workspaces, files, history, {
    beforeRestorePublish: async (path) => {
      if (path === "new.txt")
        await writeFile(join(primary, "new.txt"), "external create");
    },
  });
  await createRace.init();
  const addPreview = await createRace.previewRestore(
    WORKSPACE_ID,
    withNew.id,
    "new.txt",
  );
  await expect(
    createRace.applyRestore(addPreview.token, false),
  ).rejects.toMatchObject({ status: 409 });
  expect(await readFile(join(primary, "new.txt"), "utf8")).toBe(
    "external create",
  );
});

test("rejectsConcurrentAdditionAfterEarlierRestoreFile", async () => {
  await writeFile(join(primary, "a.txt"), "a0");
  await writeFile(join(primary, "b.txt"), "b0");
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await writeFile(join(primary, "a.txt"), "a1");
  await writeFile(join(primary, "b.txt"), "b1");
  const racing = new Recovery(dataRoot, workspaces, files, history, {
    afterRestoreFile: async (path) => {
      if (path === "a.txt")
        await writeFile(join(primary, "concurrent.md"), "external addition");
    },
  });
  await racing.init();
  const preview = await racing.previewRestore(WORKSPACE_ID, base.id);
  await expect(racing.applyRestore(preview.token, true)).rejects.toMatchObject({
    status: 409,
  });
  expect(await readFile(join(primary, "concurrent.md"), "utf8")).toBe(
    "external addition",
  );
  expect((await racing.status(WORKSPACE_ID)).recoveryRequired).toBe(true);
});

test("rejectsModeRaceAfterPreviewAndRestoresModeOnlyChanges", async () => {
  await writeFile(join(primary, "mode.md"), "same bytes");
  await chmod(join(primary, "mode.md"), 0o644);
  const base = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  await chmod(join(primary, "mode.md"), 0o755);

  const preview = await recovery.previewRestore(
    WORKSPACE_ID,
    base.id,
    "mode.md",
  );
  expect(preview.changes).toEqual([
    expect.objectContaining({
      path: "mode.md",
      action: "change",
      kind: "text",
      expectedRevision: preview.changes[0].targetRevision,
      beforeMode: "100755",
      afterMode: "100644",
    }),
  ]);
  await chmod(join(primary, "mode.md"), 0o644);
  await expect(
    recovery.applyRestore(preview.token, false),
  ).rejects.toMatchObject({ status: 409 });
  expect((await stat(join(primary, "mode.md"))).mode & 0o111).toBe(0);

  await chmod(join(primary, "mode.md"), 0o755);
  const fresh = await recovery.previewRestore(WORKSPACE_ID, base.id, "mode.md");
  await recovery.applyRestore(fresh.token, false);
  expect((await stat(join(primary, "mode.md"))).mode & 0o111).toBe(0);
});

test("preservesExecutableModeThroughProtectedNoteAndGatePaths", async () => {
  const { app, call } = await startApp();
  const appRecovery = app.locals.recovery as Recovery;
  const created = await call("/files", "POST", {
    path: "Notes/exec.md",
    content: "#!/usr/bin/env markdown\n",
  });
  expect(created.status).toBe(201);
  await chmod(join(primary, "Notes", "exec.md"), 0o755);
  const read = await call("/file?path=Notes%2Fexec.md");
  const saved = await call("/file", "PUT", {
    path: "Notes/exec.md",
    revision: (read.data as { revision: string }).revision,
    content: "#!/usr/bin/env markdown\nsaved\n",
  });
  expect(saved.status).toBe(200);
  expect((await stat(join(primary, "Notes", "exec.md"))).mode & 0o111).not.toBe(
    0,
  );

  const renamed = await call("/rename", "POST", {
    path: "Notes/exec.md",
    revision: (saved.data as { revision: string }).revision,
    to: "Notes/moved.md",
  });
  expect(renamed.status).toBe(200);
  expect(
    (await stat(join(primary, "Notes", "moved.md"))).mode & 0o111,
  ).not.toBe(0);

  const policy = new Policy(store, WORKSPACE_ID);
  await policy.create({
    principal: "agent:test:default",
    scope: { workspaceId: WORKSPACE_ID, notePaths: ["Notes/moved.md"] },
    verbs: ["append"],
  });
  const gate = new WriteGate(store, policy, appRecovery, WORKSPACE_ID);
  const current = await store.read("Notes/moved.md");
  const appended = await gate.write({
    principal: "agent:test:default",
    verb: "append",
    path: "Notes/moved.md",
    baseRevision: current.revision,
    content: "\nagent append\n",
  });
  expect(appended.ok).toBe(true);
  expect(
    (await stat(join(primary, "Notes", "moved.md"))).mode & 0o111,
  ).not.toBe(0);
});

test("rejectsGeneralFileCreateAndUpdateRacesAtPublication", async () => {
  const createRace = {
    beforePublish: async () =>
      writeFile(join(primary, "race.txt"), "external create"),
  };
  await expect(
    files.write(
      WORKSPACE_ID,
      "race.txt",
      Buffer.from("api bytes"),
      null,
      createRace,
    ),
  ).rejects.toMatchObject({ status: 409 });
  expect(await readFile(join(primary, "race.txt"), "utf8")).toBe(
    "external create",
  );

  await writeFile(join(primary, "update.txt"), "before");
  const current = (await files.read(WORKSPACE_ID, "update.txt")).file;
  const updateRace = {
    beforePublish: async () =>
      writeFile(join(primary, "update.txt"), "external edit"),
  };
  await expect(
    files.write(
      WORKSPACE_ID,
      "update.txt",
      Buffer.from("api update"),
      current.revision,
      updateRace,
    ),
  ).rejects.toMatchObject({ status: 409 });
  expect(await readFile(join(primary, "update.txt"), "utf8")).toBe(
    "external edit",
  );
});

test("purgePreviewRejectsNewHeadAndPreservesNewerHistory", async () => {
  await writeFile(join(primary, "purge-bound.md"), "one");
  const first = await history.checkpoint(WORKSPACE_ID, {
    cause: "fixture",
    actor: "tester",
  });
  const preview = await recovery.purgePreview(WORKSPACE_ID);
  expect(preview.headId).toBe(first.id);
  await writeFile(join(primary, "purge-bound.md"), "two");
  const newer = await history.checkpoint(WORKSPACE_ID, {
    cause: "later",
    actor: "tester",
  });
  await expect(recovery.purge(preview.token, true)).rejects.toMatchObject({
    status: 409,
  });
  const kept = await history.list(WORKSPACE_ID);
  expect(kept.map((snapshot) => snapshot.id)).toEqual([newer.id, first.id]);
});

test("refusesProtectedWriteWhenDirectoryFsyncFails", async () => {
  await writeFile(join(primary, "durable.md"), "before");
  const current = await store.read("durable.md");
  const manifestDir = join(storeRoot, "manifests", WORKSPACE_ID);
  const originalOpen = fsPromises.open.bind(fsPromises);
  const spy = vi
    .spyOn(fsPromises, "open")
    .mockImplementation(async (target, flags, mode) => {
      if (target === manifestDir && flags === "r")
        return {
          sync: async () => {
            throw Object.assign(new Error("EIO: directory fsync failed"), {
              code: "EIO",
            });
          },
          close: async () => {},
        } as unknown as FileHandle;
      return originalOpen(target as never, flags as never, mode as never);
    });
  try {
    await expect(
      recovery.mutate(WORKSPACE_ID, { cause: "file:save", actor: "user" }, () =>
        store.update("durable.md", current.revision, "after"),
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(await readFile(join(primary, "durable.md"), "utf8")).toBe("before");
    expect(await history.list(WORKSPACE_ID)).toEqual([]);
  } finally {
    spy.mockRestore();
  }
});

test("rejectsMutationWhenJournalIsUnsafeButKeepsSafeReads", async () => {
  await writeFile(join(primary, "safe.md"), "safe");
  const journalDir = join(dataRoot, "state", "recovery");
  await mkdir(journalDir, { recursive: true });
  await writeFile(join(journalDir, "journal-corrupt.json"), "{not json");

  const guarded = new Recovery(dataRoot, workspaces, files, history);
  await guarded.init();
  const state = await guarded.status(WORKSPACE_ID);
  expect(state.ok).toBe(false);
  expect(state.recoveryRequired).toBe(true);
  expect((await files.read(WORKSPACE_ID, "safe.md")).bytes.toString()).toBe(
    "safe",
  );
  await expect(
    guarded.mutate(WORKSPACE_ID, { cause: "file:save", actor: "user" }, () =>
      store.update("safe.md", "ignored", "unsafe"),
    ),
  ).rejects.toMatchObject({ status: 503 });
  expect(await readFile(join(primary, "safe.md"), "utf8")).toBe("safe");
});

test("C1 restart: an existing preSnapshotId cannot resume a restore after review is revoked", async () => {
  await history.stop();
  seedReviewedPolicySync(dataRoot);
  const policyA = new RecoveryPolicyStore(dataRoot);
  const h1 = new History(dataRoot, workspaces, {
    storeRoot,
    readAttempts: 3,
    retryDelayMs: 5,
    debounceMs: 5,
    scanIntervalMs: 0,
    policy: policyA,
  });
  await h1.init();
  const journalDir = join(dataRoot, "state", "recovery");
  let before: Record<string, string>;
  try {
    await writeFile(join(primary, "a.txt"), "a0");
    await writeFile(join(primary, "b.txt"), "b0");
    await writeFile(join(primary, "c.txt"), "c0");
    const base = await h1.checkpoint(WORKSPACE_ID, {
      cause: "fixture",
      actor: "tester",
    });
    await writeFile(join(primary, "a.txt"), "a1");
    await writeFile(join(primary, "b.txt"), "b1");
    await writeFile(join(primary, "c.txt"), "c1");
    await h1.checkpoint(WORKSPACE_ID, { cause: "later", actor: "tester" });

    // Real interruption: the first applied file is followed by a process loss,
    // so the journal on disk keeps its preSnapshotId and partial progress.
    let calls = 0;
    const interrupted = new Recovery(dataRoot, workspaces, files, h1, {
      policy: policyA,
      afterRestoreFile: async () => {
        calls += 1;
        if (calls === 1) throw new Error("simulated process interruption");
      },
    });
    await interrupted.init();
    const preview = await interrupted.previewRestore(WORKSPACE_ID, base.id);
    await expect(interrupted.applyRestore(preview.token, true)).rejects.toThrow(
      /simulated process interruption/,
    );

    const journals = (await fsPromises.readdir(journalDir)).filter((name) =>
      name.startsWith("journal-"),
    );
    expect(journals).toHaveLength(1);
    const journal = JSON.parse(
      await fsPromises.readFile(join(journalDir, journals[0]), "utf8"),
    ) as { preSnapshotId: string | null; phase: string };
    expect(journal.preSnapshotId).toBeTruthy();
    expect(journal.phase).toBe("recovery-required");

    before = {
      a: await readFile(join(primary, "a.txt"), "utf8"),
      b: await readFile(join(primary, "b.txt"), "utf8"),
      c: await readFile(join(primary, "c.txt"), "utf8"),
    };
    // The interruption point is real: at least one file is not yet restored.
    expect([before.b, before.c]).toContain("b1");
  } finally {
    await h1.stop();
  }

  // Restart with a fresh policy store. Review is revoked before startup replay:
  // an existing preSnapshotId must not skip review admission.
  const policyB = new RecoveryPolicyStore(dataRoot);
  await policyB.update(WORKSPACE_ID, [".env"], false);
  const h2 = new History(dataRoot, workspaces, {
    storeRoot,
    readAttempts: 3,
    retryDelayMs: 5,
    debounceMs: 5,
    scanIntervalMs: 0,
    policy: policyB,
  });
  await h2.init();
  const resumed = new Recovery(dataRoot, workspaces, files, h2, {
    policy: policyB,
  });
  await resumed.init();
  try {
    const after = {
      a: await readFile(join(primary, "a.txt"), "utf8"),
      b: await readFile(join(primary, "b.txt"), "utf8"),
      c: await readFile(join(primary, "c.txt"), "utf8"),
    };
    expect(after).toEqual(before);
    const status = await resumed.status(WORKSPACE_ID);
    expect(status.recoveryRequired).toBe(true);
    expect(status.policy.reviewRequired).toBe(true);
    const journals = (await fsPromises.readdir(journalDir)).filter((name) =>
      name.startsWith("journal-"),
    );
    expect(journals).toHaveLength(1);
    const journal = JSON.parse(
      await fsPromises.readFile(join(journalDir, journals[0]), "utf8"),
    ) as { phase: string; restore: { applied: string[] } };
    expect(journal.phase).toBe("recovery-required");
    expect(journal.restore.applied.length).toBeLessThan(3);
  } finally {
    await h2.stop();
  }
});
