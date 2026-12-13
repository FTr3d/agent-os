import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "./policy-fixture";
import type { Server } from "node:http";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../server/app.js";
import { reviewedDemoApi as createDemoApi } from "./policy-fixture";
import { reviewedDemoApi } from "./policy-fixture";
import type {
  EffectivePermission,
  NoteMetadata,
  NoteSearchResult,
  Snapshot,
  SnapshotFileMetadata,
  WorkspaceFileMetadata,
  WorkspaceLinkSettings,
} from "../shared/types.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-canonical";

let dataRoot: string;
let primary: string;
let server: Server;
let app: ReturnType<typeof createApp>;
let base: string;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  dataRoot = await mkdtemp(join(SCRATCH, "agent-os-contracts-"));
  primary = join(dataRoot, "workspace");
  await mkdir(primary, { recursive: true });
  seedReviewedPolicySync(dataRoot);
  app = createApp(dataRoot, { workspaceRoot: primary });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  await app.locals.ready;
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await rm(dataRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

async function call(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<{ status: number; data: any; headers: Headers }> {
  const response = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    data: text ? JSON.parse(text) : null,
    headers: response.headers,
  };
}

const sha = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

test("metadata probes sizes and revisions before a bounded file read", async () => {
  const bytes = Buffer.from("bounded workspace bytes\n".repeat(64));
  await writeFile(join(primary, "notes.txt"), bytes);

  const metadata = await call(
    `/workspaces/${WORKSPACE_ID}/file/meta?path=notes.txt`,
  );
  expect(metadata.status).toBe(200);
  expect(metadata.data as WorkspaceFileMetadata).toMatchObject({
    path: "notes.txt",
    kind: "text",
    size: bytes.length,
    revision: sha(bytes),
    revisionDeferred: false,
  });

  const bounded = await call(
    `/workspaces/${WORKSPACE_ID}/file?path=notes.txt&maxBytes=16`,
  );
  expect(bounded.status).toBe(413);
  expect(bounded.data).toMatchObject({
    code: "FILE_TOO_LARGE",
    size: bytes.length,
    limit: 16,
  });

  const full = await fetch(
    base + `/api/workspaces/${WORKSPACE_ID}/file?path=notes.txt`,
  );
  expect(full.status).toBe(200);
  expect(full.headers.get("x-agent-os-read-limit")).toBe(
    String(64 * 1024 * 1024),
  );
  expect(Buffer.from(await full.arrayBuffer()).equals(bytes)).toBe(true);
});

test("snapshot metadata and bounded read refuse oversized blobs before reading", async () => {
  const bytes = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]);
  await writeFile(join(primary, "raw.bin"), bytes);
  const created = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    actor: "tester",
  });
  expect(created.status).toBe(201);
  const snapshot = created.data as Snapshot;

  const metadata = await call(
    `/workspaces/${WORKSPACE_ID}/snapshots/${snapshot.id}/file/meta?path=raw.bin`,
  );
  expect(metadata.status).toBe(200);
  expect(metadata.data as SnapshotFileMetadata).toMatchObject({
    snapshotId: snapshot.id,
    path: "raw.bin",
    size: bytes.length,
    kind: "binary",
  });

  const refused = await call(
    `/workspaces/${WORKSPACE_ID}/snapshots/${snapshot.id}/file?path=raw.bin&maxBytes=4`,
  );
  expect(refused.status).toBe(413);
  expect(refused.data).toMatchObject({
    code: "SNAPSHOT_FILE_TOO_LARGE",
    size: bytes.length,
    limit: 4,
  });
});

test("note metadata and bounded note read refuse before buffering content", async () => {
  const content = "# Long note\n\n" + "text ".repeat(100);
  const created = await call("/files", "POST", {
    path: "Notes/long.md",
    content,
  });
  expect(created.status).toBe(201);
  const size = Buffer.byteLength(content);

  const metadata = await call("/note/meta?path=Notes%2Flong.md");
  expect(metadata.status).toBe(200);
  expect(metadata.data as NoteMetadata).toMatchObject({
    path: "Notes/long.md",
    size,
    mediaType: "text/markdown",
    revisionDeferred: false,
  });

  const refused = await call("/file?path=Notes%2Flong.md&maxBytes=8");
  expect(refused.status).toBe(413);
  expect(refused.data).toMatchObject({
    code: "NOTE_TOO_LARGE",
    size,
    limit: 8,
  });
});

