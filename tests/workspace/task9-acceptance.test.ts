import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import type { Server } from "node:http";
import { createHash } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../../domain/app.js";

/**
 * Task 9 — integrated safety acceptance on real HTTP.
 *
 * Every mutation reaches the app through its own routes and real Express
 * server on a random loopback port. Filesystem fixtures are disposable and
 * rooted under the runtime scratch directory. These tests deliberately cover
 * the seams that the existing service-level suites do not: the full
 * edit → checkpoint → external edit → preview → stale refusal → refresh →
 * restore chain, a process restart between preview and apply, a storage-full
 * checkpoint at the HTTP boundary, and the review gate in front of every
 * effect.
 */

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WS = "x-canonical";

let dataRoot: string;
let primary: string;
let server: Server | null = null;
let app: ReturnType<typeof createApp>;
let base: string;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  dataRoot = await mkdtemp(join(SCRATCH, "agent-os-task9-"));
  primary = join(dataRoot, "workspace");
  await mkdir(primary, { recursive: true });
  seedReviewedPolicySync(dataRoot);
  await startApp();
});

afterEach(async () => {
  await stopApp();
  if (dataRoot)
    await rm(dataRoot, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
});

async function startApp(): Promise<void> {
  app = createApp(dataRoot, { workspaceRoot: primary });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server!.once("listening", resolve));
  await (app.locals as { ready: Promise<unknown> }).ready;
  base = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
}

async function stopApp(): Promise<void> {
  if (!server) return;
  const closing = server;
  server = null;
  await new Promise<void>((resolve, reject) =>
    closing.close((error) => (error ? reject(error) : resolve())),
  );
  await (app.locals.history as { stop(): Promise<void> }).stop();
}

async function call(path: string, method = "GET", body?: unknown) {
  const response = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    data: text ? (JSON.parse(text) as any) : null,
  };
}

async function snapshots(): Promise<{ id: string; cause: string }[]> {
  const listed = await call(`/workspaces/${WS}/snapshots`);
  expect(listed.status).toBe(200);
  return listed.data;
}

