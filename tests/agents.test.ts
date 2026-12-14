import { afterEach, beforeEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agents } from "../server/agents.js";
import { ApiError, Store } from "../server/store.js";
import type { AgentConfig, AgentToolId } from "../shared/types.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();

let dataRoot: string;
let store: Store;

beforeEach(async () => {
  await fs.mkdir(SCRATCH, { recursive: true });
  dataRoot = await fs.mkdtemp(join(SCRATCH, "agent-os-agents-"));
  store = new Store(dataRoot);
  await store.init();
});

afterEach(async () => {
  await fs.rm(dataRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const input = (
  over: Partial<Omit<AgentConfig, "id" | "createdAt" | "updatedAt">> = {},
) => ({
  name: "Researcher",
  driver: "hermes-local" as const,
  model: "kimi-k2",
  baseUrl: "",
  systemPrompt: "You research the notes vault.",
  playbook: "1. Search. 2. Read. 3. Summarize.",
  tools: ["note_search", "note_read"] as AgentToolId[],
  ...over,
});

test("create/get round-trip", async () => {
  const agents = new Agents(store);
  const created = await agents.create(input());
  expect(created.id).toEqual(expect.any(String));
  expect(created).toMatchObject({
    name: "Researcher",
    driver: "hermes-local",
    model: "kimi-k2",
    baseUrl: "",
    tools: ["note_search", "note_read"],
  });
  expect(created.createdAt).toBe(created.updatedAt);
  expect(await agents.get(created.id)).toEqual(created);
  expect(await agents.get("missing-id")).toBeUndefined();
  expect(await agents.list()).toEqual([created]);
});

test("update changes updatedAt and persists across re-instantiation", async () => {
  const created = await new Agents(store).create(input());
  // updatedAt is a wall-clock ISO string; give the clock room to advance.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const updated = await new Agents(store).update(created.id, {
    name: "Archivist",
    model: "qwen3-max",
  });
  expect(updated.updatedAt).not.toBe(created.updatedAt);
  expect(updated.createdAt).toBe(created.createdAt);
  expect(updated.name).toBe("Archivist");
  expect(updated.model).toBe("qwen3-max");
  expect(updated.systemPrompt).toBe(created.systemPrompt);
  const revived = await new Agents(new Store(dataRoot)).get(created.id);
  expect(revived).toEqual(updated);
});

test("update on unknown id throws ApiError 404", async () => {
  const agents = new Agents(store);
  const failure = await agents
    .update("missing-id", { name: "Ghost" })
    .then(
      () => null,
      (error: unknown) => error,
    );
  expect(failure).toBeInstanceOf(ApiError);
  expect((failure as ApiError).status).toBe(404);
});

test("remove on unknown id throws ApiError 404", async () => {
  const agents = new Agents(store);
  const failure = await agents
    .remove("missing-id")
    .then(
      () => null,
      (error: unknown) => error,
    );
  expect(failure).toBeInstanceOf(ApiError);
  expect((failure as ApiError).status).toBe(404);
});

test("remove deletes the config", async () => {
  const agents = new Agents(store);
  const created = await agents.create(input());
  await agents.remove(created.id);
  expect(await agents.get(created.id)).toBeUndefined();
  expect(await agents.list()).toEqual([]);
});

test("create rejects an empty name", async () => {
  const agents = new Agents(store);
  const failure = await agents
    .create(input({ name: "" }))
    .then(
      () => null,
      (error: unknown) => error,
    );
  expect(failure).toBeInstanceOf(ApiError);
  expect((failure as ApiError).status).toBe(400);
});

test("create rejects openai-compatible with empty baseUrl", async () => {
  const agents = new Agents(store);
  const failure = await agents
    .create(input({ driver: "openai-compatible", baseUrl: "" }))
    .then(
      () => null,
      (error: unknown) => error,
    );
  expect(failure).toBeInstanceOf(ApiError);
  expect((failure as ApiError).status).toBe(400);
});

test("overlapping updates serialize: the second observes the first's write", async () => {
  const agents = new Agents(store);
  const created = await agents.create(input());
  const [first, second] = await Promise.all([
    agents.update(created.id, { name: "First" }),
    agents.update(created.id, { model: "second-model" }),
  ]);
  expect(first.name).toBe("First");
  expect(second.name).toBe("First");
  expect(second.model).toBe("second-model");
  const persisted = await new Agents(new Store(dataRoot)).get(created.id);
  expect(persisted).toMatchObject({
    name: "First",
    model: "second-model",
  });
});

test("overlapping creates both persist", async () => {
  const agents = new Agents(store);
  const [one, two] = await Promise.all([
    agents.create(input({ name: "One" })),
    agents.create(input({ name: "Two" })),
  ]);
  expect(one.id).not.toBe(two.id);
  expect((await agents.list()).map((agent) => agent.name).sort()).toEqual([
    "One",
    "Two",
  ]);
});

test("an update overlapping a remove observes the remove instead of restoring it", async () => {
  const agents = new Agents(store);
  const created = await agents.create(input());
  const removal = agents.remove(created.id);
  const failure = await agents
    .update(created.id, { name: "Ghost" })
    .then(
      () => null,
      (error: unknown) => error,
    );
  await removal;
  expect(failure).toBeInstanceOf(ApiError);
  expect((failure as ApiError).status).toBe(404);
  expect(await agents.list()).toEqual([]);
});
