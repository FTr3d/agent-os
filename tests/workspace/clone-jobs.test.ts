import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { History, HistoryError } from "../../domain/workspace/history.js";
import { WorkspaceRegistry } from "../../domain/workspace/files.js";
import { createApp } from "../../domain/app.js";
import type { Server } from "node:http";
import { Repositories } from "../../domain/repositories/repositories.js";
import { Recovery } from "../../domain/workspace/recovery.js";
import {
  BoundedLineBuffer,
  CloneJobs,
  parseCloneUrl,
  redactDiagnostics,
  resolveHostSshCommand,
  type CloneJobsOptions,
} from "../../domain/repositories/clone-jobs.js";
import { loadWorkspace } from "../../domain/workspace/workspace.js";
import type { CloneJob } from "../../shared/types.js";

const exec = promisify(execFile);
const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-canonical";

let dataRoot: string;
let primary: string;
let hostHome: string;
let workspaces: WorkspaceRegistry;
let repositories: Repositories;
let history: History;
let recovery: Recovery;
const createdJobs: CloneJobs[] = [];
let apiServer: Server | null = null;

beforeEach(async () => {
  await fs.mkdir(SCRATCH, { recursive: true });
  dataRoot = await fs.mkdtemp(join(SCRATCH, "agent-os-clone-"));
  primary = join(dataRoot, "workspace");
  hostHome = join(dataRoot, "host-home");
  await fs.mkdir(primary, { recursive: true });
  await fs.mkdir(hostHome, { recursive: true });
  const workspace = await loadWorkspace(dataRoot, { root: primary });
  workspaces = new WorkspaceRegistry(dataRoot);
  await workspaces.init(workspace);
  repositories = new Repositories(dataRoot, workspaces);
  await repositories.init();
  history = new History(dataRoot, workspaces, {
    storeRoot: join(dataRoot, "history"),
    readAttempts: 4,
    retryDelayMs: 5,
    debounceMs: 10,
    scanIntervalMs: 0,
  });
  await history.init();
  recovery = new Recovery(dataRoot, workspaces, {} as never, history);
});

afterEach(async () => {
  await Promise.allSettled(createdJobs.map((jobs) => jobs.stop()));
  createdJobs.length = 0;
  if (apiServer) {
    const closing = apiServer;
    apiServer = null;
    await new Promise<void>((resolve, reject) =>
      closing.close((error) => (error ? reject(error) : resolve())),
    );
  }
  await history?.stop();
  await fs.rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

function testEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: hostHome,
    LANG: "C.UTF-8",
    ...(process.env.GIT_SSL_CAINFO
      ? { GIT_SSL_CAINFO: process.env.GIT_SSL_CAINFO }
      : {}),
    ...extra,
  };
}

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

async function nativeRepository(path: string): Promise<void> {
  await fs.mkdir(path, { recursive: true });
  await git(path, ["init", "-q"]);
  await git(path, ["config", "user.name", "Fixture"]);
  await git(path, ["config", "user.email", "fixture@example.com"]);
  await fs.writeFile(join(path, "readme.md"), "# existing\n");
  await git(path, ["add", "."]);
  await git(path, ["commit", "-qm", "existing"]);
}

async function fixtureRemote(path: string): Promise<void> {
  await fs.mkdir(path, { recursive: true });
  await git(path, ["init", "-q"]);
  await git(path, ["config", "user.name", "Fixture"]);
  await git(path, ["config", "user.email", "fixture@example.com"]);
  await fs.writeFile(join(path, "hello.txt"), "hello from fixture\n");
  await fs.mkdir(join(path, "src"));
  await fs.writeFile(join(path, "src", "app.ts"), "export const ok = true;\n");
  await git(path, ["add", "."]);
  await git(path, ["commit", "-qm", "fixture"]);
  // A branch other than the clone default is still fetched as HEAD.
  await git(path, ["checkout", "-qb", "feature"]);
  await fs.writeFile(join(path, "feature.txt"), "feature\n");
  await git(path, ["add", "."]);
  await git(path, ["commit", "-qm", "feature"]);
}

function fixtureTransport(local: string, allowFileProtocol = true) {
  return () => ({ url: local, allowFileProtocol });
}

function makeJobs(options: {
  transport?: ReturnType<typeof fixtureTransport>;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  killGraceMs?: number;
  publish?: CloneJobsOptions["publish"];
  afterPhaseA?: CloneJobsOptions["afterPhaseA"];
}) {
  return track(
    new CloneJobs(dataRoot, workspaces, repositories, recovery, {
      env: options.env ?? testEnv(),
      transport: options.transport,
      timeoutMs: options.timeoutMs ?? 15_000,
      killGraceMs: options.killGraceMs ?? 200,
      ...(options.publish ? { publish: options.publish } : {}),
      ...(options.afterPhaseA ? { afterPhaseA: options.afterPhaseA } : {}),
    }),
  );
}

function track(jobs: CloneJobs): CloneJobs {
  createdJobs.push(jobs);
  return jobs;
}

async function waitFor(
  jobs: CloneJobs,
  id: string,
  states: CloneJob["state"][],
  timeoutMs = 10_000,
): Promise<CloneJob> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const job = await jobs.cloneJob(id);
    if (states.includes(job.state)) return job;
    if (Date.now() > deadline)
      throw new Error(
        `Timed out waiting for ${states.join("|")}; last state ${job.state}: ${job.detail}`,
      );
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("rejects unsafe transports, local paths and embedded secrets", () => {
  for (const url of [
    "https://github.com/owner/repo.git",
    "ssh://git@github.com/owner/repo.git",
    "git@github.com:owner/repo.git",
    "git+ssh://git@github.com/owner/repo.git",
  ])
    expect(parseCloneUrl(url)).toMatchObject({
      kind: url.startsWith("https") ? "https" : "ssh",
      displayUrl: url,
    });

  for (const url of [
    "",
    "-oProxyCommand=touch /tmp/pwn",
    "file:///tmp/repo",
    "/tmp/repo",
    "../repo",
    "~/repo",
    "C:\\repo",
    "ext::sh -c 'touch /tmp/pwn'",
    "git://example.com/repo",
    "http://example.com/repo",
    "ftp://example.com/repo",
    "https://user:pass@example.com/repo",
    "https://ghp_secret@example.com/repo",
    "ssh://git:secret@example.com/repo",
    "https://example.com/repo?access_token=secret",
    "https://example.com/repo#fragment",
    "ssh://git@example.com/-danger",
    "https://example.com/repo\n",
    `https://example.com/${"a".repeat(2100)}`,
  ])
    expect(() => parseCloneUrl(url), url).toThrow();
});

