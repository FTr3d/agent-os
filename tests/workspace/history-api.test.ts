import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import type { Server } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../../domain/app.js";
import type {
  RestorePreview,
  Snapshot,
  WorkspaceFile,
} from "../../shared/types.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-canonical";

let dataRoot: string;
let primary: string;
let server: Server;
let app: ReturnType<typeof createApp>;
let base: string;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  dataRoot = await mkdtemp(join(SCRATCH, "agent-os-history-api-"));
  primary = join(dataRoot, "workspace");
  await mkdir(primary, { recursive: true });
  seedReviewedPolicySync(dataRoot);
  app = createApp(dataRoot, { workspaceRoot: primary });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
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

test("serves immutable snapshot list and exact snapshot bytes", async () => {
  expect((await call(`/workspaces/${WORKSPACE_ID}/snapshots`)).data).toEqual(
    [],
  );
  await writeFile(
    join(primary, "raw.bin"),
    Buffer.from([0, 1, 2, 255, 13, 10]),
  );
  await writeFile(join(primary, "notes.md"), "# snapshot\n");
  const created = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    label: "before edit",
    actor: "tester",
  });
  expect(created.status).toBe(201);
  const snapshot = created.data as Snapshot;
  expect(snapshot).toMatchObject({
    workspaceId: WORKSPACE_ID,
    cause: "manual",
    label: "before edit",
  });

  const list = await call(`/workspaces/${WORKSPACE_ID}/snapshots`);
  expect(list.status).toBe(200);
  expect((list.data as Snapshot[]).map((entry) => entry.id)).toEqual([
    snapshot.id,
  ]);

  const bytes = await fetch(
    `${base}/api/workspaces/${WORKSPACE_ID}/snapshots/${snapshot.id}/file?path=raw.bin`,
  );
  expect(bytes.status).toBe(200);
  expect(Buffer.from(await bytes.arrayBuffer())).toEqual(
    Buffer.from([0, 1, 2, 255, 13, 10]),
  );
  expect(bytes.headers.get("x-agent-os-file-kind")).toBe("binary");
  expect(bytes.headers.get("content-disposition")).toContain("attachment");

  const text = await fetch(
    `${base}/api/workspaces/${WORKSPACE_ID}/snapshots/${snapshot.id}/file?path=notes.md`,
  );
  expect(text.status).toBe(200);
  expect(await text.text()).toBe("# snapshot\n");
  expect(text.headers.get("x-agent-os-file-kind")).toBe("text");

  expect(
    (
      await call(
        `/workspaces/${WORKSPACE_ID}/snapshots/${snapshot.id}/file?path=missing.md`,
      )
    ).status,
  ).toBe(404);
  expect((await call(`/workspaces/${WORKSPACE_ID}/snapshots`)).status).toBe(
    200,
  );
});

test("previews and applies path-scoped restore as a new head preserving later history", async () => {
  await writeFile(join(primary, "one.md"), "one\n");
  await writeFile(join(primary, "two.md"), "two\n");
  const baseSnapshot = (
    await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
      cause: "fixture",
      actor: "tester",
    })
  ).data as Snapshot;
  await writeFile(join(primary, "one.md"), "changed one\n");
  await writeFile(join(primary, "two.md"), "changed two\n");
  const later = (
    await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
      cause: "later",
      actor: "tester",
    })
  ).data as Snapshot;

  const preview = await call(
    `/workspaces/${WORKSPACE_ID}/restore-preview`,
    "POST",
    { snapshotId: baseSnapshot.id, path: "one.md" },
  );
  expect(preview.status).toBe(200);
  const plan = preview.data as RestorePreview;
  expect(plan).toMatchObject({
    workspaceId: WORKSPACE_ID,
    snapshotId: baseSnapshot.id,
    path: "one.md",
  });
  expect(plan.token).toBeTruthy();
  expect(plan.expiresAt).toBeTruthy();
  expect(plan.changes).toEqual([
    expect.objectContaining({
      path: "one.md",
      action: "change",
      kind: "text",
    }),
  ]);
  expect(plan.changes[0].diff).toContain("-changed one");
  expect(plan.changes[0].diff).toContain("+one");
  expect(plan.warnings.join(" ")).toMatch(/not atomic/i);

  const applied = await call(`/workspaces/${WORKSPACE_ID}/restore`, "POST", {
    token: plan.token,
    confirmWorkspace: false,
  });
  expect(applied.status).toBe(200);
  expect((applied.data as Snapshot).id).not.toBe(baseSnapshot.id);
  expect(await readFile(join(primary, "one.md"), "utf8")).toBe("one\n");
  expect(await readFile(join(primary, "two.md"), "utf8")).toBe("changed two\n");
  const list = (await call(`/workspaces/${WORKSPACE_ID}/snapshots`))
    .data as Snapshot[];
  expect(list[0].cause).toBe("restore");
  expect(list.some((entry) => entry.id === later.id)).toBe(true);
  expect(list.some((entry) => entry.id === baseSnapshot.id)).toBe(true);

  // Tokens are one-use and expiring.
  expect(
    (
      await call(`/workspaces/${WORKSPACE_ID}/restore`, "POST", {
        token: plan.token,
        confirmWorkspace: false,
      })
    ).status,
  ).toBe(409);
});

