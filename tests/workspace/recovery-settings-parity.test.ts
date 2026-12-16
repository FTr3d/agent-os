import { afterEach, beforeEach, expect, test } from "vitest";
import type { Server } from "node:http";
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../../domain/app.js";
import { createDemoApi } from "../../src/client/demo";
import type {
  HistoryPurgePreview,
  HistoryPurgeResult,
  RecoveryPolicy,
  RecoveryStatus,
} from "../../shared/types.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-canonical";

let dataRoot: string;
let primary: string;
let server: Server;
let base: string;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  dataRoot = await mkdtemp(join(SCRATCH, "agent-os-recovery-settings-"));
  primary = join(dataRoot, "workspace");
  await mkdir(primary, { recursive: true });
  await writeFile(join(primary, "Note.md"), "# note\n");
  // Deliberately no reviewed-policy fixture: the panel's first-run state is
  // the unreviewed, capture-blocked workspace.
  const app = createApp(dataRoot, { workspaceRoot: primary });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  await app.locals.ready;
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  server.closeAllConnections();
  await rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 20,
  });
});

async function call(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<{ status: number; data: any }> {
  const response = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

function demoStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

test("HTTP serves the unreviewed first-run policy, blocks capture, then admits it only after acknowledge", async () => {
  const status = await call(`/workspaces/${WORKSPACE_ID}/recovery`);
  expect(status.status).toBe(200);
  const first = status.data as RecoveryStatus;
  expect(first.workspaceId).toBe(WORKSPACE_ID);
  expect(first.ok).toBe(false);
  expect(first.history.ok).toBe(true);
  expect(first.reviewRequired).toBe(true);
  expect(first.capture.state).toBe("review-required");
  expect(first.policy.reviewed).toBe(false);
  expect(first.policy.reviewedAt).toBeNull();
  expect(first.policy.reviewRequired).toBe(true);
  expect(first.policy.signature).toMatch(/^[a-f0-9]{64}$/);
  expect(first.policy.defaultExclusions).toHaveLength(3);
  expect(first.policy.immutableExclusions).toHaveLength(4);
  expect(first.policy.limitations.length).toBeGreaterThan(0);
  expect(first.usage.measured).toBe("reachable-history");
  expect(first.usage.snapshots).toBe(0);

  // First capture ordering: a protected create is refused with the contract's
  // code before any checkpoint can exist.
  const blocked = await call(`/workspaces/${WORKSPACE_ID}/files`, "POST", {
    path: "first-capture.md",
    content: "# first\n",
  });
  expect(blocked.status).toBe(409);
  expect(blocked.data.code).toBe("policy-review-required");

  const savedOnly = await call(
    `/workspaces/${WORKSPACE_ID}/recovery/policy`,
    "PUT",
    { includes: ["Build/**"], acknowledge: false },
  );
  expect(savedOnly.status).toBe(200);
  const unreviewed = savedOnly.data as RecoveryPolicy;
  expect(unreviewed.includes).toEqual(["Build/**"]);
  expect(unreviewed.reviewed).toBe(false);
  expect(unreviewed.reviewRequired).toBe(true);
  expect(unreviewed.reviewedAt).toBeNull();

  const stillBlocked = await call(`/workspaces/${WORKSPACE_ID}/files`, "POST", {
    path: "first-capture.md",
    content: "# first\n",
  });
  expect(stillBlocked.status).toBe(409);

  const acked = await call(
    `/workspaces/${WORKSPACE_ID}/recovery/policy`,
    "PUT",
    {
      includes: ["Build/**"],
      acknowledge: true,
    },
  );
  expect(acked.status).toBe(200);
  const reviewed = acked.data as RecoveryPolicy;
  expect(reviewed.reviewed).toBe(true);
  expect(reviewed.reviewRequired).toBe(false);
  expect(reviewed.reviewedAt).not.toBeNull();
  // The same effective policy keeps one signature across both saves.
  expect(reviewed.signature).toBe(unreviewed.signature);

  const after = await call(`/workspaces/${WORKSPACE_ID}/recovery`);
  const admitted = after.data as RecoveryStatus;
  expect(admitted.reviewRequired).toBe(false);
  expect(admitted.capture.state).toBe("ready");
  expect(admitted.ok).toBe(true);

  const created = await call(`/workspaces/${WORKSPACE_ID}/files`, "POST", {
    path: "first-capture.md",
    content: "# first\n",
  });
  expect(created.status).toBe(201);

  // Changing includes without acknowledging re-blocks capture.
  const changed = await call(
    `/workspaces/${WORKSPACE_ID}/recovery/policy`,
    "PUT",
    { includes: ["Build/**", "Cache/**"], acknowledge: false },
  );
  const revoked = changed.data as RecoveryPolicy;
  expect(revoked.reviewed).toBe(false);
  expect(revoked.reviewRequired).toBe(true);
  expect(revoked.signature).not.toBe(unreviewed.signature);
});

test("HTTP reports an unhealthy history store from the real health endpoint", async () => {
  const objects = join(dataRoot, "history", "objects");
  await stat(objects);
  await chmod(objects, 0o500);
  try {
    const response = await call(`/workspaces/${WORKSPACE_ID}/recovery`);
    expect(response.status).toBe(200);
    const data = response.data as RecoveryStatus;
    expect(data.history.ok).toBe(false);
    expect(data.ok).toBe(false);
    expect(data.history.detail).toMatch(/not writable|corrupt/);
  } finally {
    await chmod(objects, 0o700);
  }
});

test("HTTP purge preview refuses silent progress and reports the real purge result", async () => {
  await call(`/workspaces/${WORKSPACE_ID}/recovery/policy`, "PUT", {
    includes: [],
    acknowledge: true,
  });
  const snapshot = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    label: "before purge",
    actor: "tester",
  });
  expect(snapshot.status).toBe(201);

  const preview = await call(
    `/workspaces/${WORKSPACE_ID}/purge-preview`,
    "POST",
    {},
  );
  expect(preview.status).toBe(200);
  const data = preview.data as HistoryPurgePreview;
  expect(data.workspaceId).toBe(WORKSPACE_ID);
  expect(data.snapshots.length).toBeGreaterThanOrEqual(1);
  expect(data.warnings).toHaveLength(3);
  expect(data.secureErase).toBe(false);
  expect(data.expiresAt).toBeTruthy();

  const unconfirmed = await call(`/workspaces/${WORKSPACE_ID}/purge`, "POST", {
    token: data.token,
    confirm: false,
  });
  expect(unconfirmed.status).toBe(400);
  expect(String(unconfirmed.data.error)).toMatch(/confirmation/i);

  const purged = await call(`/workspaces/${WORKSPACE_ID}/purge`, "POST", {
    token: data.token,
    confirm: true,
  });
  expect(purged.status).toBe(200);
  const result = purged.data as HistoryPurgeResult;
  expect(result.removedSnapshots).toBe(data.snapshots.length);
  expect(result.bytes).toBeGreaterThan(0);
  expect(result.secureErase).toBe(false);
  expect(typeof result.unreachableObjects).toBe("boolean");
  expect(result.detail).toMatch(/secure-erasure|secure erasure/i);

  const replay = await call(`/workspaces/${WORKSPACE_ID}/purge`, "POST", {
    token: data.token,
    confirm: true,
  });
  expect(replay.status).toBe(409);

  const status = await call(`/workspaces/${WORKSPACE_ID}/recovery`);
  expect((status.data as RecoveryStatus).usage.snapshots).toBe(0);
});