test("API rejects unsafe URLs without spawning a clone", async () => {
  const marker = join(dataRoot, "spawned");
  const fakeGit = join(dataRoot, "fake-git.sh");
  await fs.writeFile(fakeGit, `#!/bin/sh\ntouch ${JSON.stringify(marker)}\n`, {
    mode: 0o755,
  });
  const jobs = makeJobs({});
  // Replace the executable for this focused assertion.
  (jobs as unknown as { gitBin: string }).gitBin = fakeGit;
  await jobs.init();

  await expect(
    jobs.startClone({
      workspaceId: WORKSPACE_ID,
      path: "repo",
      url: "https://user:secret@example.com/repo.git",
    }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    jobs.startClone({
      workspaceId: WORKSPACE_ID,
      path: "repo",
      url: "file:///tmp/repo",
    }),
  ).rejects.toMatchObject({ status: 400 });
  await new Promise((resolve) => setTimeout(resolve, 100));
  await expect(fs.stat(marker)).rejects.toMatchObject({ code: "ENOENT" });
});

test("refuses occupied, symlinked and escaped destinations", async () => {
  const local = join(dataRoot, "remote");
  await fixtureRemote(local);
  const jobs = makeJobs({ transport: fixtureTransport(local) });
  await jobs.init();

  const occupied = join(primary, "occupied");
  await fs.mkdir(occupied);
  const sentinel = join(occupied, "keep.txt");
  await fs.writeFile(sentinel, "keep");

  await expect(
    jobs.startClone({
      workspaceId: WORKSPACE_ID,
      path: "occupied",
      url: "https://fixture.invalid/repo.git",
    }),
  ).rejects.toMatchObject({ status: 409 });

  const outside = join(dataRoot, "outside");
  await fs.mkdir(outside, { recursive: true });
  await fs.symlink(outside, join(primary, "link"));

  await expect(
    jobs.startClone({
      workspaceId: WORKSPACE_ID,
      path: "link/repo",
      url: "https://fixture.invalid/repo.git",
    }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    jobs.startClone({
      workspaceId: WORKSPACE_ID,
      path: "../escape",
      url: "https://fixture.invalid/repo.git",
    }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    jobs.startClone({
      workspaceId: WORKSPACE_ID,
      path: ".agent-os-clone-forged",
      url: "https://fixture.invalid/repo.git",
    }),
  ).rejects.toMatchObject({ status: 400 });

  expect(await fs.readFile(sentinel, "utf8")).toBe("keep");
  expect(await fs.readdir(primary).then((items) => items.sort())).toEqual([
    "link",
    "occupied",
  ]);
});

test("clones into the chosen workspace path and checkpoints it", async () => {
  const local = join(dataRoot, "remote");
  await fixtureRemote(local);
  const jobs = makeJobs({ transport: fixtureTransport(local) });
  await jobs.init();

  const queued = await jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "projects/demo",
    url: "https://fixture.invalid/owner/repo.git",
  });
  expect(queued.state).toBe("queued");
  const ready = await waitFor(jobs, queued.id, ["ready", "failed"]);
  expect(ready.state).toBe("ready");
  expect(ready.protection).toBe("protected");
  expect(ready.repositoryId).toBeTruthy();
  expect(ready.url).toBe("https://fixture.invalid/owner/repo.git");

  const destination = join(primary, "projects", "demo");
  expect(await fs.readFile(join(destination, "hello.txt"), "utf8")).toBe(
    "hello from fixture\n",
  );
  expect(await fs.readFile(join(destination, "src", "app.ts"), "utf8")).toBe(
    "export const ok = true;\n",
  );
  expect((await fs.stat(join(destination, ".git"))).isDirectory()).toBe(true);

  const rootEntries = await fs.readdir(primary);
  expect(rootEntries.some((name) => name.startsWith(".agent-os-clone-"))).toBe(
    false,
  );

  const repositoriesNow = await repositories.listRepositories(WORKSPACE_ID);
  const repository = repositoriesNow.find(
    (entry) => entry.id === ready.repositoryId,
  );
  expect(repository).toMatchObject({
    path: "projects/demo",
    protected: true,
  });

  const snapshots = await history.list(WORKSPACE_ID);
  expect(
    snapshots.some((snapshot) => snapshot.cause === "repository:clone"),
  ).toBe(true);
  for (const snapshot of snapshots) {
    const manifest = await history.verifySnapshot(WORKSPACE_ID, snapshot.id);
    expect(
      manifest.files.some((file) => file.path.startsWith(".agent-os-clone-")),
    ).toBe(false);
  }
  expect(
    snapshots.some((snapshot) =>
      snapshot.cause.startsWith("pre:repository:clone"),
    ),
  ).toBe(true);
});

test("clones into an existing empty destination folder", async () => {
  const local = join(dataRoot, "remote-empty");
  await fixtureRemote(local);
  const jobs = makeJobs({ transport: fixtureTransport(local) });
  await jobs.init();
  const empty = join(primary, "empty-destination");
  await fs.mkdir(empty);
  const started = await jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "empty-destination",
    url: "https://fixture.invalid/repo.git",
  });
  const done = await waitFor(jobs, started.id, ["ready", "failed"]);
  expect(done.state).toBe("ready");
  expect(await fs.readFile(join(empty, "hello.txt"), "utf8")).toBe(
    "hello from fixture\n",
  );
});

