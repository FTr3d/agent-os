import { afterEach, beforeEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Credentials } from "../../domain/agents/credentials.js";
import { Routes } from "../../domain/agents/routes.js";
import { Store } from "../../domain/core/store.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const MASTER = "test-master-secret-do-not-use-anywhere";
const SECRET = "sk-test-abcdefghijklmnop1234";

let dataRoot: string;
let store: Store;
let credentials: Credentials;

beforeEach(async () => {
  await fs.mkdir(SCRATCH, { recursive: true });
  dataRoot = await fs.mkdtemp(join(SCRATCH, "agent-os-credentials-"));
  store = new Store(dataRoot);
  await store.init();
  credentials = new Credentials(store, MASTER);
});

afterEach(async () => {
  await fs.rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

const create = (over: Record<string, unknown> = {}) =>
  credentials.create({
    provider: "openai",
    kind: "api_key",
    label: "Personal",
    secret: SECRET,
    ...over,
  } as never);

test("a created credential is listed without its secret", async () => {
  const created = await create();
  expect(created.set).toBe(true);
  expect(created.last4).toBe("1234");
  expect(JSON.stringify(created)).not.toContain(SECRET);
});

test("the secret is not on disk in plaintext and opens with the master secret", async () => {
  const created = await create();
  const raw = await fs.readFile(
    join(dataRoot, "state", "credentials.json"),
    "utf8",
  );
  expect(raw).not.toContain(SECRET);
  expect(await credentials.secret(created.id)).toBe(SECRET);
});

test("a different master secret fails closed instead of returning garbage", async () => {
  const created = await create();
  const other = new Credentials(store, "a-different-master-secret");
  await expect(other.secret(created.id)).rejects.toMatchObject({ status: 500 });
});

test("an instance with no master secret refuses to store anything", async () => {
  const unconfigured = new Credentials(store, undefined);
  await expect(
    unconfigured.create({
      provider: "openai",
      kind: "api_key",
      label: "No key",
      secret: SECRET,
    } as never),
  ).rejects.toMatchObject({ status: 500 });
});

test("rotating replaces the sealed secret and the last-four marker", async () => {
  const created = await create();
  const rotated = await credentials.update(created.id, {
    secret: "sk-new-key-wxyz",
  });
  expect(rotated.last4).toBe("wxyz");
  expect(await credentials.secret(created.id)).toBe("sk-new-key-wxyz");
});

test("the same provider and label cannot be duplicated", async () => {
  await create();
  await expect(create()).rejects.toMatchObject({ status: 409 });
});

test("a placeholder row is visible, unset, and never pretends to hold a secret", async () => {
  const placeholder = await credentials.placeholder(
    "anthropic",
    "Imported (needs key)",
  );
  expect(placeholder.set).toBe(false);
  expect(await credentials.isSet(placeholder.id)).toBe(false);
  expect((await credentials.list()).map((entry) => entry.id)).toContain(
    placeholder.id,
  );
});

test("removing a credential drops it from the list", async () => {
  const created = await create();
  await credentials.remove(created.id);
  expect(await credentials.list()).toEqual([]);
  await expect(credentials.remove(created.id)).rejects.toMatchObject({
    status: 404,
  });
});

test("renaming to another credential's provider+label is refused", async () => {
  const first = await create({ label: "First" });
  const second = await credentials.create({
    provider: "openai",
    kind: "api_key",
    label: "Second",
    secret: SECRET,
  } as never);
  await expect(
    credentials.update(second.id, { label: "First" }),
  ).rejects.toMatchObject({ status: 409 });
  // Renaming to a free label on its own provider still works.
  const renamed = await credentials.update(first.id, { label: "Primary" });
  expect(renamed.label).toBe("Primary");
});

test("credential labels are length-bounded", async () => {
  await expect(create({ label: "x".repeat(101) })).rejects.toMatchObject({
    status: 400,
    code: "label-too-long",
  });
  const created = await create();
  await expect(
    credentials.update(created.id, { label: "y".repeat(101) }),
  ).rejects.toMatchObject({ status: 400, code: "label-too-long" });
});

test("a referencing credential cannot be deleted while a route points at it", async () => {
  const created = await create();
  const routes = new Routes(store, credentials);
  await routes.create({
    name: "bound",
    description: "Holds the credential",
    credentialId: created.id,
    model: "openrouter/auto",
    params: {},
    fallbackRouteIds: [],
  });
  await expect(
    credentials.remove(created.id, () => routes.byCredential(created.id)),
  ).rejects.toMatchObject({ status: 409, code: "credential-referenced" });
});