test("search reports caps, truncation and a note-only scope", async () => {
  for (const [path, text] of [
    ["Notes/a.md", "needle one\nfiller"],
    ["Notes/b.md", "filler\nneedle two"],
    ["Notes/c.md", "needle three"],
  ] as const)
    expect((await call("/files", "POST", { path, content: text })).status).toBe(
      201,
    );

  const result = await call("/search/notes?q=needle&limit=1");
  expect(result.status).toBe(200);
  expect(result.data as NoteSearchResult).toMatchObject({
    scope: "note-contents",
    query: "needle",
    limit: 1,
    truncated: true,
    caps: {
      hits: 1,
      files: 2000,
      fileBytes: 1024 * 1024,
      totalBytes: 16 * 1024 * 1024,
    },
  });
  expect((result.data as NoteSearchResult).hits).toHaveLength(1);

  const compat = await call("/search?q=needle");
  expect(compat.status).toBe(200);
  expect(Array.isArray(compat.data)).toBe(true);
});

test("link settings report Obsidian provenance and honest defaults", async () => {
  const before = await call("/workspace/links");
  expect(before.status).toBe(200);
  expect(before.data as WorkspaceLinkSettings).toMatchObject({
    workspaceId: WORKSPACE_ID,
    source: "default",
    useMarkdownLinks: false,
    newLinkFormat: "shortest",
  });

  await mkdir(join(primary, ".obsidian"), { recursive: true });
  await writeFile(
    join(primary, ".obsidian", "app.json"),
    JSON.stringify({ useMarkdownLinks: true, newLinkFormat: "relative" }),
  );
  const after = await call(`/workspaces/${WORKSPACE_ID}/links`);
  expect(after.status).toBe(200);
  expect(after.data as WorkspaceLinkSettings).toMatchObject({
    workspaceId: WORKSPACE_ID,
    source: "obsidian",
    useMarkdownLinks: true,
    newLinkFormat: "relative",
  });
});

test("recovery status exposes usage, health and the reviewed fixture policy", async () => {
  await writeFile(join(primary, "note.md"), "# captured\n");
  const created = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    actor: "tester",
  });
  expect(created.status).toBe(201);

  const status = await call(`/workspaces/${WORKSPACE_ID}/recovery`);
  expect(status.status).toBe(200);
  expect(status.data).toMatchObject({
    workspaceId: WORKSPACE_ID,
    ok: true,
    recoveryRequired: false,
    usage: {
      workspaceId: WORKSPACE_ID,
      measured: "reachable-history",
    },
    policy: {
      workspaceId: WORKSPACE_ID,
      includes: [],
      reviewed: true,
      reviewRequired: false,
    },
    history: { ok: true, version: 1 },
  });
  expect(status.data.usage.snapshots).toBe(1);
  expect(status.data.usage.bytes).toBeGreaterThan(0);
});

test("recovery include overrides affect future capture only and reject immutable paths", async () => {
  await writeFile(join(primary, ".env"), "TOKEN=fixture\n");
  const first = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    actor: "tester",
  });
  expect(first.status).toBe(201);
  const firstSnapshot = first.data as Snapshot;
  expect(
    (
      await call(
        `/workspaces/${WORKSPACE_ID}/snapshots/${firstSnapshot.id}/file?path=.env`,
      )
    ).status,
  ).toBe(404);

  for (const bad of [
    [".git/config"],
    ["../secret"],
    ["**"],
    ["*"],
    [42],
  ])
    expect(
      (
        await call(
          `/workspaces/${WORKSPACE_ID}/recovery/policy`,
          "PUT",
          { includes: bad },
        )
      ).status,
    ).toBe(400);
  // A directory cache include is ordinary and allowed.
  const allowed = await call(
    `/workspaces/${WORKSPACE_ID}/recovery/policy`,
    "PUT",
    { includes: [".env"], acknowledge: true },
  );
  expect(allowed.status).toBe(200);
  expect(allowed.data).toMatchObject({
    includes: [".env"],
    reviewed: true,
  });
  expect(typeof allowed.data.updatedAt).toBe("string");

  const second = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    actor: "tester",
  });
  expect(second.status).toBe(201);
  const secondSnapshot = second.data as Snapshot;
  const included = await fetch(
    base +
      `/api/workspaces/${WORKSPACE_ID}/snapshots/${secondSnapshot.id}/file?path=.env`,
  );
  expect(included.status).toBe(200);
  expect(Buffer.from(await included.arrayBuffer()).toString("utf8")).toBe(
    "TOKEN=fixture\n",
  );

  // The earlier snapshot was not rewritten or purged by the policy change.
  const old = await call(
    `/workspaces/${WORKSPACE_ID}/snapshots/${firstSnapshot.id}/file/meta?path=.env`,
  );
  expect(old.status).toBe(404);
});