test("requires confirmation for whole-workspace restore and reports binary status", async () => {
  await writeFile(join(primary, "bin.dat"), Buffer.from([0, 9, 255]));
  const baseSnapshot = (
    await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
      cause: "fixture",
      actor: "tester",
    })
  ).data as Snapshot;
  await writeFile(join(primary, "bin.dat"), Buffer.from([0, 1, 2]));
  const preview = (
    await call(`/workspaces/${WORKSPACE_ID}/restore-preview`, "POST", {
      snapshotId: baseSnapshot.id,
    })
  ).data as RestorePreview;
  expect(preview.changes[0]).toMatchObject({
    path: "bin.dat",
    action: "change",
    kind: "binary",
    diff: null,
  });
  expect(preview.warnings.join(" ")).toMatch(/binary/i);

  const refused = await call(`/workspaces/${WORKSPACE_ID}/restore`, "POST", {
    token: preview.token,
    confirmWorkspace: false,
  });
  expect(refused.status).toBe(400);

  const applied = await call(`/workspaces/${WORKSPACE_ID}/restore`, "POST", {
    token: preview.token,
    confirmWorkspace: true,
  });
  expect(applied.status).toBe(200);
  expect(
    (await readFile(join(primary, "bin.dat"))).equals(Buffer.from([0, 9, 255])),
  ).toBe(true);
});

test("creates and updates general text and binary files through protected API", async () => {
  const binary = Buffer.from([0, 255, 1, 2, 3]);
  const created = await call(`/workspaces/${WORKSPACE_ID}/files`, "POST", {
    path: "Assets/raw.bin",
    content: binary.toString("base64"),
    encoding: "base64",
  });
  expect(created.status).toBe(201);
  const file = created.data as WorkspaceFile;
  expect(file).toMatchObject({ path: "Assets/raw.bin", kind: "binary" });
  expect(file.size).toBe(binary.length);

  const read = await fetch(
    `${base}/api/workspaces/${WORKSPACE_ID}/file?path=Assets%2Fraw.bin`,
  );
  expect(Buffer.from(await read.arrayBuffer())).toEqual(binary);

  const updated = await call(`/workspaces/${WORKSPACE_ID}/file`, "PUT", {
    path: "Assets/raw.bin",
    revision: file.revision,
    content: Buffer.from("plain text now").toString("base64"),
    encoding: "base64",
  });
  expect(updated.status).toBe(200);
  expect((updated.data as WorkspaceFile).kind).toBe("text");
  expect(await readFile(join(primary, "Assets", "raw.bin"), "utf8")).toBe(
    "plain text now",
  );

  expect(
    (
      await call(`/workspaces/${WORKSPACE_ID}/file`, "PUT", {
        path: "Assets/raw.bin",
        revision: file.revision,
        content: Buffer.from("stale").toString("base64"),
        encoding: "base64",
      })
    ).status,
  ).toBe(409);

  const history = (await call(`/workspaces/${WORKSPACE_ID}/snapshots`))
    .data as Snapshot[];
  expect(history.map((entry) => entry.cause)).toContain("file:write");
  expect(history.map((entry) => entry.cause)).toContain("file:create");
});

