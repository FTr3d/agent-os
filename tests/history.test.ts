import { afterEach, beforeEach, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { History, type HistoryManifest } from "../server/history.js";
import { WorkspaceRegistry } from "../server/files.js";
import { loadWorkspace } from "../server/workspace.js";

const exec = promisify(execFile);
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
  await rm(dataRoot, { recursive: true, force: true });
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

test("refusesCheckpointWhenStoreUnwritable", async () => {
  await writeFile(join(primary, "a.txt"), "a");
  const objects = join(storeRoot, "objects");
  await rename(objects, `${objects}.off`);
  await writeFile(objects, "not a directory");

  await expect(
    history.checkpoint(WORKSPACE_ID, { cause: "save", actor: "tester" }),
  ).rejects.toMatchObject({ code: "STORE_WRITE_FAILED" });
  const health = await history.health();
  expect(health.ok).toBe(false);
  expect(await readFile(join(primary, "a.txt"), "utf8")).toBe("a");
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
  await new Promise((resolve) => setTimeout(resolve, 80));
  list = await history.list(WORKSPACE_ID);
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
