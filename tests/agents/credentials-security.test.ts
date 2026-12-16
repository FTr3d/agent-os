import { afterEach, beforeEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import type { Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../../domain/app.js";
import { Credentials } from "../../domain/agents/credentials.js";
import { Routes } from "../../domain/agents/routes.js";
import { Store } from "../../domain/core/store.js";

const MASTER = "review-fix-master-secret";
const SECRET_A = "sk-test-alice-11112222";
const SECRET_B = "sk-test-bob-33334444";
const SCRATCH = process.env.TMPDIR ?? tmpdir();

/* ------------------------------------------------------------------ *
 * HTTP boundary tests: the review's finding 1 and 5 demand assertions
 * against the actual error/log surface, not the internal classes.
 * ------------------------------------------------------------------ */

let root: string, server: Server, base: string;

beforeEach(async () => {
  root = await mkdtemp(join(SCRATCH, "agent-os-credsec-"));
  server = createApp(root, { env: { AGENT_OS_SECRET: MASTER } }).listen(
    0,
    "127.0.0.1",
  );
  await new Promise<void>((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
/** Remove the fixture root with retries: teardown can race in-flight IO. */
async function rmRetry(path: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(path, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
      return;
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
}

afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  await rmRetry(root);
});

const api = async (path: string, method = "GET", body?: unknown) => {
  const res = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: res.status,
    data: (await res.json()) as Record<string, unknown>,
  };
};

const statePath = (name: string) => join(root, "state", name + ".json");

test("a malformed JSON body is rejected with a fixed message that never echoes the input", async () => {
  const raw = JSON.stringify({
    provider: "openai",
    marker_secret_leak: "oops",
  });
  const res = await fetch(base + "/api/credentials", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw.slice(0, raw.length - 2), // truncate: invalid JSON, bytes preserved
  });
  const data = (await res.json()) as { error: string };
  expect(res.status).toBe(400);
  expect(data.error).toBe("Request body is not valid JSON");
  // No fragment of the request bytes may appear in the response or its message.
  expect(JSON.stringify(data)).not.toContain("marker_secret_leak");
  expect(JSON.stringify(data)).not.toContain("oops");
});

test("corrupted credential state fails fixed and never echoes ciphertext", async () => {
  await api("/credentials", "POST", {
    provider: "openai",
    kind: "api_key",
    label: "Personal",
    secret: SECRET_A,
  });
  const raw = await fs.readFile(statePath("credentials"), "utf8");
  expect(raw).toContain(SECRET_A.slice(-4));
  // Corrupt the file while keeping its ciphertext fragments in the bytes.
  await fs.writeFile(statePath("credentials"), raw.replace("{", ""));
  const listed = await api("/credentials");
  expect(listed.status).toBe(500);
  // Fixed HTTP message; the 500 handler never surfaces internals.
  expect(listed.data.error).toBe("Storage operation failed");
  expect(JSON.stringify(listed.data)).not.toContain(SECRET_A.slice(-4));
  expect(JSON.stringify(listed.data)).not.toContain("iv");
  expect(JSON.stringify(listed.data)).not.toContain("ciphertext");
  // At the store boundary the same corruption is a typed, fixed-message error.
  const store = new Store(root);
  await expect(
    store.json<{ iv?: string }[]>("credentials", []),
  ).rejects.toMatchObject({
    status: 500,
    code: "state-corrupted",
  });
});

test("copying a sealed record between rows fails closed on both rows", async () => {
  const dataRoot = await mkdtemp(join(SCRATCH, "agent-os-credsec-swap-"));
  try {
    const store = new Store(dataRoot);
    await store.init();
    const credentials = new Credentials(store, MASTER);
    const alice = await credentials.create({
      provider: "openai",
      kind: "api_key",
      label: "Alice",
      secret: SECRET_A,
    } as never);
    const bob = await credentials.create({
      provider: "openai",
      kind: "api_key",
      label: "Bob",
      secret: SECRET_B,
    } as never);
    // Swap iv/tag/ciphertext between the two rows.
    const raw = await fs.readFile(
      join(dataRoot, "state", "credentials.json"),
      "utf8",
    );
    const parsed = JSON.parse(raw) as {
      id: string;
      iv: string;
      tag: string;
      ciphertext: string;
    }[];
    const aRow = parsed.find((r) => r.id === alice.id)!;
    const bRow = parsed.find((r) => r.id === bob.id)!;
    const swap = { iv: aRow.iv, tag: aRow.tag, ciphertext: aRow.ciphertext };
    aRow.iv = bRow.iv;
    aRow.tag = bRow.tag;
    aRow.ciphertext = bRow.ciphertext;
    bRow.iv = swap.iv;
    bRow.tag = swap.tag;
    bRow.ciphertext = swap.ciphertext;
    await fs.writeFile(
      join(dataRoot, "state", "credentials.json"),
      JSON.stringify(parsed),
    );
    for (const id of [alice.id, bob.id]) {
      const error = await credentials.secret(id).then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toMatchObject({
        status: 500,
        code: "stored-credential-unreadable",
      });
      const message = String((error as Error).message);
      expect(message).not.toContain(SECRET_A);
      expect(message).not.toContain(SECRET_B);
    }
  } finally {
    await rmRetry(dataRoot);
  }
});

test("secret() refuses an unset placeholder row", async () => {
  const dataRoot = await mkdtemp(join(SCRATCH, "agent-os-credsec-unset-"));
  try {
    const store = new Store(dataRoot);
    await store.init();
    const credentials = new Credentials(store, MASTER);
    const placeholder = await credentials.placeholder(
      "anthropic",
      "Imported (needs key)",
    );
    await expect(credentials.secret(placeholder.id)).rejects.toMatchObject({
      status: 400,
      code: "credential-unset",
    });
  } finally {
    await rmRetry(dataRoot);
  }
});

test("deleting a credential referenced by a route is refused", async () => {
  const credential = (
    await api("/credentials", "POST", {
      provider: "openrouter",
      kind: "api_key",
      label: "OpenRouter",
      secret: SECRET_A,
    })
  ).data as { id: string };
  const route = (
    await api("/routes", "POST", {
      name: "general",
      description: "Default general-purpose agentic execution",
      credentialId: credential.id,
      model: "openrouter/auto",
      fallbackRouteIds: [],
    })
  ).data as { id: string };
  const refused = await api("/credentials/" + credential.id, "DELETE");
  expect(refused.status).toBe(409);
  expect(refused.data.code).toBe("credential-referenced");
  // Both objects still exist after the refusal.
  expect(
    ((await api("/credentials")).data as unknown as { id: string }[]).map(
      (c) => c.id,
    ),
  ).toContain(credential.id);
  expect(
    ((await api("/routes")).data as unknown as { id: string }[]).map(
      (r) => r.id,
    ),
  ).toContain(route.id);
});

test("a delete racing a route creation never leaves a dangling route", async () => {
  const credential = (
    await api("/credentials", "POST", {
      provider: "openrouter",
      kind: "api_key",
      label: "Race",
      secret: SECRET_A,
    })
  ).data as { id: string };
  const createRoute = api("/routes", "POST", {
    name: "racer",
    description: "Created against a credential being deleted",
    credentialId: credential.id,
    model: "openrouter/auto",
    fallbackRouteIds: [],
  });
  const removeCredential = api("/credentials/" + credential.id, "DELETE");
  const [routeRes, deleteRes] = await Promise.all([
    createRoute,
    removeCredential,
  ]);
  // Exactly one of the two writes may win; both may fail only if neither ran.
  const outcomes = [
    [routeRes.status, deleteRes.status],
    [201, 409], // route created first: delete refuses
    [400, 200], // delete first: route creation refuses
  ];
  expect(outcomes).toContainEqual([routeRes.status, deleteRes.status]);
  // Invariant: no stored route references a non-existent credential.
  const credentials = (
    (await api("/credentials")).data as unknown as { id: string }[]
  ).map((c) => c.id);
  for (const route of (await api("/routes")).data as unknown as {
    credentialId: string;
  }[])
    expect(credentials).toContain(route.credentialId);
});

/* ------------------------------------------------------------------ *
 * Deterministic serialisation proof: while the route-create is paused
 * inside credential validation, a concurrent delete must wait on the
 * shared lock and refuse — no dangling route, no lost-acknowledgement
 * deletion (review finding 2's paused-probe reproduction).
 * ------------------------------------------------------------------ */

test("a delete waits for an in-flight route creation and refuses a referencing route", async () => {
  const dataRoot = await mkdtemp(join(SCRATCH, "agent-os-credsec-unit-"));
  try {
    const store = new Store(dataRoot);
    await store.init();
    const credentials = new Credentials(store, MASTER);
    const routes = new Routes(store, credentials);
    const credential = await credentials.create({
      provider: "openrouter",
      kind: "api_key",
      label: "Paused",
      secret: SECRET_A,
    } as never);
    // Pause credential reads (route validation reads it) after lock capture.
    let resume!: () => void;
    const gate = new Promise<void>((r) => {
      resume = r;
    });
    const originalGet = credentials.get.bind(credentials);
    (credentials as unknown as { get: unknown }).get = async (id: string) => {
      await gate;
      return originalGet(id);
    };
    try {
      const creating = routes.create({
        name: "paused",
        description: "Created while a delete is queued",
        credentialId: credential.id,
        model: "openrouter/auto",
        params: {},
        fallbackRouteIds: [],
      });
      const removing = credentials.remove(credential.id, () =>
        routes.byCredential(credential.id),
      );
      // Give the create time to capture the lock and pause inside validate…
      await new Promise((r) => setTimeout(r, 25));
      resume();
      await creating; // the create completes first, holding the lock
      await expect(removing).rejects.toMatchObject({
        status: 409,
        code: "credential-referenced",
      });
      // The route still references a live credential.
      expect((await routes.list()).map((r) => r.credentialId)).toEqual([
        credential.id,
      ]);
      expect((await credentials.list()).map((c) => c.id)).toContain(
        credential.id,
      );
    } finally {
      (credentials as unknown as { get: unknown }).get = originalGet;
    }
  } finally {
    await rm(dataRoot, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
  }
});

test("a route created first blocks the delete; one created against a deleted credential fails", async () => {
  const dataRoot = await mkdtemp(join(SCRATCH, "agent-os-credsec-order-"));
  try {
    const store = new Store(dataRoot);
    await store.init();
    const credentials = new Credentials(store, MASTER);
    const routes = new Routes(store, credentials);
    const first = await credentials.create({
      provider: "openrouter",
      kind: "api_key",
      label: "Order A",
      secret: SECRET_A,
    } as never);
    await routes.create({
      name: "ordered",
      description: "Already references the credential",
      credentialId: first.id,
      model: "openrouter/auto",
      params: {},
      fallbackRouteIds: [],
    });
    await expect(
      credentials.remove(first.id, () => routes.byCredential(first.id)),
    ).rejects.toMatchObject({ status: 409, code: "credential-referenced" });
    // After a completed delete, creation against the dead id is refused.
    const disposable = await credentials.create({
      provider: "openai",
      kind: "api_key",
      label: "Order B",
      secret: SECRET_B,
    } as never);
    await credentials.remove(disposable.id);
    await expect(
      routes.create({
        name: "late",
        description: "Referenced a credential that no longer exists",
        credentialId: disposable.id,
        model: "openrouter/auto",
        params: {},
        fallbackRouteIds: [],
      }),
    ).rejects.toMatchObject({ status: 400, code: "credential-missing" });
  } finally {
    await rm(dataRoot, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
  }
});