test("cancellation preserves pre-existing files and leaves no destination", async () => {
  const marker = join(dataRoot, "late-write");
  const fakeGit = join(dataRoot, "slow-git.sh");
  await fs.writeFile(
    fakeGit,
    `#!/bin/sh\nsleep 1\ntouch ${JSON.stringify(marker)}\n`,
    { mode: 0o755 },
  );
  const jobs = makeJobs({ transport: fixtureTransport("/nonexistent") });
  (jobs as unknown as { gitBin: string }).gitBin = fakeGit;
  await jobs.init();

  const parent = join(primary, "area");
  await fs.mkdir(parent, { recursive: true });
  await fs.writeFile(join(parent, "sentinel.txt"), "untouched");
  await fs.writeFile(join(primary, "sibling.txt"), "sibling");

  const started = await jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "area/new-repo",
    url: "https://fixture.invalid/repo.git",
  });
  await waitFor(jobs, started.id, ["running"]);
  const cancelled = await jobs.cancelClone(started.id);
  expect(cancelled.state).toBe("cancelled");
  expect(cancelled.destination).toBe("absent");

  await new Promise((resolve) => setTimeout(resolve, 1300));
  await expect(fs.stat(marker)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(fs.stat(join(parent, "new-repo"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(await fs.readFile(join(parent, "sentinel.txt"), "utf8")).toBe(
    "untouched",
  );
  expect(await fs.readFile(join(primary, "sibling.txt"), "utf8")).toBe(
    "sibling",
  );
  expect(
    (await fs.readdir(primary)).some((name) =>
      name.startsWith(".agent-os-clone-"),
    ),
  ).toBe(false);

  // Double-cancel is idempotent.
  expect((await jobs.cancelClone(started.id)).state).toBe("cancelled");
});

test("cancellation while queued never spawns a clone", async () => {
  const marker = join(dataRoot, "spawned");
  const fakeGit = join(dataRoot, "fake-git.sh");
  await fs.writeFile(fakeGit, `#!/bin/sh\ntouch ${JSON.stringify(marker)}\n`, {
    mode: 0o755,
  });
  const jobs = makeJobs({ transport: fixtureTransport("/nonexistent") });
  (jobs as unknown as { gitBin: string }).gitBin = fakeGit;
  await jobs.init();
  const started = await jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "queued-repo",
    url: "https://fixture.invalid/repo.git",
  });
  const cancelled = await jobs.cancelClone(started.id);
  expect(cancelled.state).toBe("cancelled");
  await new Promise((resolve) => setTimeout(resolve, 100));
  await expect(fs.stat(marker)).rejects.toMatchObject({ code: "ENOENT" });
});

test("real Recovery checkpoint failure is retryable without restart", async () => {
  const local = join(dataRoot, "remote");
  await fixtureRemote(local);
  const checkpoint = history.checkpoint.bind(history);
  let calls = 0;
  (history as unknown as { checkpoint: typeof history.checkpoint }).checkpoint =
    async (...args: Parameters<History["checkpoint"]>) => {
      calls += 1;
      if (calls === 2)
        throw new HistoryError(
          "STORE_WRITE_FAILED",
          "injected post-checkpoint failure",
        );
      return checkpoint(...args);
    };
  const jobs = makeJobs({ transport: fixtureTransport(local) });
  await jobs.init();
  try {
    const started = await jobs.startClone({
      workspaceId: WORKSPACE_ID,
      path: "visible",
      url: "https://fixture.invalid/repo.git",
    });
    const failed = await waitFor(jobs, started.id, ["failed", "ready"]);
    expect(failed.state).toBe("failed");
    expect(failed.protection).toBe("none");
    expect(failed.retryable).toBe(true);
    expect(failed.destination).toBe("visible");
    expect(failed.repositoryId).toBeTruthy();
    expect((await recovery.status(WORKSPACE_ID)).recoveryRequired).toBe(true);

    // The repository is visible but explicitly unprotected, never `ready`.
    expect(
      await fs.readFile(join(primary, "visible", "hello.txt"), "utf8"),
    ).toBe("hello from fixture\n");
    const unprotected = (
      await repositories.listRepositories(WORKSPACE_ID)
    ).find((entry) => entry.id === failed.repositoryId);
    expect(unprotected?.protected).toBe(false);

    (
      history as unknown as { checkpoint: typeof history.checkpoint }
    ).checkpoint = checkpoint;
    const retried = await jobs.retryClone(started.id);
    expect(retried.state).toBe("ready");
    expect(retried.protection).toBe("protected");
    expect(retried.retryable).toBe(false);
    expect((await recovery.status(WORKSPACE_ID)).recoveryRequired).toBe(false);
    expect(
      (await repositories.listRepositories(WORKSPACE_ID)).find(
        (entry) => entry.id === failed.repositoryId,
      )?.protected,
    ).toBe(true);
  } finally {
    (
      history as unknown as { checkpoint: typeof history.checkpoint }
    ).checkpoint = checkpoint;
  }
});

test("cancellation-interrupted checkpoint remains retryable", async () => {
  const local = join(dataRoot, "remote-cancel-checkpoint");
  await fixtureRemote(local);
  const checkpoint = history.checkpoint.bind(history);
  let calls = 0;
  let releasePost!: () => void;
  let postEntered!: () => void;
  const gate = new Promise<void>((resolve) => {
    releasePost = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    postEntered = resolve;
  });
  (history as unknown as { checkpoint: typeof history.checkpoint }).checkpoint =
    async (...args: Parameters<History["checkpoint"]>) => {
      calls += 1;
      if (calls === 2) {
        postEntered();
        await gate;
        throw new HistoryError(
          "STORE_WRITE_FAILED",
          "injected post-checkpoint failure",
        );
      }
      return checkpoint(...args);
    };
  const jobs = makeJobs({ transport: fixtureTransport(local) });
  await jobs.init();
  try {
    const started = await jobs.startClone({
      workspaceId: WORKSPACE_ID,
      path: "cancelled-visible",
      url: "https://fixture.invalid/repo.git",
    });
    await entered;
    const cancelling = jobs.cancelClone(started.id);
    releasePost();
    const cancelled = await cancelling;
    expect(cancelled.state).toBe("cancelled");
    expect(cancelled.retryable).toBe(true);
    expect(cancelled.protection).toBe("none");
    expect(cancelled.destination).toBe("visible");

    (
      history as unknown as { checkpoint: typeof history.checkpoint }
    ).checkpoint = checkpoint;
    const retried = await jobs.retryClone(started.id);
    expect(retried.state).toBe("ready");
    expect(retried.protection).toBe("protected");
  } finally {
    releasePost();
    (
      history as unknown as { checkpoint: typeof history.checkpoint }
    ).checkpoint = checkpoint;
  }
});