test("previews and applies explicit history purge with honest limits", async () => {
  await writeFile(join(primary, "keep.md"), "workspace bytes stay");
  await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "fixture",
    actor: "tester",
  });
  const preview = await call(
    `/workspaces/${WORKSPACE_ID}/purge-preview`,
    "POST",
    {},
  );
  expect(preview.status).toBe(200);
  expect(preview.data).toMatchObject({
    workspaceId: WORKSPACE_ID,
    secureErase: false,
  });
  expect(preview.data.warnings.join(" ")).toMatch(
    /no secure-erasure guarantee/i,
  );
  expect(preview.data.warnings.join(" ")).toMatch(/future capture/i);

  expect(
    (
      await call(`/workspaces/${WORKSPACE_ID}/purge`, "POST", {
        token: preview.data.token,
        confirm: false,
      })
    ).status,
  ).toBe(400);
  const result = await call(`/workspaces/${WORKSPACE_ID}/purge`, "POST", {
    token: preview.data.token,
    confirm: true,
  });
  expect(result.status).toBe(200);
  expect(result.data).toMatchObject({
    workspaceId: WORKSPACE_ID,
    secureErase: false,
    removedSnapshots: 1,
  });
  expect(result.data.detail).toMatch(/no secure-erasure guarantee/i);
  expect((await call(`/workspaces/${WORKSPACE_ID}/snapshots`)).data).toEqual(
    [],
  );
  expect(await readFile(join(primary, "keep.md"), "utf8")).toBe(
    "workspace bytes stay",
  );
});

test("rejects stale purge preview after a new checkpoint and keeps newer history", async () => {
  await writeFile(join(primary, "purge-bound.md"), "one");
  const first = (
    await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
      cause: "fixture",
      actor: "tester",
    })
  ).data as Snapshot;
  const preview = await call(
    `/workspaces/${WORKSPACE_ID}/purge-preview`,
    "POST",
    {},
  );
  expect(preview.status).toBe(200);
  expect(preview.data.headId).toBe(first.id);

  await writeFile(join(primary, "purge-bound.md"), "two");
  const newer = (
    await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
      cause: "later",
      actor: "tester",
    })
  ).data as Snapshot;
  const refused = await call(`/workspaces/${WORKSPACE_ID}/purge`, "POST", {
    token: preview.data.token,
    confirm: true,
  });
  expect(refused.status).toBe(409);
  const list = (await call(`/workspaces/${WORKSPACE_ID}/snapshots`))
    .data as Snapshot[];
  expect(list.map((snapshot) => snapshot.id)).toEqual([newer.id, first.id]);
  expect(await readFile(join(primary, "purge-bound.md"), "utf8")).toBe("two");
});

test("blocks protected writes but keeps safe reads when history is unhealthy", async () => {
  await writeFile(join(primary, "existing.md"), "existing");
  const before = await fetch(
    `${base}/api/workspaces/${WORKSPACE_ID}/file?path=existing.md`,
  );
  const revision = before.headers.get("x-agent-os-file-revision")!;
  expect(revision).toBeTruthy();
  // Corrupt the already-owned store after startup: health must degrade, reads
  // stay available, and checkpoint-dependent writes must be refused.
  await rm(join(dataRoot, "history", "objects"), {
    recursive: true,
    force: true,
  });
  await writeFile(join(dataRoot, "history", "objects"), "not a directory");

  const read = await fetch(
    `${base}/api/workspaces/${WORKSPACE_ID}/file?path=existing.md`,
  );
  expect(read.status).toBe(200);
  const write = await call(`/workspaces/${WORKSPACE_ID}/file`, "PUT", {
    path: "existing.md",
    revision,
    content: Buffer.from("unsafe").toString("base64"),
    encoding: "base64",
  });
  expect(write.status).toBe(503);
  expect(await readFile(join(primary, "existing.md"), "utf8")).toBe("existing");
  expect((await call(`/workspaces/${WORKSPACE_ID}/snapshots`)).status).toBe(
    503,
  );
  expect(
    (
      await fetch(
        `${base}/api/workspaces/${WORKSPACE_ID}/file?path=existing.md`,
      )
    ).status,
  ).toBe(200);
});
