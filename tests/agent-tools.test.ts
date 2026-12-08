import { afterEach, beforeEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_TOOLS, runTool } from "../server/agent-tools.js";
import type { Gate } from "../server/agent-tools.js";
import { Policy } from "../server/policy.js";
import { ApiError, Store } from "../server/store.js";
import type { AgentToolId } from "../shared/types.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-agent-tools";
/** Matches the `agent:<driver>:<profile>` principal shape. */
const ALLOWED = "agent:hermes-local:researcher";
const STRANGER = "agent:hermes-local:stranger";
/** Read grant on exactly one note, for the search-filtering test. */
const SCOPED = "agent:hermes-local:scoped";

let dataRoot: string;
let store: Store;
let policy: Policy;
let ctx: { workspaceRoot: string; principal: string; gate: Gate };

beforeEach(async () => {
  await fs.mkdir(SCRATCH, { recursive: true });
  dataRoot = await fs.mkdtemp(join(SCRATCH, "agent-os-agent-tools-"));
  store = new Store(dataRoot);
  await store.init();
  await fs.mkdir(join(store.workspaceRoot, "Projects"), { recursive: true });
  await fs.writeFile(
    join(store.workspaceRoot, "Projects", "alpha.md"),
    "# Alpha\n\nThe launch budget lives here.\n",
  );
  policy = new Policy(store, WORKSPACE_ID);
  await policy.create({
    principal: ALLOWED,
    scope: {
      workspaceId: WORKSPACE_ID,
      globs: ["**"],
      notePaths: [],
      sessionId: null,
      taskId: null,
    },
    verbs: ["read"],
    note: "fixture read grant",
  });
  ctx = { workspaceRoot: store.workspaceRoot, principal: ALLOWED, gate: policy };
});

afterEach(async () => {
  await fs.rm(dataRoot, { recursive: true, force: true });
});

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );

test("date returns today (injected clock) and never calls the gate", async () => {
  const gate: Gate = {
    effective: async () => {
      throw new Error("the date tool must not call the gate");
    },
  };
  const result = await runTool(
    "date",
    {},
    { ...ctx, gate },
    { now: () => new Date("2026-12-08T12:00:00.000Z") },
  );
  expect(result.summary).toContain("2026-12-08");
  expect(result.content).toContain("2026-12-08");
  expect(result.sources).toEqual([]);
});

test("note_read on a fixture vault file returns content and one source", async () => {
  const result = await runTool("note_read", { path: "Projects/alpha.md" }, ctx);
  expect(result.content).toBe("# Alpha\n\nThe launch budget lives here.\n");
  expect(result.sources).toEqual([
    { path: "Projects/alpha.md", label: "Projects/alpha.md" },
  ]);
  expect(result.summary).toContain("Projects/alpha.md");
});

test("note_search finds a fixture hit", async () => {
  const result = await runTool("note_search", { query: "launch budget" }, ctx);
  expect(result.sources).toEqual([
    { path: "Projects/alpha.md", label: "Projects/alpha.md" },
  ]);
  expect(result.content).toContain("Projects/alpha.md:3:");
  expect(result.content).toContain("launch budget");
});

test("gate denial for a principal with no read grant throws", async () => {
  const error = await failure(
    runTool(
      "note_read",
      { path: "Projects/alpha.md" },
      { ...ctx, principal: STRANGER },
    ),
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(403);
});

test("unknown tool id throws 400", async () => {
  const error = await failure(runTool("shell" as AgentToolId, {}, ctx));
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(400);
});

test("note_search filters gate-denied hits: one denied hit returns the allowed hits, not 403", async () => {
  await fs.mkdir(join(store.workspaceRoot, "Restricted"), { recursive: true });
  await fs.writeFile(
    join(store.workspaceRoot, "Restricted", "secret.md"),
    "# Secret\n\nThe launch budget also lives here.\n",
  );
  await policy.create({
    principal: SCOPED,
    scope: {
      workspaceId: WORKSPACE_ID,
      globs: [],
      notePaths: ["Projects/alpha.md"],
      sessionId: null,
      taskId: null,
    },
    verbs: ["read"],
    note: "fixture scoped grant",
  });
  const result = await runTool(
    "note_search",
    { query: "launch budget" },
    { ...ctx, principal: SCOPED },
  );
  expect(result.summary).toContain("1 note search hit");
  expect(result.content).toContain("Projects/alpha.md:3:");
  expect(result.content).not.toContain("secret.md");
  expect(result.sources).toEqual([
    { path: "Projects/alpha.md", label: "Projects/alpha.md" },
  ]);
});

test("note_read returns at most 8000 characters", async () => {
  await fs.writeFile(
    join(store.workspaceRoot, "Projects", "big.md"),
    "x".repeat(10_000),
  );
  const result = await runTool("note_read", { path: "Projects/big.md" }, ctx);
  expect(result.content).toHaveLength(8000);
  expect(result.sources).toEqual([
    { path: "Projects/big.md", label: "Projects/big.md" },
  ]);
});

test("AGENT_TOOLS declares the three read-only tools with parameters", () => {
  expect(AGENT_TOOLS.map((tool) => tool.id)).toEqual([
    "note_search",
    "note_read",
    "date",
  ]);
  for (const tool of AGENT_TOOLS) {
    expect(tool.description).toEqual(expect.any(String));
    for (const parameter of Object.values(tool.parameters)) {
      expect(parameter.type).toEqual(expect.any(String));
      expect(parameter.description).toEqual(expect.any(String));
    }
  }
  expect(AGENT_TOOLS.find((tool) => tool.id === "note_search")?.parameters).toHaveProperty("query");
  expect(AGENT_TOOLS.find((tool) => tool.id === "note_read")?.parameters).toHaveProperty("path");
});