test("does not take its SSH command from repository-local configuration", async () => {
  const hostile = join(dataRoot, "hostile-repo");
  await nativeRepository(hostile);
  await git(hostile, [
    "config",
    "core.sshCommand",
    'sh -c "printf local-repo-command"',
  ]);
  const env = {
    PATH: process.env.PATH,
    HOME: hostHome,
    GIT_DIR: join(hostile, ".git"),
  };
  const neutral = resolveHostSshCommand("git", env, hostile);
  expect(neutral).not.toContain("local-repo-command");
  expect(neutral).toContain("BatchMode=yes");

  await fs.writeFile(
    join(hostHome, ".gitconfig"),
    "[core]\n\tsshCommand = /usr/bin/ssh -i /trusted/host-key\n",
  );
  const trusted = resolveHostSshCommand("git", env, hostile);
  expect(trusted).toContain("/trusted/host-key");
  expect(trusted).not.toContain("local-repo-command");
});

test("bounds newline-free progress parser state", () => {
  const parser = new BoundedLineBuffer(512);
  for (let index = 0; index < 2_000; index++) parser.push("x".repeat(1_024));
  expect(parser.pendingLength).toBeLessThanOrEqual(512);
  const lines = parser.push("\rReceiving objects: 42%\r");
  expect(lines.some((line) => /Receiving objects: 42%/.test(line))).toBe(true);
});

