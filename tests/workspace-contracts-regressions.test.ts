import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Server } from "node:http";
import { mkdtemp, mkdir, rm, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../server/app.js";
import { Store } from "../server/store.js";
import { createDemoApi } from "../src/demo";
import { recoveryExclusionReason } from "../server/workspace.js";
import {
  RecoveryPolicyStore,
  validateRecoveryIncludes,
} from "../server/recovery-policy.js";
import { httpApi } from "../src/api";

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-canonical";
let dataRoot: string, primary: string, server: Server, base: string;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  dataRoot = await mkdtemp(join(SCRATCH, "agent-os-regressions-"));
  primary = join(dataRoot, "workspace");
  await mkdir(primary, { recursive: true });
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
  await rm(dataRoot, { recursive: true, force: true });
});

async function call(path: string, method = "GET", body?: unknown) {
  const response = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

test("C1: no checkpoint before an explicit reviewed policy, then normal capture", async () => {
  await writeFile(join(primary, "note.md"), "# captured\n");
  const refused = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    actor: "tester",
  });
  expect(refused.status).toBe(409);
  expect(refused.data.code).toBe("policy-review-required");
  expect((await call(`/workspaces/${WORKSPACE_ID}/snapshots`)).data).toEqual([]);

  const status = await call(`/workspaces/${WORKSPACE_ID}/recovery`);
  expect(status.data.policy.reviewed).toBe(false);
  expect(status.data.reviewRequired).toBe(true);

  const ack = await call(`/workspaces/${WORKSPACE_ID}/recovery/policy`, "PUT", {
    includes: [],
    acknowledge: true,
  });
  expect(ack.status).toBe(200);
  expect(ack.data.reviewed).toBe(true);

  const created = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    actor: "tester",
  });
  expect(created.status).toBe(201);
});

test("R7: oversized note create is refused before publication", async () => {
  const store = new Store(dataRoot, { workspaceRoot: primary });
  await store.init();
  const tooLarge = "x".repeat(8 * 1024 * 1024 + 1);
  await expect(store.create("big.md", tooLarge)).rejects.toMatchObject({
    status: 413,
  });
  await expect(stat(join(primary, "big.md"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

test("I2: include globs treat question marks literally", () => {
  expect(validateRecoveryIncludes([".env?"])).toEqual([".env?"]);
  expect(recoveryExclusionReason(".env", [".env?"])).toBeTruthy();
  expect(recoveryExclusionReason(".env?", [".env?"])).toBeNull();
});

test("I3: nested ordinary include is captured through an excluded ancestor", async () => {
  await mkdir(join(primary, "node_modules", "pkg"), { recursive: true });
  await writeFile(join(primary, "node_modules", "pkg", "config.json"), "{}");
  const ack = await call(`/workspaces/${WORKSPACE_ID}/recovery/policy`, "PUT", {
    includes: ["node_modules/pkg/config.json"],
    acknowledge: true,
  });
  expect(ack.status).toBe(200);
  const created = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    actor: "tester",
  });
  expect(created.status).toBe(201);
  const file = await fetch(
    base +
      `/api/workspaces/${WORKSPACE_ID}/snapshots/${created.data.id}/file?path=node_modules/pkg/config.json`,
  );
  expect(file.status).toBe(200);
});

test("I4: semantically corrupt persisted policy fails closed", async () => {
  await mkdir(join(dataRoot, "state"), { recursive: true });
  await writeFile(
    join(dataRoot, "state", "recovery-policy.json"),
    JSON.stringify({
      version: 1,
      workspaces: {
        [WORKSPACE_ID]: { includes: ["**"], updatedAt: null, reviewed: true },
      },
    }),
  );
  expect((await call(`/workspaces/${WORKSPACE_ID}/recovery/policy`)).status).toBe(
    503,
  );
});

test("I8: removing an include rejects an old preview with 409", async () => {
  await writeFile(join(primary, ".env"), "TOKEN=fixture\n");
  await call(`/workspaces/${WORKSPACE_ID}/recovery/policy`, "PUT", {
    includes: [".env"],
    acknowledge: true,
  });
  const snapshot = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    actor: "tester",
  });
  const preview = await call(`/workspaces/${WORKSPACE_ID}/restore-preview`, "POST", {
    snapshotId: snapshot.data.id,
    path: ".env",
  });
  expect(preview.status).toBe(200);
  await call(`/workspaces/${WORKSPACE_ID}/recovery/policy`, "PUT", {
    includes: [],
    acknowledge: true,
  });
  const applied = await call(`/workspaces/${WORKSPACE_ID}/restore`, "POST", {
    token: preview.data.token,
    confirmWorkspace: false,
  });
  expect(applied.status).toBe(409);
});

test("R3: byte client keeps structured 413 data", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "too large",
          code: "FILE_TOO_LARGE",
          size: 10,
          limit: 4,
        }),
        { status: 413, headers: { "Content-Type": "application/json" } },
      ),
    ),
  );
  await expect(httpApi.fileBounded("x", "a", 4)).rejects.toMatchObject({
    status: 413,
    data: { code: "FILE_TOO_LARGE", size: 10, limit: 4 },
  });
  vi.unstubAllGlobals();
});

