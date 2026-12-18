import { afterEach, beforeEach, expect, test } from "vitest";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { WorkspaceRegistry } from "../../domain/workspace/files.js";
import { History } from "../../domain/workspace/history.js";
import { Repositories } from "../../domain/repositories/repositories.js";
import { loadWorkspace } from "../../domain/workspace/workspace.js";
import type { Repository } from "../../shared/types.js";

const exec = promisify(execFile);
const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-canonical";

let dataRoot: string;
let primary: string;
let workspaces: WorkspaceRegistry;
let repositories: Repositories;
let history: History;

beforeEach(async () => {
  await fs.mkdir(SCRATCH, { recursive: true });
  dataRoot = await fs.mkdtemp(join(SCRATCH, "agent-os-repositories-"));
  primary = join(dataRoot, "workspace");
  await fs.mkdir(primary, { recursive: true });
  const workspace = await loadWorkspace(dataRoot, { root: primary });
  workspaces = new WorkspaceRegistry(dataRoot);
  await workspaces.init(workspace);
  history = new History(dataRoot, workspaces, {
    storeRoot: join(dataRoot, "history"),
    readAttempts: 4,
    retryDelayMs: 5,
    debounceMs: 10,
    scanIntervalMs: 0,
  });
  await history.init();
  repositories = new Repositories(dataRoot, workspaces, { history });
  await repositories.init();
});

afterEach(async () => {
  await history?.stop();
  await fs.rm(dataRoot, {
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
  await fs.mkdir(path, { recursive: true });
  await git(path, ["init", "-q"]);
  await git(path, ["config", "user.name", "Fixture"]);
  await git(path, ["config", "user.email", "fixture@example.com"]);
  await fs.writeFile(join(path, "readme.md"), "# fixture\n");
  await git(path, ["add", "."]);
  await git(path, ["commit", "-qm", "fixture"]);
}

test("registers existing repositories without executing their configuration", async () => {
  const app = join(primary, "app");
  await nativeRepo(app);
  const sentinel = join(dataRoot, "hook-ran");
  await fs.mkdir(join(app, ".git", "hooks"), { recursive: true });
  await fs.writeFile(
    join(app, ".git", "hooks", "post-checkout"),
    `#!/bin/sh\ntouch ${JSON.stringify(sentinel)}\n`,
    { mode: 0o755 },
  );
  await git(app, [
    "config",
    "core.fsmonitor",
    `!touch ${JSON.stringify(sentinel)}`,
  ]);
  const legacyRegistryPath = join(dataRoot, "state", "workspaces.json");
  const legacyBefore = await fs
    .readFile(legacyRegistryPath, "utf8")
    .catch(() => null);

  const registered = await repositories.registerRepository(WORKSPACE_ID, "app");
  expect(registered).toMatchObject({
    workspaceId: WORKSPACE_ID,
    path: "app",
    protected: true,
    kind: "git-directory",
  });
  expect(typeof registered.id).toBe("string");
  await expect(fs.stat(sentinel)).rejects.toMatchObject({ code: "ENOENT" });

  // Detection is read-only: the legacy workspace registry is byte-identical.
  expect(await fs.readFile(legacyRegistryPath, "utf8").catch(() => null)).toBe(
    legacyBefore,
  );

  const list = await repositories.listRepositories(WORKSPACE_ID);
  expect(list).toEqual([registered]);
  // Registering the same repository is idempotent, not a duplicate.
  expect(await repositories.registerRepository(WORKSPACE_ID, "app")).toEqual(
    registered,
  );
});

test("registers pointer-file and workspace-root repositories", async () => {
  await nativeRepo(primary);
  const root = await repositories.registerRepository(WORKSPACE_ID, ".");
  expect(root).toMatchObject({
    path: ".",
    kind: "git-directory",
    protected: true,
  });

  const linked = join(primary, "linked");
  await fs.mkdir(linked, { recursive: true });
  await fs.writeFile(
    join(linked, ".git"),
    "gitdir: ../.git/worktrees/linked\n",
  );
  const pointer = await repositories.registerRepository(WORKSPACE_ID, "linked");
  expect(pointer).toMatchObject({
    path: "linked",
    kind: "git-file",
    protected: true,
  } satisfies Partial<Repository>);

  // A new service instance reads the same additive registry.
  const reopened = new Repositories(dataRoot, workspaces);
  await reopened.init();
  expect(
    (await reopened.listRepositories(WORKSPACE_ID))
      .map((entry) => entry.path)
      .sort(),
  ).toEqual([".", "linked"]);
});

test("rejects outside, symlinked, metadata and non-repository paths", async () => {
  const outside = join(dataRoot, "outside");
  await nativeRepo(outside);
  const marker = join(outside, "readme.md");
  const before = await fs.readFile(marker);

  await expect(
    repositories.registerRepository(WORKSPACE_ID, "../outside"),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    repositories.registerRepository(WORKSPACE_ID, outside),
  ).rejects.toMatchObject({ status: 400 });

  const plain = join(primary, "plain");
  await fs.mkdir(plain);
  await expect(
    repositories.registerRepository(WORKSPACE_ID, "plain"),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    repositories.registerRepository(WORKSPACE_ID, ".git"),
  ).rejects.toMatchObject({ status: 400 });

  const linked = join(primary, "linked-outside");
  await fs.symlink(outside, linked);
  await expect(
    repositories.registerRepository(WORKSPACE_ID, "linked-outside"),
  ).rejects.toMatchObject({ status: 400 });

  expect(await fs.readFile(marker)).toEqual(before);
});

test("serializes concurrent registry updates without losing a record", async () => {
  await nativeRepo(join(primary, "one"));
  await nativeRepo(join(primary, "two"));
  const [one, two] = await Promise.all([
    repositories.registerRepository(WORKSPACE_ID, "one"),
    repositories.registerRepository(WORKSPACE_ID, "two"),
  ]);
  expect(one.path).toBe("one");
  expect(two.path).toBe("two");
  expect(
    (await repositories.listRepositories(WORKSPACE_ID))
      .map((entry) => entry.path)
      .sort(),
  ).toEqual(["one", "two"]);
  const persisted = JSON.parse(
    await fs.readFile(join(dataRoot, "state", "repositories.json"), "utf8"),
  ) as { repositories: Repository[] };
  expect(persisted.repositories.map((entry) => entry.path).sort()).toEqual([
    "one",
    "two",
  ]);
});

test("does not claim protection when no capture service is available", async () => {
  await nativeRepo(join(primary, "unprotected"));
  const bare = new Repositories(dataRoot, workspaces);
  await bare.init();
  const registered = await bare.registerRepository(WORKSPACE_ID, "unprotected");
  expect(registered.protected).toBe(false);

  await nativeRepo(join(primary, "capture-fails"));
  const checkpoint = history.checkpoint.bind(history);
  (history as unknown as { checkpoint: typeof history.checkpoint }).checkpoint =
    async () => {
      throw new Error("history is unavailable");
    };
  try {
    const failed = await repositories.registerRepository(
      WORKSPACE_ID,
      "capture-fails",
    );
    expect(failed.protected).toBe(false);
  } finally {
    (
      history as unknown as { checkpoint: typeof history.checkpoint }
    ).checkpoint = checkpoint;
  }
});