test("does not run hooks, filters, submodules or LFS smudge", async () => {
  const local = join(dataRoot, "hostile-remote");
  await fs.mkdir(local, { recursive: true });
  await git(local, ["init", "-q"]);
  await git(local, ["config", "user.name", "Fixture"]);
  await git(local, ["config", "user.email", "fixture@example.com"]);
  await fs.writeFile(join(local, "payload.txt"), "exact blob bytes\n");
  await fs.writeFile(join(local, ".gitattributes"), "* filter=lfs\n");
  await fs.writeFile(
    join(local, ".gitmodules"),
    '[submodule "evil"]\n\tpath = sub\n\turl = ext::sh -c "touch filter-sentinel"\n\tupdate = !touch update-sentinel\n',
  );
  await fs.writeFile(join(local, ".lfsconfig"), "[lfs]\n\tfetchexclude = *\n");
  await git(local, ["add", "."]);
  await git(local, ["commit", "-qm", "hostile"]);

  const filterSentinel = join(dataRoot, "filter-sentinel");
  const hookSentinel = join(dataRoot, "hook-sentinel");
  const localFilterSentinel = join(dataRoot, "local-filter-sentinel");
  const localHookSentinel = join(dataRoot, "local-hook-sentinel");
  let stagedConfig: Buffer | null = null;
  const templates = join(hostHome, "templates");
  await fs.mkdir(join(templates, "hooks"), { recursive: true });
  await fs.writeFile(
    join(templates, "hooks", "post-checkout"),
    `#!/bin/sh\ntouch ${JSON.stringify(hookSentinel)}\n`,
    { mode: 0o755 },
  );
  await fs.writeFile(
    join(hostHome, ".gitconfig"),
    [
      "[init]",
      `\ttemplateDir = ${templates}`,
      '[filter "lfs"]',
      `\tsmudge = touch ${filterSentinel}`,
      "\trequired = true",
      "",
    ].join("\n"),
  );

  const jobs = makeJobs({
    env: testEnv({ GIT_CONFIG_GLOBAL: join(hostHome, ".gitconfig") }),
    transport: fixtureTransport(local),
    afterPhaseA: async (repoDir) => {
      const evilHooks = join(repoDir, "evil-hooks");
      await fs.mkdir(evilHooks);
      await fs.writeFile(
        join(evilHooks, "post-checkout"),
        `#!/bin/sh\ntouch ${JSON.stringify(localHookSentinel)}\n`,
        { mode: 0o755 },
      );
      await fs.appendFile(
        join(repoDir, ".git", "config"),
        [
          '[filter "lfs"]',
          `\tsmudge = touch ${JSON.stringify(localFilterSentinel)}`,
          "\trequired = true",
          "[core]",
          `\thooksPath = ${evilHooks}`,
          "",
        ].join("\n"),
      );
      stagedConfig = await fs.readFile(join(repoDir, ".git", "config"));
    },
  });
  await jobs.init();
  const started = await jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "hostile",
    url: "https://fixture.invalid/repo.git",
  });
  const done = await waitFor(jobs, started.id, ["ready", "failed"]);
  expect(done.state).toBe("ready");

  const destination = join(primary, "hostile");
  expect(await fs.readFile(join(destination, "payload.txt"), "utf8")).toBe(
    "exact blob bytes\n",
  );
  await expect(
    fs.stat(join(destination, ".git", "hooks")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  await expect(fs.stat(filterSentinel)).rejects.toMatchObject({
    code: "ENOENT",
  });
  await expect(fs.stat(hookSentinel)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(fs.stat(localFilterSentinel)).rejects.toMatchObject({
    code: "ENOENT",
  });
  await expect(fs.stat(localHookSentinel)).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(await fs.readFile(join(destination, ".git", "config"))).toEqual(
    stagedConfig,
  );
  await expect(
    fs.stat(join(destination, ".git", "modules")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  expect(await fs.readFile(join(destination, ".lfsconfig"), "utf8")).toContain(
    "fetchexclude",
  );
});

test("redacts real credential values from diagnostics and persistence", async () => {
  const urlSecret = "Sup3rSecretUrlValue";
  const tokenSecret = "TopSecretTokenValue123";
  const input = [
    `fatal: unable to access 'https://helper:${urlSecret}@example.com/repo.git/'`,
    `Authorization: Bearer ${tokenSecret}`,
    `?access_token=${tokenSecret}&x=1`,
  ].join("\n");
  expect(input).toContain(urlSecret);
  expect(input).toContain(tokenSecret);
  const redacted = redactDiagnostics(input);
  expect(redacted).not.toContain(urlSecret);
  expect(redacted).not.toContain(tokenSecret);
  expect(redacted).toContain("***");
  expect(Buffer.byteLength(redacted)).toBeLessThanOrEqual(16 * 1024);

  const fakeGit = join(dataRoot, "leaky-git.sh");
  await fs.writeFile(
    fakeGit,
    `#!/bin/sh\nprintf 'fatal: https://helper:${urlSecret}@example.com/repo token=${tokenSecret}\\n' >&2\nexit 1\n`,
    { mode: 0o755 },
  );
  const jobs = makeJobs({ transport: fixtureTransport("/nonexistent") });
  (jobs as unknown as { gitBin: string }).gitBin = fakeGit;
  await jobs.init();
  const started = await jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "leaky",
    url: "https://fixture.invalid/repo.git",
  });
  const failed = await waitFor(jobs, started.id, ["failed"]);
  expect(failed.detail).not.toContain(urlSecret);
  expect(failed.detail).not.toContain(tokenSecret);
  const persisted = await fs.readFile(
    join(dataRoot, "state", "clone-jobs.json"),
    "utf8",
  );
  expect(persisted).not.toContain(urlSecret);
  expect(persisted).not.toContain(tokenSecret);
});

test("startup deletes only stages with durable matching ownership", async () => {
  const jobsDir = join(dataRoot, "state");
  await fs.mkdir(jobsDir, { recursive: true });
  const interrupted: CloneJob = {
    id: "job-interrupted",
    workspaceId: WORKSPACE_ID,
    path: "unfinished",
    state: "running",
    detail: "cloning",
    repositoryId: null,
    protection: "none",
    retryable: false,
    destination: "absent",
    progress: { phase: "receiving", percent: 12 },
    url: "https://fixture.invalid/repo.git",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const mismatchJob: CloneJob = {
    ...interrupted,
    id: "job-mismatch",
    path: "mismatch",
    createdAt: new Date(Date.now() - 1000).toISOString(),
  };
  await fs.writeFile(
    join(jobsDir, "clone-jobs.json"),
    JSON.stringify({ version: 1, jobs: [interrupted, mismatchJob] }),
  );
  const owned = join(primary, ".agent-os-clone-job-interrupted");
  await fs.mkdir(owned);
  const token = "stage-token-interrupted";
  await fs.writeFile(
    join(owned, ".owner"),
    JSON.stringify({
      jobId: "job-interrupted",
      token,
      workspaceId: WORKSPACE_ID,
      root: primary,
      destRel: "unfinished",
      createdAt: new Date().toISOString(),
    }),
  );

  const mismatched = join(primary, ".agent-os-clone-job-mismatch");
  await fs.mkdir(mismatched);
  await fs.writeFile(
    join(mismatched, ".owner"),
    JSON.stringify({
      jobId: "job-mismatch",
      token: "wrong-token",
      root: primary,
    }),
  );
  await fs.writeFile(join(mismatched, "keep.txt"), "ambiguous owner");

  // A marker alone is workspace-controlled content, not proof of app ownership.
  const unowned = join(primary, ".agent-os-clone-unknown");
  await fs.mkdir(unowned);
  await fs.writeFile(
    join(unowned, ".owner"),
    JSON.stringify({ jobId: "not-a-real-job", root: primary }),
  );
  await fs.writeFile(join(unowned, "keep.txt"), "not proven owned");

  // Durable ownership without a durable job is also not enough.
  const ghost = join(primary, ".agent-os-clone-job-ghost");
  await fs.mkdir(ghost);
  await fs.writeFile(
    join(ghost, ".owner"),
    JSON.stringify({ jobId: "job-ghost", token: "ghost-token", root: primary }),
  );
  await fs.writeFile(join(ghost, "keep.txt"), "no durable job");

  await fs.writeFile(
    join(jobsDir, "clone-stages.json"),
    JSON.stringify({
      version: 1,
      stages: [
        {
          jobId: "job-interrupted",
          workspaceId: WORKSPACE_ID,
          root: primary,
          stageName: ".agent-os-clone-job-interrupted",
          token,
          createdAt: new Date().toISOString(),
        },
        {
          jobId: "job-mismatch",
          workspaceId: WORKSPACE_ID,
          root: primary,
          stageName: ".agent-os-clone-job-mismatch",
          token: "expected-token",
          createdAt: new Date().toISOString(),
        },
        {
          jobId: "job-ghost",
          workspaceId: WORKSPACE_ID,
          root: primary,
          stageName: ".agent-os-clone-job-ghost",
          token: "ghost-token",
          createdAt: new Date().toISOString(),
        },
      ],
    }),
  );

  const jobs = makeJobs({ transport: fixtureTransport("/nonexistent") });
  await jobs.init();
  const recovered = await jobs.cloneJob("job-interrupted");
  expect(recovered.state).toBe("failed");
  expect(recovered.detail).toMatch(/restart/i);
  expect(recovered.retryable).toBe(false);
  await expect(fs.stat(owned)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await fs.readFile(join(mismatched, "keep.txt"), "utf8")).toBe(
    "ambiguous owner",
  );
  expect(await fs.readFile(join(unowned, "keep.txt"), "utf8")).toBe(
    "not proven owned",
  );
  expect(await fs.readFile(join(ghost, "keep.txt"), "utf8")).toBe(
    "no durable job",
  );
});

test("HTTP exposes repository registration and clone job lifecycle", async () => {
  const local = join(dataRoot, "remote-http");
  await fixtureRemote(local);
  const existing = join(primary, "existing");
  await nativeRepository(existing);
  seedReviewedPolicySync(dataRoot);
  const app = createApp(dataRoot, {
    workspaceRoot: primary,
    cloneJobsOptions: {
      env: testEnv(),
      transport: fixtureTransport(local),
      timeoutMs: 15_000,
      killGraceMs: 200,
    },
  });
  apiServer = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => apiServer!.once("listening", resolve));
  const base = `http://127.0.0.1:${(apiServer.address() as { port: number }).port}`;
  const call = async (path: string, method = "GET", body?: unknown) => {
    const response = await fetch(base + "/api" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      data: text ? JSON.parse(text) : null,
    };
  };

  const registered = await call(
    `/workspaces/${WORKSPACE_ID}/repositories`,
    "POST",
    { path: "existing" },
  );
  expect(registered.status).toBe(201);
  expect(registered.data).toMatchObject({
    path: "existing",
    protected: true,
  });
  expect(
    (await call(`/workspaces/${WORKSPACE_ID}/repositories`)).data,
  ).toHaveLength(1);

  const unsafe = await call(`/workspaces/${WORKSPACE_ID}/clones`, "POST", {
    path: "unsafe",
    url: "file:///tmp/repo",
  });
  expect(unsafe.status).toBe(400);

  const started = await call(`/workspaces/${WORKSPACE_ID}/clones`, "POST", {
    path: "http-clone",
    url: "https://fixture.invalid/repo.git",
  });
  expect(started.status).toBe(202);
  expect(started.data.state).toBe("queued");
  let job = started.data as CloneJob;
  const deadline = Date.now() + 10_000;
  while (
    job.state !== "ready" &&
    job.state !== "failed" &&
    Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    job = (await call(`/clones/${job.id}`)).data as CloneJob;
  }
  expect(job.state).toBe("ready");
  expect(job.protection).toBe("protected");
  expect(
    (await call(`/workspaces/${WORKSPACE_ID}/repositories`)).data.some(
      (entry: { path: string }) => entry.path === "http-clone",
    ),
  ).toBe(true);
  expect((await call(`/clones/${job.id}/cancel`, "POST", {})).status).toBe(409);
});

test("stage creation collision never deletes an existing unowned path", async () => {
  const outside = join(dataRoot, "outside-stage-target");
  await fs.mkdir(outside, { recursive: true });
  await fs.writeFile(join(outside, "keep.txt"), "outside bytes");
  const jobs = makeJobs({ transport: fixtureTransport("/nonexistent") });
  const originalCreateStage = (
    jobs as unknown as {
      createStage: (...args: any[]) => Promise<string>;
    }
  ).createStage.bind(jobs);
  let variant: "directory" | "symlink" = "directory";
  (
    jobs as unknown as { createStage: (...args: any[]) => Promise<string> }
  ).createStage = async (...args: any[]) => {
    const job = args[0] as { dto: { id: string } };
    const stage = join(primary, `.agent-os-clone-${job.dto.id}`);
    if (variant === "directory") {
      await fs.mkdir(stage);
      await fs.writeFile(join(stage, "keep.txt"), "unowned stage bytes");
    } else {
      await fs.symlink(outside, stage);
    }
    return originalCreateStage(...args);
  };
  await jobs.init();

  const first = await jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "collision-directory",
    url: "https://fixture.invalid/repo.git",
  });
  expect((await waitFor(jobs, first.id, ["failed"])).state).toBe("failed");
  const firstStage = join(primary, `.agent-os-clone-${first.id}`);
  expect(await fs.readFile(join(firstStage, "keep.txt"), "utf8")).toBe(
    "unowned stage bytes",
  );

  variant = "symlink";
  const second = await jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "collision-symlink",
    url: "https://fixture.invalid/repo.git",
  });
  expect((await waitFor(jobs, second.id, ["failed"])).state).toBe("failed");
  const secondStage = join(primary, `.agent-os-clone-${second.id}`);
  expect((await fs.lstat(secondStage)).isSymbolicLink()).toBe(true);
  expect(await fs.readFile(join(outside, "keep.txt"), "utf8")).toBe(
    "outside bytes",
  );
});