test("R8/I7: demo enforces read caps and validates inspection input", async () => {
  const store = new Map<string, string>();
  const demo = createDemoApi({
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  });
  await expect(demo.noteBounded("a.md", 8 * 1024 * 1024 + 1)).rejects.toMatchObject({
    status: 400,
  });
  await expect(demo.fileBounded("x-canonical", "a", 64 * 1024 * 1024 + 1)).rejects.toMatchObject({
    status: 400,
  });
  await expect(demo.permission("user", "../escape", "write")).rejects.toMatchObject({
    status: 400,
  });
  await expect(
    demo.permission("agent:codex:default", "Notes/a.md", "destroy" as never),
  ).rejects.toMatchObject({ status: 400 });
});

test("I6: demo policy changes invalidate old previews", async () => {
  const store = new Map<string, string>();
  const demo = createDemoApi({
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  });
  await demo.updateRecoveryPolicy("x-canonical", []);
  const snapshot = await demo.createSnapshot("x-canonical", {
    cause: "manual",
    actor: "tester",
  });
  const preview = await demo.restorePreview("x-canonical", snapshot.id);
  await demo.updateRecoveryPolicy("x-canonical", [".env"]);
  await expect(
    demo.applyRestore("x-canonical", preview.token, true),
  ).rejects.toMatchObject({ status: 409 });
});

test("C1-R: a policy change during admission cannot authorize a different capture", async () => {
  const policies = new RecoveryPolicyStore(dataRoot);
  await policies.update(WORKSPACE_ID, [], true);
  const original = policies.get.bind(policies);
  let changed = false;
  policies.get = async (id: string) => {
    const value = await original(id);
    if (!changed) {
      changed = true;
      await policies.update(id, [".env"], false);
    }
    return value;
  };
  const admitted = await policies.captureSnapshot(WORKSPACE_ID);
  expect(admitted.reviewed).toBe(false);
});

test("F1: failed durable publication never authorizes same-process or restart", async () => {
  const broken = new RecoveryPolicyStore(dataRoot, undefined, {
    afterPolicyWrite: async () => {
      throw new Error("injected directory fsync failure");
    },
  });
  await expect(broken.update(WORKSPACE_ID, [], true)).rejects.toMatchObject({
    status: 503,
  });
  expect((await broken.review(WORKSPACE_ID)).reviewed).toBe(false);
  const restarted = new RecoveryPolicyStore(dataRoot);
  expect((await restarted.review(WORKSPACE_ID)).reviewed).toBe(false);
});

test("F4: nested include checkpoint is restorable through its ancestor", async () => {
  await mkdir(join(primary, "node_modules", "pkg"), { recursive: true });
  await writeFile(join(primary, "node_modules", "pkg", "config.json"), "{}");
  await call(`/workspaces/${WORKSPACE_ID}/recovery/policy`, "PUT", {
    includes: ["node_modules/pkg/config.json"],
    acknowledge: true,
  });
  const created = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "manual",
    actor: "tester",
  });
  expect(created.status).toBe(201);
  const preview = await call(
    `/workspaces/${WORKSPACE_ID}/restore-preview`,
    "POST",
    { snapshotId: created.data.id, path: "node_modules/pkg/config.json" },
  );
  expect(preview.status).toBe(200);
});

test("F5: fresh demo requires review before any capture, then proceeds", async () => {
  const store = new Map<string, string>();
  const demo = createDemoApi({
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  });
  await expect(
    demo.createSnapshot("x-canonical", { cause: "manual", actor: "tester" }),
  ).rejects.toMatchObject({ status: 409 });
  await demo.updateRecoveryPolicy("x-canonical", [], true);
  await expect(
    demo.createSnapshot("x-canonical", { cause: "manual", actor: "tester" }),
  ).resolves.toBeTruthy();
});

test("F6: removing a demo include preserves historical data on reload", async () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
  const demo = createDemoApi(storage);
  await demo.updateRecoveryPolicy("x-canonical", [".env"], true);
  await demo.createWorkspaceFile(
    "x-canonical",
    ".env",
    new TextEncoder().encode("TOKEN=1\n"),
  );
  await demo.createSnapshot("x-canonical", { cause: "manual", actor: "tester" });
  await demo.updateRecoveryPolicy("x-canonical", [], true);
  const reloaded = createDemoApi(storage);
  await expect(reloaded.snapshots("x-canonical")).resolves.toBeTruthy();
});

test("F8: demo inspection rejects the full server-invalid path set", async () => {
  const store = new Map<string, string>();
  const demo = createDemoApi({
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  });
  await expect(
    demo.permission("user", "Notes/a:b.md", "write"),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    demo.permission("user", "Notes/__proto__/a.md", "write"),
  ).rejects.toMatchObject({ status: 400 });
});
