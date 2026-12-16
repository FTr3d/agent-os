import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promises as fsp } from "node:fs";
import { promisify } from "node:util";
import type { Server } from "node:http";
import {
  appendFile,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  History,
  type HistoryManifest,
} from "../../domain/workspace/history.js";
import {
  GitCommandError,
  HistoryGit,
} from "../../domain/workspace/history-git.js";
import { createApp } from "../../domain/app.js";
import { WorkspaceRegistry } from "../../domain/workspace/files.js";
import { loadWorkspace } from "../../domain/workspace/workspace.js";

const exec = promisify(execFile);

// Debounced observe + git timing can exceed any fixed sleep on loaded CI runners.
async function pollUntil<T>(
  probe: () => Promise<T>,
  want: (v: T) => boolean,
): Promise<T> {
  const deadline = Date.now() + 5000;
  let value = await probe();
  while (!want(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    value = await probe();
  }
  return value;
}

// Portable by default; this runtime sets TMPDIR to the agent scratch area.
const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-canonical";

let dataRoot: string;
let primary: string;
let storeRoot: string;
let workspaces: WorkspaceRegistry;
let history: History;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  dataRoot = await mkdtemp(join(SCRATCH, "agent-os-history-"));
  primary = join(dataRoot, "workspace");
  storeRoot = join(dataRoot, "history");
  await mkdir(primary, { recursive: true });
  const workspace = await loadWorkspace(dataRoot, { root: primary });
  workspaces = new WorkspaceRegistry(dataRoot, {
    protectedPaths: [storeRoot],
  });
  await workspaces.init(workspace);
  history = new History(dataRoot, workspaces, {
    storeRoot,
    readAttempts: 4,
    retryDelayMs: 5,
    debounceMs: 10,
    scanIntervalMs: 0,
  });
  await history.init();
});

afterEach(async () => {
  await history?.stop();
  await rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await exec("git", args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Fixture",
      GIT_AUTHOR_EMAIL: "fixture@example.com",
      GIT_COMMITTER_NAME: "Fixture",
      GIT_COMMITTER_EMAIL: "fixture@example.com",
    },
  });
  return stdout;
}

async function nativeRepo(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
  await git(path, ["init", "-q"]);
  await git(path, ["config", "user.name", "Fixture"]);
  await git(path, ["config", "user.email", "fixture@example.com"]);
}

