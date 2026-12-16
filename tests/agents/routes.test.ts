import { afterEach, beforeEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Credentials } from "../../domain/agents/credentials.js";
import { Routes } from "../../domain/agents/routes.js";
import { Store } from "../../domain/core/store.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const MASTER = "test-master-secret-do-not-use-anywhere";

let dataRoot: string;
let store: Store;
let credentials: Credentials;
let routes: Routes;
let credentialId: string;

beforeEach(async () => {
  await fs.mkdir(SCRATCH, { recursive: true });
  dataRoot = await fs.mkdtemp(join(SCRATCH, "agent-os-routes-"));
  store = new Store(dataRoot);
  await store.init();
  credentials = new Credentials(store, MASTER);
  routes = new Routes(store, credentials);
  credentialId = (
    await credentials.create({
      provider: "openrouter",
      kind: "api_key",
      label: "OpenRouter",
      secret: "sk-or-abcdefgh1234",
    })
  ).id;
});

afterEach(async () => {
  await fs.rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

const route = (over: Record<string, unknown> = {}) =>
  routes.create({
    name: "general",
    description: "Default general-purpose agentic execution",
    credentialId,
    model: "openrouter/auto",
    params: {},
    fallbackRouteIds: [],
    ...over,
  } as never);

test("a route requires an existing credential", async () => {
  await expect(route({ credentialId: "nope" })).rejects.toMatchObject({
    status: 400,
    code: "credential-missing",
  });
});

test("the description is mandatory because it is the routing signal", async () => {
  await expect(route({ description: "   " })).rejects.toMatchObject({
    status: 400,
  });
});

test("route names are unique", async () => {
  await route();
  await expect(route()).rejects.toMatchObject({
    status: 409,
    code: "route-name-taken",
  });
});

test("a fallback must exist, cannot be itself, and cannot form a cycle", async () => {
  const first = await route({ name: "a", fallbackRouteIds: [] });
  const second = await route({ name: "b", fallbackRouteIds: [first.id] });

  await expect(
    route({ name: "c", fallbackRouteIds: ["missing"] }),
  ).rejects.toMatchObject({
    status: 400,
    code: "fallback-missing",
  });
  await expect(
    routes.update(first.id, { fallbackRouteIds: [first.id] } as never),
  ).rejects.toMatchObject({ status: 400, code: "fallback-self" });
  await expect(
    routes.update(first.id, { fallbackRouteIds: [second.id] } as never),
  ).rejects.toMatchObject({ status: 400, code: "fallback-cycle" });
});

test("a placeholder credential can carry a route so an import can be complete", async () => {
  const placeholder = await credentials.placeholder(
    "anthropic",
    "Imported (needs key)",
  );
  const imported = await route({
    name: "review",
    credentialId: placeholder.id,
    model: "claude-sonnet-4-5",
  });
  expect(imported.credentialId).toBe(placeholder.id);
});

test("editing a route keeps its id, preserves createdAt, and advances updatedAt", async () => {
  const created = await route();
  // updatedAt is ms-resolution; wait so the bump cannot equal createTime.
  await new Promise((resolve) => setTimeout(resolve, 15));
  const updated = await routes.update(created.id, {
    model: "openrouter/anthropic/claude",
  } as never);
  expect(updated.id).toBe(created.id);
  expect(updated.model).toBe("openrouter/anthropic/claude");
  expect(updated.createdAt).toBe(created.createdAt);
  expect(updated.updatedAt).not.toBe(created.updatedAt);
});

test("route name, description and model are length-bounded with fixed messages", async () => {
  await expect(route({ name: "r".repeat(101) })).rejects.toMatchObject({
    status: 400,
    code: "name-too-long",
  });
  await expect(route({ description: "d".repeat(4001) })).rejects.toMatchObject({
    status: 400,
    code: "description-too-long",
  });
  await expect(route({ model: "m".repeat(201) })).rejects.toMatchObject({
    status: 400,
    code: "model-too-long",
  });
  await route({ name: "bounds-ok" });
});

test("removing a route repairs references so no fallback dangles", async () => {
  const first = await route({ name: "a" });
  const second = await route({ name: "b", fallbackRouteIds: [first.id] });
  await routes.remove(first.id);
  const remaining = await routes.get(second.id);
  expect(remaining?.fallbackRouteIds).toEqual([]);
});