/** Hash every path and byte under a directory, including native `.git`. */
async function digestDirectory(root: string): Promise<string> {
  const hash = createHash("sha256");
  const walk = async (directory: string, prefix: string): Promise<void> => {
    const entries = (await readdir(directory, { withFileTypes: true })).sort(
      (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      hash.update(`${relative}\0`);
      if (entry.isDirectory()) {
        hash.update("D\0");
        await walk(join(directory, entry.name), relative);
      } else {
        const bytes = await readFile(join(directory, entry.name));
        hash.update(`F\0${bytes.length}\0`);
        hash.update(bytes);
      }
    }
  };
  await walk(root, "");
  return hash.digest("hex");
}

test("a real-HTTP edit, stale refusal and refreshed restore keep exact bytes and leave Git metadata, tasks, grants and cursors untouched", async () => {
  // A nested repository, a `.git` file pointer, an empty directory and a
  // symlink pointing outside the workspace all coexist with captured files.
  await mkdir(join(primary, "repo", ".git", "refs"), { recursive: true });
  await writeFile(
    join(primary, "repo", ".git", "HEAD"),
    "ref: refs/heads/main\n",
  );
  await writeFile(join(primary, "repo", ".git", "index"), "native-index-bytes");
  await writeFile(
    join(primary, "repo", ".git", "config"),
    "[core]\n\trepositoryformatversion = 0\n",
  );
  await writeFile(join(primary, "repo", "tracked.txt"), "tracked v1\n");
  await mkdir(join(primary, "pointer"), { recursive: true });
  await writeFile(
    join(primary, "pointer", ".git"),
    "gitdir: ../elsewhere.git\n",
  );
  await writeFile(join(primary, "pointer", "work.txt"), "pointer work\n");
  await mkdir(join(primary, "Empty"), { recursive: true });
  await mkdir(join(dataRoot, "outside"), { recursive: true });
  await writeFile(join(dataRoot, "outside", "secret.txt"), "outside secret");
  await symlink(join(dataRoot, "outside"), join(primary, "linked"));

  const gitBefore = await digestDirectory(join(primary, "repo", ".git"));
  const pointerBefore = await readFile(join(primary, "pointer", ".git"));

  // Application state that a file restore must never rewrite.
  const task = await call("/tasks", "POST", { title: "Keep this task" });
  expect(task.status).toBe(201);
  const grant = await call("/grants", "POST", {
    principal: "agent:test:default",
    scope: { workspaceId: WS, globs: ["Notes/**"] },
    verbs: ["write"],
  });
  expect(grant.status).toBe(201);
  const ingestPath = join(dataRoot, "state", "ingest.json");
  const ingestBytes = Buffer.from(
    JSON.stringify(
      {
        version: 1,
        sources: {},
        sessions: { "codex:s1": { syncedThrough: "2026-01-01T00:00:00.000Z" } },
      },
      null,
      2,
    ) + "\n",
  );
  await writeFile(ingestPath, ingestBytes);

  // Authenticated create + edit through the real note API; each mutation is
  // checkpointed automatically by the owning service.
  const original = "\uFEFF# Live\r\nfirst\r\nno trailing newline";
  const created = await call("/files", "POST", {
    path: "Notes/live.md",
    content: original,
  });
  expect(created.status).toBe(201);
  const savedContent = "# Live v2\r\nsecond\r\nlast line without newline";
  const saved = await call("/file", "PUT", {
    path: "Notes/live.md",
    revision: created.data.revision,
    content: savedContent,
  });
  expect(saved.status).toBe(200);
  const target = Buffer.from(savedContent, "utf8");
  const targetSnapshot = (await snapshots()).find(
    (snapshot) => snapshot.cause === "file:save",
  );
  expect(targetSnapshot).toBeTruthy();

  // Remove a captured empty directory so restore has to recreate it.
  await rm(join(primary, "Empty"), { recursive: true });

  // External writer changes the file after the checkpoint.
  await writeFile(join(primary, "Notes", "live.md"), "external edit one\n");
  const first = await call(`/workspaces/${WS}/restore-preview`, "POST", {
    snapshotId: targetSnapshot!.id,
  });
  expect(first.status).toBe(200);
  expect(first.data.changes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: "Notes/live.md",
        action: "change",
        kind: "text",
      }),
      expect.objectContaining({
        path: "Empty",
        action: "add",
        kind: "directory",
      }),
    ]),
  );
  expect(first.data.warnings.join(" ")).toMatch(
    /tasks, projects, grants, ingestion cursors/i,
  );

  // A second external edit between preview and apply makes the preview stale.
  await writeFile(join(primary, "Notes", "live.md"), "external edit two\n");
  const snapshotsBeforeStale = (await snapshots()).length;
  const stale = await call(`/workspaces/${WS}/restore`, "POST", {
    token: first.data.token,
    confirmWorkspace: true,
  });
  expect(stale.status).toBe(409);
  expect(await readFile(join(primary, "Notes", "live.md"), "utf8")).toBe(
    "external edit two\n",
  );
  expect((await snapshots()).length).toBe(snapshotsBeforeStale);

  // Refresh the preview and apply it under explicit confirmation.
  const refreshed = await call(`/workspaces/${WS}/restore-preview`, "POST", {
    snapshotId: targetSnapshot!.id,
  });
  expect(refreshed.status).toBe(200);
  const applied = await call(`/workspaces/${WS}/restore`, "POST", {
    token: refreshed.data.token,
    confirmWorkspace: true,
  });
  expect(applied.status).toBe(200);
  expect(applied.data.cause).toBe("restore");

  // Exact bytes, recreated directory, untouched symlink and outside target.
  expect(
    (await readFile(join(primary, "Notes", "live.md"))).equals(target),
  ).toBe(true);
  expect((await stat(join(primary, "Empty"))).isDirectory()).toBe(true);
  expect((await lstat(join(primary, "linked"))).isSymbolicLink()).toBe(true);
  expect(await readFile(join(dataRoot, "outside", "secret.txt"), "utf8")).toBe(
    "outside secret",
  );

  // Native Git metadata is byte-identical, including the `.git` file pointer.
  expect(await digestDirectory(join(primary, "repo", ".git"))).toBe(gitBefore);
  expect(await readFile(join(primary, "repo", ".git", "index"), "utf8")).toBe(
    "native-index-bytes",
  );
  expect(
    (await readFile(join(primary, "pointer", ".git"))).equals(pointerBefore),
  ).toBe(true);
  expect(await readFile(join(primary, "repo", "tracked.txt"), "utf8")).toBe(
    "tracked v1\n",
  );

  // Application state: the task, the grant and the ingestion cursor are intact.
  expect((await call("/tasks")).data).toEqual([
    expect.objectContaining({ id: task.data.id, title: "Keep this task" }),
  ]);
  expect((await call("/grants")).data).toEqual([
    expect.objectContaining({
      id: grant.data.id,
      principal: "agent:test:default",
    }),
  ]);
  expect((await readFile(ingestPath)).equals(ingestBytes)).toBe(true);

  // The restore itself became the newest checkpoint, and its bytes are exact.
  const latest = (await snapshots())[0];
  expect(latest.cause).toBe("restore");
  const fromSnapshot = await fetch(
    `${base}/api/workspaces/${WS}/snapshots/${latest.id}/file?path=Notes%2Flive.md`,
  );
  expect(fromSnapshot.status).toBe(200);
  expect(Buffer.from(await fromSnapshot.arrayBuffer()).equals(target)).toBe(
    true,
  );
});