test("demo parity: same review gate, capture ordering, exclusions and purge result shape", async () => {
  const httpStatus = (await call(`/workspaces/${WORKSPACE_ID}/recovery`))
    .data as RecoveryStatus;
  const demo = createDemoApi(demoStorage());

  const unreviewed = await demo.recoveryStatus(WORKSPACE_ID);
  expect(unreviewed.workspaceId).toBe(WORKSPACE_ID);
  expect(unreviewed.reviewRequired).toBe(httpStatus.reviewRequired);
  expect(unreviewed.capture.state).toBe(httpStatus.capture.state);
  expect(unreviewed.ok).toBe(httpStatus.ok);
  expect(unreviewed.history.ok).toBe(httpStatus.history.ok);
  expect(unreviewed.policy.reviewed).toBe(false);
  expect(unreviewed.policy.reviewRequired).toBe(true);
  expect(unreviewed.policy.defaultExclusions).toEqual(
    httpStatus.policy.defaultExclusions,
  );
  expect(unreviewed.policy.immutableExclusions).toEqual(
    httpStatus.policy.immutableExclusions,
  );
  expect(unreviewed.usage.measured).toBe("reachable-history");

  const blocked = await demo
    .create("first-capture.md", "# first\n")
    .then(() => null)
    .catch((error: { status?: number; data?: { code?: string } }) => error);
  expect(blocked?.status).toBe(409);
  expect(blocked?.data?.code).toBe("policy-review-required");

  const savedOnly = await demo.updateRecoveryPolicy(
    WORKSPACE_ID,
    ["Build/**"],
    false,
  );
  expect(savedOnly.reviewed).toBe(false);
  expect(savedOnly.reviewRequired).toBe(true);

  const acked = await demo.updateRecoveryPolicy(
    WORKSPACE_ID,
    ["Build/**"],
    true,
  );
  expect(acked.reviewed).toBe(true);
  expect(acked.reviewRequired).toBe(false);
  expect(acked.signature).toBe(savedOnly.signature);

  const admitted = await demo.recoveryStatus(WORKSPACE_ID);
  expect(admitted.reviewRequired).toBe(false);
  expect(admitted.capture.state).toBe("ready");
  expect(admitted.ok).toBe(true);

  await demo.create("first-capture.md", "# first\n");
  const snapshot = await demo.createSnapshot(WORKSPACE_ID, {
    cause: "manual",
    label: "before purge",
  });
  expect(snapshot.id).toBeTruthy();

  const preview = await demo.purgePreview(WORKSPACE_ID);
  expect(preview.workspaceId).toBe(WORKSPACE_ID);
  expect(preview.snapshots.length).toBeGreaterThanOrEqual(1);
  expect(preview.warnings).toHaveLength(3);
  expect(preview.secureErase).toBe(false);

  const unconfirmed = await demo
    .purgeHistory(WORKSPACE_ID, preview.token, false)
    .then(() => null)
    .catch((error: { status?: number }) => error);
  expect(unconfirmed?.status).toBe(400);

  const purged = await demo.purgeHistory(WORKSPACE_ID, preview.token, true);
  expect(purged.removedSnapshots).toBe(preview.snapshots.length);
  expect(purged.secureErase).toBe(false);
  expect(typeof purged.unreachableObjects).toBe("boolean");
  expect((await demo.recoveryStatus(WORKSPACE_ID)).usage.snapshots).toBe(0);
});