test("permission inspection binds and echoes the exact task and session", async () => {
  const created = await call("/grants", "POST", {
    principal: "agent:codex:default",
    scope: {
      workspaceId: WORKSPACE_ID,
      globs: [],
      notePaths: ["Notes/a.md"],
      sessionId: null,
      taskId: "task-1",
    },
    verbs: ["read"],
  });
  expect(created.status).toBe(201);

  const bound = await call(
    "/permissions?principal=agent%3Acodex%3Adefault&path=Notes%2Fa.md&verb=read&taskId=task-1&sessionId=session-1",
  );
  expect(bound.status).toBe(200);
  expect(bound.data as EffectivePermission).toMatchObject({
    workspaceId: WORKSPACE_ID,
    principal: "agent:codex:default",
    path: "Notes/a.md",
    verb: "read",
    sessionId: "session-1",
    taskId: "task-1",
    allowed: true,
  });

  const otherTask = await call(
    "/permissions?principal=agent%3Acodex%3Adefault&path=Notes%2Fa.md&verb=read&taskId=task-2",
  );
  expect(otherTask.data as EffectivePermission).toMatchObject({
    taskId: "task-2",
    allowed: false,
  });
  const unbound = await call(
    "/permissions?principal=agent%3Acodex%3Adefault&path=Notes%2Fa.md&verb=read",
  );
  expect(unbound.data as EffectivePermission).toMatchObject({
    sessionId: null,
    taskId: null,
    allowed: false,
  });
  const user = await call(
    "/permissions?principal=user&path=Notes%2Fa.md&verb=write",
  );
  expect(user.data as EffectivePermission).toMatchObject({
    workspaceId: WORKSPACE_ID,
    allowed: true,
  });

  for (const query of [
    "principal=agent%3Acodex%3Adefault&path=Notes%2Fa.md&verb=destroy",
    "principal=%3Cscript%3E&path=Notes%2Fa.md&verb=read",
    "principal=agent%3Acodex%3Adefault&path=..%2Fescape&verb=read",
    "principal=agent%3Acodex%3Adefault&path=Notes%2Fa.md&verb=read&taskId=bad%00task",
  ])
    expect((await call("/permissions?" + query)).status).toBe(400);
});

test("demo permission parity covers task binding and grant audit", async () => {
  const data = new Map<string, string>();
  const api = reviewedDemoApi({
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  });
  const grant = await api.createGrant({
    principal: "agent:codex:default",
    scope: {
      workspaceId: "x-canonical",
      globs: [],
      notePaths: ["Daily/2026-12-08.md"],
      sessionId: null,
      taskId: "task-demo",
    },
    verbs: ["read"],
  });
  const afterCreate = await api.audit();
  expect(
    afterCreate.find(
      (entry) =>
        entry.action === "grant.create" && entry.grantId === grant.id,
    ),
  ).toMatchObject({ principal: "user", outcome: "allowed" });

  const bound = await api.permission(
    "agent:codex:default",
    "Daily/2026-12-08.md",
    "read",
    "session-demo",
    "task-demo",
  );
  expect(bound).toMatchObject({
    workspaceId: "x-canonical",
    sessionId: "session-demo",
    taskId: "task-demo",
    allowed: true,
  });
  expect(
    await api.permission(
      "agent:codex:default",
      "Daily/2026-12-08.md",
      "read",
      undefined,
      "task-other",
    ),
  ).toMatchObject({ taskId: "task-other", allowed: false });

  await api.revokeGrant(grant);
  expect(
    (await api.audit()).find(
      (entry) =>
        entry.action === "grant.revoke" && entry.grantId === grant.id,
    ),
  ).toMatchObject({ principal: "user", outcome: "allowed" });
});


