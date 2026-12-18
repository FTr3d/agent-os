import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Server } from "node:http";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile,
  stat,
} from "node:fs/promises";
import { promises as fsPromises } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../../domain/app.js";
import { Store } from "../../domain/core/store.js";
import { createDemoApi } from "../../src/client/demo";
import { recoveryExclusionReason } from "../../domain/workspace/workspace.js";
import {
  RecoveryPolicyStore,
  recoveryPolicySignature,
  recoveryReviewRecordPath,
  validateRecoveryIncludes,
} from "../../domain/workspace/recovery-policy.js";
import { httpApi } from "../../src/client/api";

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
  await rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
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
  expect((await call(`/workspaces/${WORKSPACE_ID}/snapshots`)).data).toEqual(
    [],
  );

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
  expect(
    (await call(`/workspaces/${WORKSPACE_ID}/recovery/policy`)).status,
  ).toBe(503);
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
  const preview = await call(
    `/workspaces/${WORKSPACE_ID}/restore-preview`,
    "POST",
    {
      snapshotId: snapshot.data.id,
      path: ".env",
    },
  );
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
  await expect(
    demo.noteBounded("a.md", 8 * 1024 * 1024 + 1),
  ).rejects.toMatchObject({
    status: 400,
  });
  await expect(
    demo.fileBounded("x-canonical", "a", 64 * 1024 * 1024 + 1),
  ).rejects.toMatchObject({
    status: 400,
  });
  await expect(
    demo.permission("user", "../escape", "write"),
  ).rejects.toMatchObject({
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
  await demo.createSnapshot("x-canonical", {
    cause: "manual",
    actor: "tester",
  });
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

// ---------------------------------------------------------------------------
// Round-3 review regressions (F1, P1, P2, P3, F7). Faults are injected into
// real filesystem handle methods; probes call the actual store/Demo API.
// ---------------------------------------------------------------------------

function directorySyncSpy(
  stateRoot: string,
  reviewRoot: string,
  onThirdSync: () => Promise<void>,
) {
  const realOpen = fsPromises.open.bind(fsPromises);
  let syncs = 0;
  return vi.spyOn(fsPromises, "open").mockImplementation((async (
    target: unknown,
    flags: unknown,
    mode?: unknown,
  ) => {
    const handle = (await realOpen(
      target as never,
      flags as never,
      mode as never,
    )) as unknown as import("node:fs/promises").FileHandle;
    if (
      (target === stateRoot || target === reviewRoot) &&
      (flags === "r" || flags === "rs")
    ) {
      const realSync = handle.sync.bind(handle);
      handle.sync = async () => {
        syncs += 1;
        if (syncs === 3) await onThirdSync();
        return realSync();
      };
    }
    return handle;
  }) as unknown as typeof fsPromises.open);
}

test("F1: a committed record is not authority while its final fsync is in flight", async () => {
  const stateRoot = join(dataRoot, "state");
  const reviewRoot = join(stateRoot, "review");
  const policies = new RecoveryPolicyStore(dataRoot);
  let midFlight: boolean | null = null;
  const spy = directorySyncSpy(stateRoot, reviewRoot, async () => {
    midFlight = (await policies.review(WORKSPACE_ID)).reviewed;
    throw Object.assign(
      new Error("injected final committed-record directory fsync failure"),
      { code: "EIO" },
    );
  });
  try {
    await expect(policies.update(WORKSPACE_ID, [], true)).rejects.toMatchObject(
      { status: 503 },
    );
  } finally {
    spy.mockRestore();
  }
  expect(midFlight).toBe(false);
  expect((await policies.review(WORKSPACE_ID)).reviewed).toBe(false);
  const restarted = new RecoveryPolicyStore(dataRoot);
  expect((await restarted.review(WORKSPACE_ID)).reviewed).toBe(false);

  // A later explicit retry must clear both the in-memory and durable fences.
  await policies.update(WORKSPACE_ID, [], true);
  expect((await policies.review(WORKSPACE_ID)).reviewed).toBe(true);
  expect(
    (await new RecoveryPolicyStore(dataRoot).review(WORKSPACE_ID)).reviewed,
  ).toBe(true);
});

test("F1: a failed committed-record file fsync never authorizes a fresh instance", async () => {
  const recordPath = recoveryReviewRecordPath(dataRoot, WORKSPACE_ID);
  const policies = new RecoveryPolicyStore(dataRoot);
  const realOpen = fsPromises.open.bind(fsPromises);
  let recordFileSyncs = 0;
  const spy = vi.spyOn(fsPromises, "open").mockImplementation((async (
    target: unknown,
    flags: unknown,
    mode?: unknown,
  ) => {
    const handle = (await realOpen(
      target as never,
      flags as never,
      mode as never,
    )) as unknown as import("node:fs/promises").FileHandle;
    // Record temp files only: the publishing record syncs first, the
    // committed record is the second and fails before its rename.
    if (
      typeof target === "string" &&
      target.startsWith(`${recordPath}.`) &&
      flags === "wx"
    ) {
      const realSync = handle.sync.bind(handle);
      handle.sync = async () => {
        recordFileSyncs += 1;
        if (recordFileSyncs === 2)
          throw Object.assign(
            new Error("injected committed-record file fsync failure"),
            { code: "EIO" },
          );
        return realSync();
      };
    }
    return handle;
  }) as unknown as typeof fsPromises.open);
  try {
    await expect(policies.update(WORKSPACE_ID, [], true)).rejects.toMatchObject(
      { status: 503 },
    );
  } finally {
    spy.mockRestore();
  }
  expect((await policies.review(WORKSPACE_ID)).reviewed).toBe(false);
  expect(
    (await new RecoveryPolicyStore(dataRoot).review(WORKSPACE_ID)).reviewed,
  ).toBe(false);
  const record = JSON.parse(await readFile(recordPath, "utf8")) as {
    state: string;
  };
  expect(record.state).not.toBe("committed");
});

test("F1: a failed committed-record rename never authorizes a fresh instance", async () => {
  const recordPath = recoveryReviewRecordPath(dataRoot, WORKSPACE_ID);
  const policies = new RecoveryPolicyStore(dataRoot);
  const realRename = fsPromises.rename.bind(fsPromises);
  let renames = 0;
  const spy = vi.spyOn(fsPromises, "rename").mockImplementation((async (
    from: unknown,
    to: unknown,
  ) => {
    if (to === recordPath) renames += 1;
    if (to === recordPath && renames === 2)
      throw Object.assign(
        new Error("injected committed-record rename failure"),
        { code: "EIO" },
      );
    return realRename(from as never, to as never);
  }) as unknown as typeof fsPromises.rename);
  try {
    await expect(policies.update(WORKSPACE_ID, [], true)).rejects.toMatchObject(
      { status: 503 },
    );
  } finally {
    spy.mockRestore();
  }
  expect((await policies.review(WORKSPACE_ID)).reviewed).toBe(false);
  expect(
    (await new RecoveryPolicyStore(dataRoot).review(WORKSPACE_ID)).reviewed,
  ).toBe(false);
});

test("F1: a failed policy readback fences this instance and restart", async () => {
  const policyPath = join(dataRoot, "state", "recovery-policy.json");
  const policies = new RecoveryPolicyStore(dataRoot);
  const realReadFile = fsPromises.readFile.bind(fsPromises);
  let reads = 0;
  const spy = vi.spyOn(fsPromises, "readFile").mockImplementation((async (
    target: unknown,
    options?: unknown,
  ) => {
    if (target === policyPath) {
      reads += 1;
      // First read is the pre-publication read; the second is readback.
      if (reads === 2)
        throw Object.assign(new Error("injected readback failure"), {
          code: "EIO",
        });
    }
    return realReadFile(target as never, options as never);
  }) as unknown as typeof fsPromises.readFile);
  try {
    await expect(policies.update(WORKSPACE_ID, [], true)).rejects.toMatchObject(
      { status: 503 },
    );
  } finally {
    spy.mockRestore();
  }
  expect((await policies.review(WORKSPACE_ID)).reviewed).toBe(false);
  expect(
    (await new RecoveryPolicyStore(dataRoot).review(WORKSPACE_ID)).reviewed,
  ).toBe(false);
});

test("P1: review authority is per workspace and cannot be revoked sideways", async () => {
  const policies = new RecoveryPolicyStore(dataRoot);
  await policies.update("workspace-a", [], true);
  await policies.update("workspace-b", [], true);
  expect((await policies.review("workspace-a")).reviewed).toBe(true);
  expect((await policies.review("workspace-b")).reviewed).toBe(true);

  // A capture in A must still be admitted after B is acknowledged or revoked.
  const a = await policies.captureSnapshot("workspace-a");
  expect(a.reviewed).toBe(true);
  expect(a.includes).toEqual([]);

  await policies.update("workspace-b", [".env"], false);
  expect((await policies.review("workspace-a")).reviewed).toBe(true);
  expect((await policies.review("workspace-b")).reviewed).toBe(false);
  expect((await policies.captureSnapshot("workspace-a")).reviewed).toBe(true);
  expect((await policies.captureSnapshot("workspace-b")).reviewed).toBe(false);

  await policies.update("workspace-b", [], true);
  expect((await policies.review("workspace-b")).reviewed).toBe(true);
  expect((await policies.review("workspace-a")).reviewed).toBe(true);
  expect(
    (await new RecoveryPolicyStore(dataRoot).review("workspace-a")).reviewed,
  ).toBe(true);
});

test("P2: the policy DTO never mixes versions across two reads", async () => {
  const policies = new RecoveryPolicyStore(dataRoot);
  await policies.update(WORKSPACE_ID, [], true);
  const originalGet = policies.get.bind(policies);
  let reads = 0;
  policies.get = async (id: string) => {
    const value = await originalGet(id);
    reads += 1;
    // Simulate an independent consumer publishing a different version between
    // what the old implementation read for review state and for includes.
    if (reads === 1) await policies.update(id, [".env"], false);
    return value;
  };
  const dto = await policies.policy(WORKSPACE_ID);
  expect(reads).toBe(1);
  expect(dto.includes).toEqual([]);
  expect(dto.signature).toBe(recoveryPolicySignature([]));
  expect(dto.reviewed).toBe(false);
  expect(dto.reviewRequired).toBe(true);
  expect(dto.reviewedAt).toBeNull();
});

test("P2: restore revalidation cannot mix a reviewed signature with new includes", async () => {
  const policies = (
    app.locals.history as unknown as { policy: RecoveryPolicyStore }
  ).policy;
  await writeFile(join(primary, "a.txt"), "a0");
  const ack = await call(`/workspaces/${WORKSPACE_ID}/recovery/policy`, "PUT", {
    includes: [],
    acknowledge: true,
  });
  expect(ack.status).toBe(200);
  const snap = await call(`/workspaces/${WORKSPACE_ID}/snapshots`, "POST", {
    cause: "fixture",
    actor: "tester",
  });
  expect(snap.status).toBe(201);
  await writeFile(join(primary, "a.txt"), "a1");
  const preview = await call(
    `/workspaces/${WORKSPACE_ID}/restore-preview`,
    "POST",
    { snapshotId: snap.data.id },
  );
  expect(preview.status).toBe(200);

  const originalPolicy = policies.policy.bind(policies);
  let mutated = false;
  policies.policy = async (id: string) => {
    const value = await originalPolicy(id);
    if (!mutated) {
      mutated = true;
      await policies.update(id, [".env"], false);
    }
    return value;
  };
  try {
    const applied = await call(`/workspaces/${WORKSPACE_ID}/restore`, "POST", {
      token: preview.data.token,
      confirmWorkspace: true,
    });
    expect(applied.status).toBe(409);
    expect(applied.data.code).toBe("policy-review-required");
  } finally {
    policies.policy = originalPolicy;
  }
  // Review admission before effects: the file was not rewritten.
  expect(await readFile(join(primary, "a.txt"), "utf8")).toBe("a1");
  const status = await call(`/workspaces/${WORKSPACE_ID}/recovery`);
  expect(status.data.policy.reviewRequired).toBe(true);
});

test("P3: whole restore refuses excluded historical targets", async () => {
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
    new TextEncoder().encode("keep"),
  );
  const snapshot = await demo.createSnapshot("x-canonical", {
    cause: "fixture",
    actor: "tester",
  });
  await demo.updateRecoveryPolicy("x-canonical", [], true);
  const reloaded = createDemoApi(storage);
  await expect(reloaded.file("x-canonical", ".env")).rejects.toMatchObject({
    status: 403,
  });
  await expect(
    reloaded.restorePreview("x-canonical", snapshot.id),
  ).rejects.toMatchObject({ status: 409 });
  const state = JSON.parse(data.get("agent-os-demo-v1")!) as {
    files: { path: string }[];
  };
  expect(state.files.some((file) => file.path === ".env")).toBe(true);
});

test("P3: whole restore preserves currently excluded files", async () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
  const demo = createDemoApi(storage);
  await demo.updateRecoveryPolicy("x-canonical", [], true);
  await demo.createWorkspaceFile(
    "x-canonical",
    "keep.txt",
    new TextEncoder().encode("v1"),
  );
  const snapshot = await demo.createSnapshot("x-canonical", {
    cause: "fixture",
    actor: "tester",
  });
  await demo.updateRecoveryPolicy("x-canonical", [".env"], true);
  await demo.createWorkspaceFile(
    "x-canonical",
    ".env",
    new TextEncoder().encode("secret"),
  );
  const before = JSON.parse(data.get("agent-os-demo-v1")!) as {
    files: { path: string; revision: string; content: string }[];
  };
  const keep = before.files.find((file) => file.path === "keep.txt")!;
  await demo.saveWorkspaceFile(
    "x-canonical",
    "keep.txt",
    keep.revision,
    new TextEncoder().encode("v2"),
  );
  // Exclude .env again: it is now an "existing file the policy hides" and a
  // whole restore to the older snapshot must leave it alone.
  await demo.updateRecoveryPolicy("x-canonical", [], true);
  const preview = await demo.restorePreview("x-canonical", snapshot.id);
  expect(preview.changes.some((change) => change.path === ".env")).toBe(false);
  await demo.applyRestore("x-canonical", preview.token, true);
  const state = JSON.parse(data.get("agent-os-demo-v1")!) as {
    files: { path: string; content: string }[];
  };
  expect(state.files.find((file) => file.path === ".env")?.content).toBe(
    "secret",
  );
});