test("stop drains start operations admitted before destination validation", async () => {
  const jobs = makeJobs({ transport: fixtureTransport("/nonexistent") });
  await jobs.init();
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const validating = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const originalInspect = (
    jobs as unknown as {
      inspectDestination: (...args: any[]) => Promise<unknown>;
    }
  ).inspectDestination.bind(jobs);
  (
    jobs as unknown as {
      inspectDestination: (...args: any[]) => Promise<unknown>;
    }
  ).inspectDestination = async (...args: any[]) => {
    entered();
    await gate;
    return originalInspect(...args);
  };

  const starting = jobs
    .startClone({
      workspaceId: WORKSPACE_ID,
      path: "stop-start-validation",
      url: "https://fixture.invalid/repo.git",
    })
    .then(() => ({ ok: true, status: 0 }))
    .catch((error: { status?: number }) => ({
      ok: false,
      status: error.status ?? 0,
    }));
  await validating;
  const stopping = jobs.stop();
  release();
  const result = await starting;
  await stopping;
  expect(result.ok).toBe(false);
  expect(result.status).toBe(503);
  const persisted = await fs
    .readFile(join(dataRoot, "state", "clone-jobs.json"), "utf8")
    .catch(() => "");
  expect(persisted).not.toContain("stop-start-validation");
  expect(
    (await fs.readdir(primary)).some((name) =>
      name.startsWith(".agent-os-clone-"),
    ),
  ).toBe(false);
});