test("CRLF/BOM, binary and executable bytes round-trip through a real-HTTP restore", async () => {
  const bom = Buffer.from("\uFEFF# BOM\r\ntwo\r\n", "utf8");
  const createdNote = await call("/files", "POST", {
    path: "Notes/bom.md",
    content: bom.toString("utf8"),
  });
  expect(createdNote.status).toBe(201);

  const binary = Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0x0d, 0x0a, 0x00]);
  const createdBinary = await call(`/workspaces/${WS}/files`, "POST", {
    path: "Assets/pixel.bin",
    encoding: "base64",
    content: binary.toString("base64"),
  });
  expect(createdBinary.status).toBe(201);

  const script = Buffer.from("#!/bin/sh\r\necho one\r\n", "utf8");
  const createdScript = await call(`/workspaces/${WS}/files`, "POST", {
    path: "Tools/run.sh",
    content: script.toString("utf8"),
  });
  expect(createdScript.status).toBe(201);
  await chmod(join(primary, "Tools", "run.sh"), 0o755);

  const snapshot = await call(`/workspaces/${WS}/snapshots`, "POST", {
    cause: "fixture",
    actor: "tester",
  });
  expect(snapshot.status).toBe(201);

  // External writer corrupts every captured shape, including the mode.
  await writeFile(join(primary, "Notes", "bom.md"), "changed\n");
  await writeFile(join(primary, "Assets", "pixel.bin"), Buffer.from([9, 9, 9]));
  await writeFile(
    join(primary, "Tools", "run.sh"),
    "#!/bin/sh\necho changed\n",
  );
  await chmod(join(primary, "Tools", "run.sh"), 0o644);

  const preview = await call(`/workspaces/${WS}/restore-preview`, "POST", {
    snapshotId: snapshot.data.id,
  });
  expect(preview.status).toBe(200);
  const applied = await call(`/workspaces/${WS}/restore`, "POST", {
    token: preview.data.token,
    confirmWorkspace: true,
  });
  expect(applied.status).toBe(200);

  expect((await readFile(join(primary, "Notes", "bom.md"))).equals(bom)).toBe(
    true,
  );
  expect(
    (await readFile(join(primary, "Assets", "pixel.bin"))).equals(binary),
  ).toBe(true);
  expect(
    (await readFile(join(primary, "Tools", "run.sh"))).equals(script),
  ).toBe(true);
  expect((await stat(join(primary, "Tools", "run.sh"))).mode & 0o777).toBe(
    0o755,
  );

  // Prototype-like API inputs stay refused and create nothing on disk.
  const protoNote = await call("/files", "POST", {
    path: "Notes/__proto__/escape.md",
    content: "x",
  });
  expect(protoNote.status).toBe(400);
  await expect(stat(join(primary, "Notes", "__proto__"))).rejects.toMatchObject(
    {
      code: "ENOENT",
    },
  );
  const protoFile = await call(`/workspaces/${WS}/files`, "POST", {
    path: "constructor",
    content: "x",
  });
  expect(protoFile.status).toBe(400);
  await expect(stat(join(primary, "constructor"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

test("a restart between preview and apply refuses the old token and touches no files", async () => {
  await writeFile(join(primary, "restart.md"), "before\n");
  const snapshot = await call(`/workspaces/${WS}/snapshots`, "POST", {
    cause: "fixture",
    actor: "tester",
  });
  expect(snapshot.status).toBe(201);
  await writeFile(join(primary, "restart.md"), "after external\n");
  const preview = await call(`/workspaces/${WS}/restore-preview`, "POST", {
    snapshotId: snapshot.data.id,
  });
  expect(preview.status).toBe(200);

  // A real process-shaped restart: the HTTP server and scanners stop and a
  // fresh app instance opens the same durable data root.
  await stopApp();
  await startApp();

  const applied = await call(`/workspaces/${WS}/restore`, "POST", {
    token: preview.data.token,
    confirmWorkspace: true,
  });
  expect(applied.status).toBe(409);
  expect(await readFile(join(primary, "restart.md"), "utf8")).toBe(
    "after external\n",
  );
  const status = await call(`/workspaces/${WS}/recovery`);
  expect(status.status).toBe(200);
  expect(status.data.recoveryRequired).toBe(false);
  expect(status.data.pending).toBe(0);
  const causes = (await snapshots()).map((entry) => entry.cause);
  expect(causes).not.toContain("restore");
});

test("a full history store refuses a protected write with 503 and never claims success", async () => {
  const created = await call("/files", "POST", {
    path: "Notes/full.md",
    content: "before\n",
  });
  expect(created.status).toBe(201);
  const manifestsDir = join(dataRoot, "history", "manifests", WS);
  await stat(manifestsDir);
  await chmod(manifestsDir, 0o500);
  try {
    // Drift the workspace so the pre-change checkpoint has something to
    // capture: a save coalesces with the latest snapshot when nothing moved,
    // and an unwritable manifest only refuses a real capture.
    await writeFile(join(primary, "Notes", "drift.md"), "drift\n");
    const refused = await call("/file", "PUT", {
      path: "Notes/full.md",
      revision: created.data.revision,
      content: "after\n",
    });
    expect(refused.status).toBe(503);
    expect(String(refused.data.error)).toContain(
      "pre-change checkpoint failed",
    );
    expect(await readFile(join(primary, "Notes", "full.md"), "utf8")).toBe(
      "before\n",
    );
    // Safe reads keep working while writes are refused.
    expect((await call("/file?path=Notes%2Ffull.md")).data.content).toBe(
      "before\n",
    );
  } finally {
    await chmod(manifestsDir, 0o700);
  }

  const saved = await call("/file", "PUT", {
    path: "Notes/full.md",
    revision: created.data.revision,
    content: "after\n",
  });
  expect(saved.status).toBe(200);
  expect(await readFile(join(primary, "Notes", "full.md"), "utf8")).toBe(
    "after\n",
  );
  const causes = (await snapshots()).map((entry) => entry.cause);
  expect(causes).toContain("pre:file:save");
  expect(causes).toContain("file:save");
});

test("no protected write, checkpoint or restore is admitted before review", async () => {
  const created = await call("/files", "POST", {
    path: "Notes/gate.md",
    content: "before\n",
  });
  expect(created.status).toBe(201);
  const target = (await snapshots()).find(
    (snapshot) => snapshot.cause === "file:create",
  );
  expect(target).toBeTruthy();

  const revoked = await call(`/workspaces/${WS}/recovery/policy`, "PUT", {
    includes: [],
    acknowledge: false,
  });
  expect(revoked.status).toBe(200);
  expect(revoked.data.reviewed).toBe(false);

  const refusedCreate = await call("/files", "POST", {
    path: "Notes/new.md",
    content: "nope",
  });
  expect(refusedCreate.status).toBe(409);
  expect(refusedCreate.data.code).toBe("policy-review-required");
  await expect(stat(join(primary, "Notes", "new.md"))).rejects.toMatchObject({
    code: "ENOENT",
  });

  const refusedSave = await call("/file", "PUT", {
    path: "Notes/gate.md",
    revision: created.data.revision,
    content: "after\n",
  });
  expect(refusedSave.status).toBe(409);
  expect(refusedSave.data.code).toBe("policy-review-required");
  expect(await readFile(join(primary, "Notes", "gate.md"), "utf8")).toBe(
    "before\n",
  );

  const refusedSnapshot = await call(`/workspaces/${WS}/snapshots`, "POST", {
    cause: "manual",
    actor: "tester",
  });
  expect(refusedSnapshot.status).toBe(409);
  expect(refusedSnapshot.data.code).toBe("policy-review-required");

  // Inspection remains available, but the apply is refused before any effect.
  await writeFile(join(primary, "Notes", "gate.md"), "external\n");
  const preview = await call(`/workspaces/${WS}/restore-preview`, "POST", {
    snapshotId: target!.id,
  });
  expect(preview.status).toBe(200);
  const refusedRestore = await call(`/workspaces/${WS}/restore`, "POST", {
    token: preview.data.token,
    confirmWorkspace: true,
  });
  expect(refusedRestore.status).toBe(409);
  expect(refusedRestore.data.code).toBe("policy-review-required");
  expect(await readFile(join(primary, "Notes", "gate.md"), "utf8")).toBe(
    "external\n",
  );

  const reReviewed = await call(`/workspaces/${WS}/recovery/policy`, "PUT", {
    includes: [],
    acknowledge: true,
  });
  expect(reReviewed.status).toBe(200);
  const current = await call("/file?path=Notes%2Fgate.md");
  expect(current.data.content).toBe("external\n");
  const saved = await call("/file", "PUT", {
    path: "Notes/gate.md",
    revision: current.data.revision,
    content: "after\n",
  });
  expect(saved.status).toBe(200);
});

test("a whole restore that would erase every working file of a repository is refused over HTTP", async () => {
  await writeFile(join(primary, "outside.md"), "outside\n");
  const empty = await call(`/workspaces/${WS}/snapshots`, "POST", {
    cause: "fixture",
    actor: "tester",
  });
  expect(empty.status).toBe(201);

  // A repository created after the checkpoint: restoring the snapshot would
  // otherwise delete its whole working tree.
  await mkdir(join(primary, "newrepo", ".git"), { recursive: true });
  await writeFile(
    join(primary, "newrepo", ".git", "HEAD"),
    "ref: refs/heads/main\n",
  );
  await writeFile(join(primary, "newrepo", "keep.txt"), "working tree\n");

  const preview = await call(`/workspaces/${WS}/restore-preview`, "POST", {
    snapshotId: empty.data.id,
  });
  expect(preview.status).toBe(409);
  expect(String(preview.data.error)).toContain(
    "Whole-repository removal is blocked",
  );
  expect(await readFile(join(primary, "newrepo", "keep.txt"), "utf8")).toBe(
    "working tree\n",
  );
});

test("shutdown with a pending observation produces no unhandled rejection", async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason);
  };
  process.on("unhandledRejection", onUnhandled);
  try {
    await writeFile(join(primary, "late.md"), "late\n");
    const history = app.locals.history as {
      observe(workspaceId: string): void;
      observeNow(workspaceId: string): Promise<unknown>;
      stop(): Promise<void>;
    };
    // A debounced scan plus a scan already in flight, both outliving the
    // service lifetime.
    history.observe(WS);
    const inFlight = history.observeNow(WS).catch(() => {});
    await stopApp();
    await inFlight;
    await new Promise((resolve) => setTimeout(resolve, 100));
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
  expect(unhandled).toEqual([]);
});