/** Hash every byte and path under a directory, including native `.git`. */
async function directoryDigest(root: string): Promise<string> {
  const hash = createHash("sha256");
  async function walk(directory: string, relative: string): Promise<void> {
    const entries = (await readdir(directory, { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const path = join(directory, entry.name);
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      hash.update(child);
      hash.update("\0");
      if (entry.isDirectory()) {
        hash.update("D");
        await walk(path, child);
      } else if (entry.isSymbolicLink()) {
        hash.update("L");
        hash.update(await readlink(path));
      } else if (entry.isFile()) {
        hash.update("F");
        hash.update(await readFile(path));
      }
    }
  }
  await walk(root, "");
  return hash.digest("hex");
}

async function checkpoint(cause = "test"): Promise<string> {
  const snapshot = await history.checkpoint(WORKSPACE_ID, {
    cause,
    actor: "tester",
  });
  return snapshot.id;
}

class ToggleWriteGit extends HistoryGit {
  failWrites = false;
  attempts = 0;
  override async hashObjectStream(
    source: AsyncIterable<Buffer>,
  ): Promise<string> {
    this.attempts += 1;
    if (this.failWrites)
      throw new GitCommandError(
        "GIT_COMMAND_FAILED",
        "Git command failed (hash-object)",
        "fatal: unable to create temporary object file: Permission denied",
      );
    return super.hashObjectStream(source);
  }
}

test("roundTripsNestedRepoWorkingBytes", async () => {
  const repo = join(primary, "nested", "repo");
  await nativeRepo(repo);
  await writeFile(join(repo, "tracked.txt"), "committed\n");
  await git(repo, ["add", "."]);
  await git(repo, ["commit", "-qm", "initial"]);
  await writeFile(join(repo, "tracked.txt"), "dirty \0 bytes\r\n");
  const untracked = Buffer.from([0, 255, 1, 2, 13, 10, 7]);
  await writeFile(join(repo, "untracked.bin"), untracked);
  await mkdir(join(repo, "empty-dir"));
  await writeFile(join(primary, "root.bin"), Buffer.from([0, 1, 2, 255, 254]));

  const id = await checkpoint();
  const list = await history.list(WORKSPACE_ID);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({
    id,
    workspaceId: WORKSPACE_ID,
    parentId: null,
    cause: "test",
    label: null,
  });

  expect(
    (
      await history.readFile(WORKSPACE_ID, id, "nested/repo/tracked.txt")
    )?.equals(Buffer.from("dirty \0 bytes\r\n")),
  ).toBe(true);
  expect(
    (
      await history.readFile(WORKSPACE_ID, id, "nested/repo/untracked.bin")
    )?.equals(untracked),
  ).toBe(true);
  expect(
    (await history.readFile(WORKSPACE_ID, id, "root.bin"))?.equals(
      Buffer.from([0, 1, 2, 255, 254]),
    ),
  ).toBe(true);
  expect(
    await history
      .readFile(WORKSPACE_ID, id, "nested/repo/.git/config")
      .catch((error) => error),
  ).toMatchObject({ status: 400 });
  expect(await history.readFile(WORKSPACE_ID, id, "missing.txt")).toBeNull();
});

test("preservesNativeGitMetadataAndIndex", async () => {
  const repo = join(primary, "native");
  await nativeRepo(repo);
  await writeFile(join(repo, "a.txt"), "one\n");
  await git(repo, ["add", "a.txt"]);
  await git(repo, ["commit", "-qm", "one"]);
  await writeFile(join(repo, "staged.txt"), "staged\n");
  await git(repo, ["add", "staged.txt"]);
  await writeFile(join(repo, "a.txt"), "working change\n");

  const marker = join(dataRoot, "hook-ran");
  const hook = join(repo, ".git", "hooks", "reference-transaction");

  const headBefore = (await git(repo, ["rev-parse", "HEAD"])).trim();
  const indexBefore = await readFile(join(repo, ".git", "index"));
  const statusBefore = await git(repo, ["status", "--porcelain=v1"]);
  await writeFile(hook, `#!/bin/sh\nprintf ran > ${JSON.stringify(marker)}\n`, {
    mode: 0o755,
  });
  const metadataBefore = await directoryDigest(join(repo, ".git"));

  const id = await checkpoint("save");

  expect(await directoryDigest(join(repo, ".git"))).toBe(metadataBefore);
  expect((await git(repo, ["rev-parse", "HEAD"])).trim()).toBe(headBefore);
  expect(
    (await readFile(join(repo, ".git", "index"))).equals(indexBefore),
  ).toBe(true);
  expect(await git(repo, ["status", "--porcelain=v1"])).toBe(statusBefore);
  await expect(readFile(marker)).rejects.toMatchObject({ code: "ENOENT" });
  expect(
    (await history.readFile(WORKSPACE_ID, id, "native/staged.txt"))?.toString(),
  ).toBe("staged\n");
  expect(
    (await history.readFile(WORKSPACE_ID, id, "native/a.txt"))?.toString(),
  ).toBe("working change\n");
});

test("preservesBinaryCrLfAndEmptyDirectories", async () => {
  const binary = Buffer.from([0x00, 0xff, 0xfe, 0x0d, 0x0a, 0x01]);
  const crlf = Buffer.from("one\r\ntwo\r\n", "utf8");
  await writeFile(join(primary, "binary.dat"), binary);
  await writeFile(join(primary, "crlf.txt"), crlf);
  await writeFile(join(primary, "run.sh"), "#!/bin/sh\necho hi\n", {
    mode: 0o755,
  });
  await mkdir(join(primary, "empty"));
  await mkdir(join(primary, "deep", "nested"), { recursive: true });
  await writeFile(join(primary, ".env"), "SECRET=1\n");
  await mkdir(join(primary, "node_modules"));
  await writeFile(join(primary, "node_modules", "x.js"), "cache");

  const id = await checkpoint();
  const manifest = await history.manifest(WORKSPACE_ID, id);
  expect(manifest).not.toBeNull();
  const files = (manifest as HistoryManifest).files;
  expect(files.find((file) => file.path === "binary.dat")?.mode).toBe("100644");
  expect(files.find((file) => file.path === "run.sh")?.mode).toBe("100755");
  expect([...(manifest as HistoryManifest).emptyDirectories].sort()).toEqual([
    "deep/nested",
    "empty",
  ]);
  expect(
    (manifest as HistoryManifest).exclusions.some(
      (entry) => entry.path === ".env",
    ),
  ).toBe(true);
  expect(
    (manifest as HistoryManifest).exclusions.some(
      (entry) => entry.path === "node_modules",
    ),
  ).toBe(true);

  expect(
    (await history.readFile(WORKSPACE_ID, id, "binary.dat"))?.equals(binary),
  ).toBe(true);
  expect(
    (await history.readFile(WORKSPACE_ID, id, "crlf.txt"))?.equals(crlf),
  ).toBe(true);
  expect(await history.readFile(WORKSPACE_ID, id, ".env")).toBeNull();
  expect(
    await history.readFile(WORKSPACE_ID, id, "node_modules/x.js"),
  ).toBeNull();
});

test("doesNotRunGitFilters", async () => {
  const raw = Buffer.from("line one\nline two\n");
  await writeFile(join(primary, "filtered.txt"), raw);
  await writeFile(
    join(primary, ".gitattributes"),
    "*.txt text eol=crlf filter=boom\n",
  );

  const fakeHome = join(dataRoot, "fake-home");
  const marker = join(dataRoot, "filter-ran");
  await mkdir(fakeHome);
  await writeFile(
    join(fakeHome, ".gitconfig"),
    `[filter "boom"]\n\tclean = sh -c 'printf ran > "${marker}"; cat'\n\tsmudge = cat\n`,
  );
  const savedHome = process.env.HOME;
  const savedGlobal = process.env.GIT_CONFIG_GLOBAL;
  process.env.HOME = fakeHome;
  process.env.GIT_CONFIG_GLOBAL = join(fakeHome, ".gitconfig");

  const filtered = new History(dataRoot, workspaces, {
    storeRoot: join(dataRoot, "history-filters"),
    readAttempts: 2,
    retryDelayMs: 5,
  });
  try {
    await filtered.init();
    const snapshot = await filtered.checkpoint(WORKSPACE_ID, {
      cause: "save",
      actor: "tester",
    });
    expect(
      (
        await filtered.readFile(WORKSPACE_ID, snapshot.id, "filtered.txt")
      )?.equals(raw),
    ).toBe(true);
    await expect(readFile(marker)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await filtered.stop();
    if (savedHome === undefined) delete process.env.HOME;
    else process.env.HOME = savedHome;
    if (savedGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = savedGlobal;
  }
});

test("retriesUnstableReads", async () => {
  const file = join(primary, "growing.txt");
  await writeFile(file, "stable");
  let attempts = 0;
  const watched = new History(dataRoot, workspaces, {
    storeRoot: join(dataRoot, "history-unstable"),
    readAttempts: 4,
    retryDelayMs: 5,
    onReadAttempt: async (path) => {
      attempts += 1;
      if (path === "growing.txt" && attempts === 1)
        await writeFile(file, "stable plus more");
    },
  });
  try {
    await watched.init();
    const snapshot = await watched.checkpoint(WORKSPACE_ID, {
      cause: "save",
      actor: "tester",
    });
    expect(attempts).toBe(2);
    expect(
      (
        await watched.readFile(WORKSPACE_ID, snapshot.id, "growing.txt")
      )?.toString(),
    ).toBe("stable plus more");
  } finally {
    await watched.stop();
  }
});

test("capturesLargeFixtureWithoutWholeFileHandleRead", async () => {
  const file = join(primary, "stream-probe.bin");
  await writeFile(file, Buffer.alloc(512 * 1024, 0x42));
  const originalOpen = fsp.open.bind(fsp);
  (fsp as unknown as { open: (...args: any[]) => Promise<unknown> }).open =
    async (...args: any[]) => {
      const handle = (await (originalOpen as any)(...args)) as {
        readFile: () => Promise<Buffer>;
      };
      if (String(args[0]) === file)
        handle.readFile = async () => {
          throw new Error("whole-file handle read used");
        };
      return handle;
    };
  try {
    const id = await checkpoint();
    const bytes = await history.readFile(WORKSPACE_ID, id, "stream-probe.bin");
    expect(bytes?.length).toBe(512 * 1024);
  } finally {
    (fsp as unknown as { open: typeof originalOpen }).open = originalOpen;
  }
});

test("streamsOversizedGeneratedFixtureWithoutWholeFileRead", async () => {
  const size = 16 * 1024 * 1024;
  const file = join(primary, "large-sparse.bin");
  const handle = await open(file, "w");
  try {
    await handle.truncate(size);
    await handle.write(Buffer.from("HEAD"), 0, 4, 0);
    await handle.write(Buffer.from("TAIL"), 0, 4, size - 4);
  } finally {
    await handle.close();
  }

  const id = await checkpoint();
  const manifest = await history.manifest(WORKSPACE_ID, id);
  const record = (manifest as HistoryManifest).files.find(
    (entry) => entry.path === "large-sparse.bin",
  );
  expect(record?.size).toBe(size);

  const bytes = await history.readFile(WORKSPACE_ID, id, "large-sparse.bin");
  expect(bytes).not.toBeNull();
  expect(bytes?.length).toBe(size);
  expect(bytes?.subarray(0, 4).toString()).toBe("HEAD");
  expect(bytes?.subarray(size - 4).toString()).toBe("TAIL");
  const source = await readFile(file);
  expect(
    createHash("sha256")
      .update(bytes as Buffer)
      .digest("hex"),
  ).toBe(createHash("sha256").update(source).digest("hex"));
});

test("capturesConcurrentGrowthDuringBoundedReads", async () => {
  const initial = Buffer.alloc(256 * 1024, 0x61);
  const file = join(primary, "growing-during-read.bin");
  await writeFile(file, initial);
  let appended = false;
  const growing = new History(dataRoot, workspaces, {
    storeRoot: join(dataRoot, "history-growth"),
    readAttempts: 3,
    retryDelayMs: 5,
    onReadChunk: async (path, chunk) => {
      if (path === "growing-during-read.bin" && chunk === 1 && !appended) {
        appended = true;
        await appendFile(file, Buffer.from("EXTRA"));
      }
    },
  });
  try {
    await growing.init();
    const snapshot = await growing.checkpoint(WORKSPACE_ID, {
      cause: "save",
      actor: "tester",
    });
    const bytes = await growing.readFile(
      WORKSPACE_ID,
      snapshot.id,
      "growing-during-read.bin",
    );
    expect(bytes?.length).toBe(initial.length + 5);
    expect(bytes?.subarray(0, initial.length).equals(initial)).toBe(true);
    expect(bytes?.subarray(initial.length).toString()).toBe("EXTRA");
    expect(appended).toBe(true);
  } finally {
    await growing.stop();
  }
});

test("refusesCheckpointWhenStoreUnwritable", async () => {
  await writeFile(join(primary, "a.txt"), "a");
  const gitStore = join(dataRoot, "history-toggle");
  const toggle = new ToggleWriteGit(gitStore);
  const controlled = new History(dataRoot, workspaces, {
    storeRoot: gitStore,
    git: toggle,
    readAttempts: 4,
    retryDelayMs: 5,
  });
  await controlled.init();
  try {
    const first = await controlled.checkpoint(WORKSPACE_ID, {
      cause: "save",
      actor: "tester",
    });
    expect(
      (await controlled.readFile(WORKSPACE_ID, first.id, "a.txt"))?.toString(),
    ).toBe("a");

    await writeFile(join(primary, "b.txt"), "b");
    toggle.failWrites = true;
    toggle.attempts = 0;
    let failure: (Error & { code?: string; cause?: unknown }) | null = null;
    try {
      await controlled.checkpoint(WORKSPACE_ID, {
        cause: "save",
        actor: "tester",
      });
    } catch (error) {
      failure = error as Error & { code?: string; cause?: unknown };
    }
    expect(failure).toMatchObject({ code: "STORE_WRITE_FAILED" });
    expect(failure?.cause).toMatchObject({ code: "GIT_COMMAND_FAILED" });
    expect(
      String((failure?.cause as { detail?: unknown } | undefined)?.detail),
    ).toContain("Permission denied");
    expect(toggle.attempts).toBe(1);

    toggle.failWrites = false;
    expect(
      (await controlled.readFile(WORKSPACE_ID, first.id, "a.txt"))?.toString(),
    ).toBe("a");
    expect(await controlled.list(WORKSPACE_ID)).toHaveLength(1);
  } finally {
    await controlled.stop();
  }
});

test("retainsLinearChronologyAndReusesObjects", async () => {
  await writeFile(join(primary, "same.txt"), "same bytes");
  const first = await history.checkpoint(WORKSPACE_ID, {
    cause: "save",
    actor: "tester",
  });
  const second = await history.checkpoint(WORKSPACE_ID, {
    cause: "save",
    actor: "tester",
  });

  expect(second.id).not.toBe(first.id);
  expect(second.parentId).toBe(first.id);
  const list = await history.list(WORKSPACE_ID);
  expect(list.map((snapshot) => snapshot.id)).toEqual([second.id, first.id]);

  const firstManifest = await history.manifest(WORKSPACE_ID, first.id);
  const secondManifest = await history.manifest(WORKSPACE_ID, second.id);
  expect(secondManifest?.files[0].oid).toBe(firstManifest?.files[0].oid);
  expect(secondManifest?.commit).not.toBe(firstManifest?.commit);

  const fileHistory = await history.list(WORKSPACE_ID, "same.txt");
  expect(fileHistory.map((snapshot) => snapshot.id)).toEqual([
    second.id,
    first.id,
  ]);
  expect(await history.list(WORKSPACE_ID, "absent.txt")).toEqual([]);

  const usage = await history.usage(WORKSPACE_ID);
  expect(usage.bytes).toBeGreaterThan(0);
});

test("reportsPolicyExclusionsAndObservationLimits", async () => {
  const exclusions = history.policyExclusions().join(" ");
  expect(exclusions).toContain(".git");
  expect(exclusions).toContain(".env");
  const health = await history.health();
  expect(health.ok).toBe(true);
  expect(health.version).toBe(1);
  expect(health.limitations.length).toBeGreaterThan(0);
});

test("reconcilesObservationsWithoutDuplicateCheckpoints", async () => {
  await writeFile(join(primary, "note.md"), "one");
  await history.reconcile();
  let list = await history.list(WORKSPACE_ID);
  expect(list).toHaveLength(1);
  expect(list[0].cause).toBe("observation");

  await writeFile(join(primary, "note.md"), "two");
  history.observe(WORKSPACE_ID);
  list = await pollUntil(
    () => history.list(WORKSPACE_ID),
    (v) => v.length === 2,
  );
  expect(list).toHaveLength(2);

  expect(await history.observeNow(WORKSPACE_ID)).toBeNull();
  expect(await history.list(WORKSPACE_ID)).toHaveLength(2);

  await history.stop();
  await writeFile(join(primary, "note.md"), "three");
  history.observe(WORKSPACE_ID);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(await history.list(WORKSPACE_ID)).toHaveLength(2);
});

test("rejectsUnsafeHistoryStoreLocationAndKeepsDefaultProtection", async () => {
  expect(
    () =>
      new History(dataRoot, workspaces, {
        storeRoot: "relative-history",
      }),
  ).toThrow();

  const inside = new History(dataRoot, workspaces, {
    storeRoot: join(primary, ".history"),
  });
  await expect(inside.init()).rejects.toMatchObject({ code: "UNSAFE_STORE" });

  await mkdir(join(dataRoot, "state"));
  await expect(
    workspaces.register({ path: storeRoot, name: "History" }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    workspaces.register({ path: join(dataRoot, "state"), name: "State" }),
  ).rejects.toMatchObject({ status: 400 });
  await mkdir(join(storeRoot, "nested"));
  await expect(
    workspaces.register({ path: join(storeRoot, "nested"), name: "Nested" }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    workspaces.register({ path: dataRoot, name: "Contains store" }),
  ).rejects.toMatchObject({ status: 400 });

  const other = join(dataRoot, "other");
  await mkdir(other);
  await expect(
    workspaces.register({ path: other, name: "Other" }),
  ).resolves.toMatchObject({ name: "Other" });
});

test("corruptOrUnsupportedMarkerDegradesAndPreservesBytes", async () => {
  const markerPath = join(storeRoot, "agent-os-history.json");
  const scenarios = [
    { body: "{ truncated", code: "STORE_CORRUPT" },
    { body: "{}", code: "STORE_CORRUPT" },
    {
      body: JSON.stringify({
        application: "agent-os-history",
        version: 99,
      }),
      code: "STORE_VERSION_UNSUPPORTED",
    },
  ];

  for (const scenario of scenarios) {
    await writeFile(markerPath, scenario.body);
    const before = await readFile(markerPath);
    seedReviewedPolicySync(dataRoot);
    const app = createApp(dataRoot, { workspaceRoot: primary });
    const server: Server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      expect((await fetch(base + "/api/health")).status).toBe(200);
      expect((await fetch(base + "/api/files")).status).toBe(200);
      expect(app.locals.historyInitError).toBeTruthy();
      const appHistory = app.locals.history as History;
      expect((await appHistory.health()).ok).toBe(false);
      await expect(
        appHistory.checkpoint(WORKSPACE_ID, {
          cause: "save",
          actor: "tester",
        }),
      ).rejects.toMatchObject({ code: scenario.code });
      expect((await readFile(markerPath)).equals(before)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

test("resumesOwnedBootstrapAndPreservesUnknownMarkerlessData", async () => {
  const owned = join(dataRoot, "history-owned");
  await mkdir(owned);
  await writeFile(
    join(owned, "agent-os-history.json"),
    JSON.stringify({ application: "agent-os-history", version: 1 }) + "\n",
  );
  const sentinel = join(owned, "sentinel.bin");
  const sentinelBytes = Buffer.from([0, 1, 2, 255]);
  await writeFile(sentinel, sentinelBytes);

  const resumed = new History(dataRoot, workspaces, {
    storeRoot: owned,
    scanIntervalMs: 0,
  });
  try {
    await resumed.init();
    expect((await resumed.health()).ok).toBe(true);
    expect((await readFile(sentinel)).equals(sentinelBytes)).toBe(true);
  } finally {
    await resumed.stop();
  }

  const unknown = join(dataRoot, "history-unknown");
  await mkdir(unknown);
  const important = join(unknown, "important.bin");
  const importantBytes = Buffer.from([9, 8, 7, 0]);
  await writeFile(important, importantBytes);
  const stranger = new History(dataRoot, workspaces, {
    storeRoot: unknown,
    scanIntervalMs: 0,
  });
  await expect(stranger.init()).rejects.toMatchObject({
    code: "UNSAFE_STORE",
  });
  expect((await readFile(important)).equals(importantBytes)).toBe(true);

  const interrupted = join(dataRoot, "history-interrupted");
  await mkdir(interrupted);
  const partialMarker = join(
    interrupted,
    "agent-os-history.json.999.interrupted.tmp",
  );
  const partialBytes = Buffer.from("partial ownership marker");
  await writeFile(partialMarker, partialBytes);
  const recovered = new History(dataRoot, workspaces, {
    storeRoot: interrupted,
    scanIntervalMs: 0,
  });
  try {
    await recovered.init();
    expect((await recovered.health()).ok).toBe(true);
    expect((await readFile(partialMarker)).equals(partialBytes)).toBe(true);
  } finally {
    await recovered.stop();
  }
});

test("rejectsMarkerSymlinkAndPreservesUnknownBareStore", async () => {
  const markerPath = join(storeRoot, "agent-os-history.json");
  const target = join(dataRoot, "marker-target");
  const markerBody = JSON.stringify({
    application: "agent-os-history",
    version: 1,
  });
  await writeFile(target, markerBody);
  await rm(markerPath);
  await symlink(target, markerPath);

  const linked = new History(dataRoot, workspaces, {
    storeRoot,
    scanIntervalMs: 0,
  });
  await expect(linked.init()).rejects.toMatchObject({
    code: "UNSAFE_STORE",
  });
  expect(await readFile(target, "utf8")).toBe(markerBody);

  const bare = join(dataRoot, "history-bare-unknown");
  const creator = new History(dataRoot, workspaces, {
    storeRoot: bare,
    scanIntervalMs: 0,
  });
  await creator.init();
  await creator.stop();
  await rm(join(bare, "agent-os-history.json"));
  const headBefore = await readFile(join(bare, "HEAD"));

  const stranger = new History(dataRoot, workspaces, {
    storeRoot: bare,
    scanIntervalMs: 0,
  });
  await expect(stranger.init()).rejects.toMatchObject({
    code: "UNSAFE_STORE",
  });
  expect((await readFile(join(bare, "HEAD"))).equals(headBefore)).toBe(true);
});

test("startsReadApiWhenHistoryStoreConfigIsCorrupt", async () => {
  await writeFile(join(primary, "api-note.md"), "# note\n");
  await writeFile(join(storeRoot, "config"), "this is not git config\n");

  seedReviewedPolicySync(dataRoot);
  const app = createApp(dataRoot, { workspaceRoot: primary });
  const server: Server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    expect((await fetch(base + "/api/health")).status).toBe(200);
    expect((await fetch(base + "/api/files")).status).toBe(200);
    expect(app.locals.historyInitError).toBeTruthy();
    const appHistory = app.locals.history as History;
    expect((await appHistory.health()).ok).toBe(false);
    await expect(
      appHistory.checkpoint(WORKSPACE_ID, {
        cause: "save",
        actor: "tester",
      }),
    ).rejects.toMatchObject({ code: "STORE_WRITE_FAILED" });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("startsReadApiWhenHistoryStoreIsCorrupt", async () => {
  await writeFile(join(primary, "api-note.md"), "# note\n");
  const objects = join(storeRoot, "objects");
  await rename(objects, `${objects}.off`);
  await writeFile(objects, "not a directory");

  seedReviewedPolicySync(dataRoot);
  const app = createApp(dataRoot, { workspaceRoot: primary });
  const server: Server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    expect((await fetch(base + "/api/health")).status).toBe(200);
    expect((await fetch(base + "/api/files")).status).toBe(200);
    const appHistory = app.locals.history as History;
    expect((await appHistory.health()).ok).toBe(false);
    await expect(
      appHistory.checkpoint(WORKSPACE_ID, {
        cause: "save",
        actor: "tester",
      }),
    ).rejects.toMatchObject({ code: "STORE_CORRUPT" });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("startsObservationAtStartupAndStopsWithTheApp", async () => {
  await writeFile(join(primary, "startup.md"), "startup");
  const started = new History(dataRoot, workspaces, {
    storeRoot,
    readAttempts: 2,
    retryDelayMs: 5,
    debounceMs: 5,
    scanIntervalMs: 0,
  });
  started.start();
  try {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const list = await started.list(WORKSPACE_ID);
    expect(list).toHaveLength(1);
    expect(list[0].cause).toBe("observation");
  } finally {
    await started.stop();
  }
  await writeFile(join(primary, "after-stop.md"), "not captured");
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(await started.list(WORKSPACE_ID)).toHaveLength(1);
});