test("stop drains retry operations admitted before visibility validation", async () => {
  const local = join(dataRoot, "remote-retry-stop");
  await fixtureRemote(local);
  const checkpoint = history.checkpoint.bind(history);
  let calls = 0;
  (history as unknown as { checkpoint: typeof history.checkpoint }).checkpoint =
    async (...args: Parameters<History["checkpoint"]>) => {
      calls += 1;
      if (calls === 2)
        throw new HistoryError(
          "STORE_WRITE_FAILED",
          "injected post-checkpoint failure",
        );
      return checkpoint(...args);
    };
  const jobs = makeJobs({ transport: fixtureTransport(local) });
  await jobs.init();
  try {
    const started = await jobs.startClone({
      workspaceId: WORKSPACE_ID,
      path: "stop-retry-validation",
      url: "https://fixture.invalid/repo.git",
    });
    expect((await waitFor(jobs, started.id, ["failed"])).state).toBe("failed");
  } finally {
    (
      history as unknown as { checkpoint: typeof history.checkpoint }
    ).checkpoint = checkpoint;
  }

  let reconcileCalls = 0;
  const originalReconcile = recovery.reconcileMutations.bind(recovery);
  (
    recovery as unknown as {
      reconcileMutations: typeof recovery.reconcileMutations;
    }
  ).reconcileMutations = async (
    ...args: Parameters<Recovery["reconcileMutations"]>
  ) => {
    reconcileCalls += 1;
    return originalReconcile(...args);
  };

  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const validating = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const originalVisible = (
    jobs as unknown as {
      assertVisibleRepository: (...args: any[]) => Promise<void>;
    }
  ).assertVisibleRepository.bind(jobs);
  let first = true;
  (
    jobs as unknown as {
      assertVisibleRepository: (...args: any[]) => Promise<void>;
    }
  ).assertVisibleRepository = async (...args: any[]) => {
    if (first) {
      first = false;
      entered();
      await gate;
    }
    return originalVisible(...args);
  };

  const jobId = (await jobs.listJobs(WORKSPACE_ID))[0].id;
  const retrying = jobs
    .retryClone(jobId)
    .then(() => ({ ok: true, status: 0 }))
    .catch((error: { status?: number }) => ({
      ok: false,
      status: error.status ?? 0,
    }));
  await validating;
  await expect(jobs.retryClone(jobId)).rejects.toMatchObject({ status: 409 });
  const stopping = jobs.stop();
  release();
  const result = await retrying;
  await stopping;
  expect(result.ok).toBe(false);
  expect(result.status).toBe(503);
  expect(reconcileCalls).toBe(0);
});

test("stop cancels jobs that are between phases before any spawn", async () => {
  const marker = join(dataRoot, "spawn-after-stop");
  const fakeGit = join(dataRoot, "fake-git.sh");
  await fs.writeFile(fakeGit, `#!/bin/sh\ntouch ${JSON.stringify(marker)}\n`, {
    mode: 0o755,
  });
  const jobs = makeJobs({ transport: fixtureTransport("/nonexistent") });
  (jobs as unknown as { gitBin: string }).gitBin = fakeGit;
  await jobs.init();
  const originalPersist = (
    jobs as unknown as { persist: () => Promise<void> }
  ).persist.bind(jobs);
  let releasePersist!: () => void;
  let persistEntered!: () => void;
  const gate = new Promise<void>((resolve) => {
    releasePersist = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    persistEntered = resolve;
  });
  let first = true;
  (jobs as unknown as { persist: () => Promise<void> }).persist = async () => {
    if (first) {
      first = false;
      persistEntered();
      await gate;
    }
    return originalPersist();
  };

  const starting = jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "stopped-before-stage",
    url: "https://fixture.invalid/repo.git",
  });
  await entered;
  const stopping = jobs.stop();
  releasePersist();
  const queued = await starting;
  await stopping;
  const final = await jobs.cloneJob(queued.id);
  expect(final.state).toBe("cancelled");
  expect(final.destination).toBe("absent");
  await new Promise((resolve) => setTimeout(resolve, 100));
  await expect(fs.stat(marker)).rejects.toMatchObject({ code: "ENOENT" });
  expect(
    (await fs.readdir(primary)).some((name) =>
      name.startsWith(".agent-os-clone-"),
    ),
  ).toBe(false);
});

test("stop drains an execution whose DTO is already terminal", async () => {
  const jobs = makeJobs({ transport: fixtureTransport("/nonexistent") });
  await jobs.init();
  const internal = jobs as unknown as {
    persist: () => Promise<void>;
    createStage: (...args: unknown[]) => Promise<string>;
    reserved: Set<string>;
  };
  const originalPersist = internal.persist.bind(jobs);
  const originalCreateStage = internal.createStage;
  let release!: () => void;
  let finalEntered!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const finalPersist = new Promise<void>((resolve) => {
    finalEntered = resolve;
  });
  let persists = 0;
  internal.persist = async () => {
    persists += 1;
    if (persists === 3) {
      finalEntered();
      await gate;
    }
    return originalPersist();
  };
  try {
    // Call 1 persists the queued job, call 2 the running job; the injected
    // stage failure then publishes `failed` and blocks inside call 3.
    internal.createStage = async () => {
      throw new Error("injected stage IO failure");
    };
    const started = await jobs.startClone({
      workspaceId: WORKSPACE_ID,
      path: "stop-terminal-execution",
      url: "https://fixture.invalid/repo.git",
    });
    await finalPersist;
    const failed = await jobs.cloneJob(started.id);
    expect(failed.state).toBe("failed");
    expect(internal.reserved.size).toBe(1);

    let settled = false;
    const stopping = jobs.stop().then(() => {
      settled = true;
    });
    // The terminal DTO state must not let stop return while the run is still
    // blocked inside its final persistence.
    for (let tick = 0; tick < 5; tick += 1)
      await new Promise((resolve) => setTimeout(resolve, 10));
    expect(settled).toBe(false);
    expect(internal.reserved.size).toBe(1);

    release();
    let guard: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        stopping,
        new Promise<never>((_, reject) => {
          guard = setTimeout(
            () => reject(new Error("stop deadlocked draining a terminal job")),
            5_000,
          );
        }),
      ]);
    } finally {
      if (guard) clearTimeout(guard);
    }
    const persistsAtReturn = persists;
    expect(persistsAtReturn).toBe(3);
    expect(internal.reserved.size).toBe(0);
    // Nothing may still write state or hold the reservation after stop
    // returned.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(persists).toBe(persistsAtReturn);
    expect(internal.reserved.size).toBe(0);
  } finally {
    release();
    internal.createStage = originalCreateStage;
    internal.persist = originalPersist;
  }
});