test("F7: exact UTF-8 admission refuses before the body is encoded", async () => {
  const data = new Map<string, string>();
  const demo = createDemoApi({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  await demo.updateRecoveryPolicy("x-canonical", [], true);
  await demo.create("Notes/euro.md", "€€"); // 2 UTF-16 units, 6 UTF-8 bytes
  await demo.createWorkspaceFile(
    "x-canonical",
    "euro.txt",
    new TextEncoder().encode("€€"),
  );
  const snapshot = await demo.createSnapshot("x-canonical", {
    cause: "fixture",
    actor: "tester",
  });

  const encoded: string[] = [];
  const Real = globalThis.TextEncoder;
  class Spy extends Real {
    encode(input?: string): Uint8Array {
      if (typeof input === "string") encoded.push(input);
      return super.encode(input);
    }
  }
  globalThis.TextEncoder = Spy as unknown as typeof TextEncoder;
  try {
    await expect(demo.noteBounded("Notes/euro.md", 2)).rejects.toMatchObject({
      status: 413,
      data: { code: "NOTE_TOO_LARGE", size: 6, limit: 2 },
    });
    await expect(
      demo.fileBounded("x-canonical", "Notes/euro.md", 2),
    ).rejects.toMatchObject({
      status: 413,
      data: { code: "FILE_TOO_LARGE", size: 6, limit: 2 },
    });
    await expect(
      demo.fileBounded("x-canonical", "euro.txt", 2),
    ).rejects.toMatchObject({
      status: 413,
      data: { code: "FILE_TOO_LARGE", size: 6, limit: 2 },
    });
    await expect(
      demo.snapshotFileBounded("x-canonical", snapshot.id, "euro.txt", 2),
    ).rejects.toMatchObject({
      status: 413,
      data: { code: "SNAPSHOT_FILE_TOO_LARGE", size: 6, limit: 2 },
    });
    expect((await demo.noteMetadata("Notes/euro.md")).size).toBe(6);
    expect((await demo.fileMetadata("x-canonical", "Notes/euro.md")).size).toBe(
      6,
    );
    expect((await demo.fileMetadata("x-canonical", "euro.txt")).size).toBe(6);
    expect(
      (await demo.snapshotFileMetadata("x-canonical", snapshot.id, "euro.txt"))
        .size,
    ).toBe(6);
  } finally {
    globalThis.TextEncoder = Real;
  }
  expect(encoded).not.toContain("€€");
});

test("F7: understated stored sizes are derived from content, not trusted", async () => {
  const data = new Map<string, string>();
  const demo = createDemoApi({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  await demo.updateRecoveryPolicy("x-canonical", [], true);
  await demo.createWorkspaceFile(
    "x-canonical",
    "multi.txt",
    new TextEncoder().encode("€€"),
  );
  const snapshot = await demo.createSnapshot("x-canonical", {
    cause: "fixture",
    actor: "tester",
  });
  const state = JSON.parse(data.get("agent-os-demo-v1")!) as {
    files: { path: string; size: number }[];
    history: { files: { path: string; size: number }[] }[];
  };
  for (const file of state.files) if (file.path === "multi.txt") file.size = 1;
  for (const entry of state.history)
    for (const file of entry.files)
      if (file.path === "multi.txt") file.size = 1;
  data.set("agent-os-demo-v1", JSON.stringify(state));

  const reloaded = createDemoApi({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  // The understated size must not turn the stored state into an invalid one.
  const listed = await reloaded.files("x-canonical");
  expect(listed.find((file) => file.path === "multi.txt")?.size).toBe(6);
  await expect(
    reloaded.fileBounded("x-canonical", "multi.txt", 2),
  ).rejects.toMatchObject({ status: 413, data: { size: 6, limit: 2 } });
  await expect(
    reloaded.snapshotFileBounded("x-canonical", snapshot.id, "multi.txt", 2),
  ).rejects.toMatchObject({ status: 413, data: { size: 6, limit: 2 } });
});

test("F7: legacy note reads enforce the default cap in bytes, not characters", async () => {
  const data = new Map<string, string>();
  const demo = createDemoApi({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  await demo.updateRecoveryPolicy("x-canonical", [], true);
  await demo.files("x-canonical"); // force the fixture state to be written
  const state = JSON.parse(data.get("agent-os-demo-v1")!) as {
    notes: { path: string; content: string; revision: string }[];
  };
  // 3 Mi UTF-16 units (~9 MiB UTF-8): under the character test, over the byte cap.
  state.notes.push({
    path: "legacy-big.md",
    content: "€".repeat(3 * 1024 * 1024),
    revision: "legacy-big",
  });
  data.set("agent-os-demo-v1", JSON.stringify(state));
  const reloaded = createDemoApi({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  await expect(reloaded.note("legacy-big.md")).rejects.toMatchObject({
    status: 413,
    data: { code: "NOTE_TOO_LARGE", size: 9 * 1024 * 1024 },
  });
});