test("a rejected cancellation persist still settles job completion", async () => {
  const jobs = makeJobs({ transport: fixtureTransport("/nonexistent") });
  await jobs.init();
  const internal = jobs as unknown as {
    persist: () => Promise<void>;
    reserved: Set<string>;
    jobs: Map<string, unknown>;
  };
  const originalPersist = internal.persist.bind(jobs);
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queuedPersist = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let persists = 0;
  internal.persist = async () => {
    persists += 1;
    // Call 1 persists the queued job and is held open so the stop begins
    // while the start is still inside its admission. Call 2 is the
    // cancellation-state write taken when the start resumes.
    if (persists === 1) {
      entered();
      await gate;
      return originalPersist();
    }
    throw new Error("injected shutdown persist IO failure");
  };
  let stopSettled = false;
  try {
    const starting = jobs
      .startClone({
        workspaceId: WORKSPACE_ID,
        path: "rejected-cancel-persist",
        url: "https://fixture.invalid/repo.git",
      })
      .then(
        () => ({ ok: true as const, error: "" }),
        (error: Error) => ({ ok: false as const, error: error.message }),
      );
    await queuedPersist;

    const stopping = jobs.stop().then(() => {
      stopSettled = true;
    });
    release();

    const result = await starting;
    expect(result.ok).toBe(false);
    expect(result.error).toBe("injected shutdown persist IO failure");

    // The start installed a completion promise but no run() was launched, so
    // stop() must still return: an orphaned promise would hang it forever.
    // The guard is shorter than the default test timeout so the failure is
    // reported here, with teardown still running.
    let guard: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        stopping,
        new Promise<never>((_, reject) => {
          guard = setTimeout(
            () =>
              reject(
                new Error("stop deadlocked on an orphaned completion promise"),
              ),
            2_000,
          );
        }),
      ]);
    } finally {
      if (guard) clearTimeout(guard);
    }
    expect(stopSettled).toBe(true);
    expect(persists).toBe(2);
    expect(internal.reserved.size).toBe(0);
    const [job] = await jobs.listJobs(WORKSPACE_ID);
    expect(job.state).toBe("cancelled");
    expect(job.destination).toBe("absent");

    // No reservation, write or stage cleanup may still happen afterwards.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(persists).toBe(2);
    expect(internal.reserved.size).toBe(0);
    expect(
      (await fs.readdir(primary)).some((name: string) =>
        name.startsWith(".agent-os-clone-"),
      ),
    ).toBe(false);
  } finally {
    release();
    internal.persist = originalPersist;
    if (!stopSettled) {
      // Failing-state teardown only: an orphaned completion promise must not
      // make the per-file afterEach stop hang and cascade into later tests.
      internal.jobs.clear();
      internal.reserved.clear();
    }
  }
});

test("bounds newline-free child output and stays cancellable", async () => {
  const marker = join(dataRoot, "late-huge-output");
  const fakeGit = join(dataRoot, "noisy-git.sh");
  await fs.writeFile(
    fakeGit,
    `#!/bin/sh\nhead -c 20000 /dev/zero | tr '\\0' x >&2\nsleep 1\ntouch ${JSON.stringify(marker)}\n`,
    { mode: 0o755 },
  );
  const jobs = makeJobs({ transport: fixtureTransport("/nonexistent") });
  (jobs as unknown as { gitBin: string }).gitBin = fakeGit;
  await jobs.init();
  const started = await jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "noisy",
    url: "https://fixture.invalid/repo.git",
  });
  await waitFor(jobs, started.id, ["running"]);
  await new Promise((resolve) => setTimeout(resolve, 150));
  const cancelled = await jobs.cancelClone(started.id);
  expect(cancelled.state).toBe("cancelled");
  expect(Buffer.byteLength(cancelled.detail)).toBeLessThanOrEqual(600);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await expect(fs.stat(marker)).rejects.toMatchObject({ code: "ENOENT" });
});

test("timeout terminates the clone process group and cleans its stage", async () => {
  const fakeGit = join(dataRoot, "slow-git.sh");
  const marker = join(dataRoot, "late-timeout-write");
  await fs.writeFile(
    fakeGit,
    `#!/bin/sh\nsleep 1\ntouch ${JSON.stringify(marker)}\n`,
    { mode: 0o755 },
  );
  const jobs = makeJobs({
    transport: fixtureTransport("/nonexistent"),
    timeoutMs: 100,
    killGraceMs: 100,
  });
  (jobs as unknown as { gitBin: string }).gitBin = fakeGit;
  await jobs.init();
  const started = await jobs.startClone({
    workspaceId: WORKSPACE_ID,
    path: "timeout-repo",
    url: "https://fixture.invalid/repo.git",
  });
  const failed = await waitFor(jobs, started.id, ["failed"]);
  expect(failed.detail).toMatch(/timed out/i);
  expect(failed.destination).toBe("absent");
  await new Promise((resolve) => setTimeout(resolve, 1300));
  await expect(fs.stat(marker)).rejects.toMatchObject({ code: "ENOENT" });
  expect(
    (await fs.readdir(primary)).some((name) =>
      name.startsWith(".agent-os-clone-"),
    ),
  ).toBe(false);
});
