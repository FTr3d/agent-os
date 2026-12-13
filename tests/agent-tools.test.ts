import { afterEach, beforeEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_TOOLS, runTool } from "../server/agent-tools.js";
import type {
  AgentToolContext,
  Gate,
  ProposalSink,
  WriteGateLike,
} from "../server/agent-tools.js";
import type { GateRequest, GateResult } from "../server/gate.js";
import { Policy } from "../server/policy.js";
import { ApiError, Store } from "../server/store.js";
import type { AgentToolId, Proposal } from "../shared/types.js";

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
let ctx: AgentToolContext;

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
  ctx = {
    workspaceRoot: store.workspaceRoot,
    excludes: [],
    principal: ALLOWED,
    gate: policy,
  };
});

afterEach(async () => {
  await fs.rm(dataRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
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
  expect(result.summary).toContain("truncated to 8000 characters");
  expect(result.sources).toEqual([
    { path: "Projects/big.md", label: "Projects/big.md" },
  ]);
});

test("note_search never opens candidate files the gate denies", async () => {
  // A denied candidate over the search file-size cap would mark the result
  // truncated ("too-large" warning) if the engine opened it before checking
  // authorization. With a pre-open gate the file is never read at all.
  await fs.mkdir(join(store.workspaceRoot, "Restricted"), { recursive: true });
  await fs.writeFile(
    join(store.workspaceRoot, "Restricted", "huge.md"),
    "budget\n".repeat(200_000),
  );
  const result = await runTool(
    "note_search",
    { query: "budget" },
    { ...ctx, principal: STRANGER },
  );
  expect(result.summary).toContain("0 note search hits");
  expect(result.summary).not.toContain("truncated");
  expect(result.content).toBe("");
  expect(result.sources).toEqual([]);
});

test("Store.searchResult authorizes every candidate before opening it", async () => {
  await fs.mkdir(join(store.workspaceRoot, "Restricted"), { recursive: true });
  await fs.writeFile(
    join(store.workspaceRoot, "Restricted", "huge.md"),
    "budget\n".repeat(200_000),
  );
  const seen: string[] = [];
  const result = await store.searchResult("budget", {
    authorize: async (path) => {
      seen.push(path);
      return path === "Projects/alpha.md";
    },
  });
  expect(seen).toContain("Projects/alpha.md");
  expect(seen).toContain("Restricted/huge.md");
  expect(result.hits.map((hit) => hit.path)).toEqual(["Projects/alpha.md"]);
  // A pre-read skip leaves no "too-large" warning and no truncation behind.
  expect(result.warnings).toEqual([]);
  expect(result.truncated).toBe(false);
});

test("note_search keeps excluded matching notes out of results", async () => {
  await fs.mkdir(join(store.workspaceRoot, "Archive"), { recursive: true });
  await fs.writeFile(
    join(store.workspaceRoot, "Archive", "old.md"),
    "# Old\n\nThe launch budget record.\n",
  );
  const excluded = await runTool(
    "note_search",
    { query: "launch budget" },
    { ...ctx, excludes: ["Archive/**"] },
  );
  expect(excluded.content).toContain("Projects/alpha.md:3:");
  expect(excluded.content).not.toContain("Archive/old.md");
  expect(excluded.sources).toEqual([
    { path: "Projects/alpha.md", label: "Projects/alpha.md" },
  ]);
  // Control: the fixture does match when the folder is not excluded.
  const control = await runTool(
    "note_search",
    { query: "launch budget" },
    { ...ctx, excludes: [] },
  );
  expect(control.content).toContain("Archive/old.md");
});

test("note_read on a very large note still returns its first 8000 characters", async () => {
  await fs.writeFile(
    join(store.workspaceRoot, "Projects", "huge.md"),
    "y".repeat(5 * 1024 * 1024),
  );
  const result = await runTool("note_read", { path: "Projects/huge.md" }, ctx);
  expect(result.content).toBe("y".repeat(8000));
  expect(result.summary).toContain("truncated to 8000 characters");
});

test("note_read preserves multibyte characters across the prefix cap", async () => {
  // "€" is 3 UTF-8 bytes per code unit, so a 16 KiB read chunk splits one.
  await fs.writeFile(
    join(store.workspaceRoot, "Projects", "euro.md"),
    "€".repeat(9_000),
  );
  const result = await runTool("note_read", { path: "Projects/euro.md" }, ctx);
  expect(result.content).toBe("€".repeat(8000));
  expect(result.content).not.toContain("\uFFFD");
});

test("AGENT_TOOLS declares the read tools and the two tier-checked write tools", () => {
  expect(AGENT_TOOLS.map((tool) => tool.id)).toEqual([
    "note_search",
    "note_read",
    "date",
    "note_write",
    "note_propose",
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
  expect(AGENT_TOOLS.find((tool) => tool.id === "note_write")?.parameters).toHaveProperty(
    "baseRevision",
  );
  expect(AGENT_TOOLS.find((tool) => tool.id === "note_propose")?.parameters).toHaveProperty(
    "content",
  );
});

/* ------------------------------------------------------------------ *
 * The write tools and their tier gate. The tier lookup is a real Policy;
 * the writer and the queue are recording doubles so these tests prove the
 * routing (refuse / propose / write) rather than re-test the gate, which
 * tests/agent-writes.test.ts exercises end to end.
 * ------------------------------------------------------------------ */

function recordingWriter() {
  const calls: GateRequest[] = [];
  const writer: WriteGateLike & { calls: GateRequest[] } = {
    calls,
    write: async (request: GateRequest): Promise<GateResult> => {
      calls.push(request);
      return {
        ok: true,
        note: {
          path: request.path,
          content: request.content,
          revision: "revision-after-write",
        },
        created: request.baseRevision === null,
        revisionBefore: request.baseRevision ?? null,
      };
    },
  };
  return writer;
}

function recordingQueue() {
  const calls: {
    principal: string;
    sessionId: string;
    targetPath: string;
    content: string;
    baseRevision?: string | null;
    source: string;
  }[] = [];
  const queue: ProposalSink & { calls: typeof calls } = {
    calls,
    file: async (input) => {
      calls.push(input);
      const proposal: Proposal = {
        id: "proposal-1",
        key: `tool:${input.principal}:${input.targetPath}`,
        source: input.source,
        sessionId: input.sessionId,
        externalSessionId: "",
        principal: input.principal,
        title: `Edit ${input.targetPath}`,
        targetPath: input.targetPath,
        baseRevision: input.baseRevision ?? null,
        content: input.content,
        operation: "replace",
        digest: {
          summary: "",
          decisions: [],
          actions: [],
          toolCalls: 0,
          tools: [],
          files: [],
          noteRefs: [],
          outcome: "completed",
        },
        createdAt: "2026-12-13T00:00:00.000Z",
        status: "pending",
        decidedAt: null,
        appliedRevision: null,
        denial: null,
      };
      return { proposal, created: true };
    },
  };
  return queue;
}

const failureCode = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
};

test("a read-only workspace refuses note_write by name and writes nothing", async () => {
  await policy.setDefaultTier({ defaultTier: "read-only" });
  const writer = recordingWriter();
  const queue = recordingQueue();
  const error = await failureCode(
    runTool(
      "note_write",
      { path: "Projects/alpha.md", content: "# replaced\n", baseRevision: "r1" },
      { ...ctx, tiers: policy, writer, proposals: queue },
    ),
  );
  expect(error.status).toBe(403);
  expect(error.code).toBe("tool-tier-read-only");
  expect(error.message).toContain("read-only");
  expect(writer.calls).toEqual([]);
  expect(queue.calls).toEqual([]);
  expect(await fs.readFile(join(store.workspaceRoot, "Projects", "alpha.md"), "utf8")).toBe(
    "# Alpha\n\nThe launch budget lives here.\n",
  );
});

test("a read-only workspace refuses note_propose too: no change may enter the queue", async () => {
  await policy.setDefaultTier({ defaultTier: "read-only" });
  const queue = recordingQueue();
  const error = await failureCode(
    runTool(
      "note_propose",
      { path: "Projects/alpha.md", content: "# sneaky\n" },
      { ...ctx, tiers: policy, writer: recordingWriter(), proposals: queue },
    ),
  );
  expect(error.code).toBe("tool-tier-read-only");
  expect(queue.calls).toEqual([]);
});

test("propose files a proposal and writes nothing", async () => {
  const writer = recordingWriter();
  const queue = recordingQueue();
  const result = await runTool(
    "note_write",
    { path: "Projects/alpha.md", content: "# proposed\n", baseRevision: "r1" },
    { ...ctx, tiers: policy, writer, proposals: queue, sessionId: "chat-9" },
  );
  expect(writer.calls).toEqual([]);
  expect(queue.calls).toHaveLength(1);
  expect(queue.calls[0]).toEqual(
    expect.objectContaining({
      principal: ALLOWED,
      sessionId: "chat-9",
      targetPath: "Projects/alpha.md",
      content: "# proposed\n",
      baseRevision: "r1",
    }),
  );
  expect(result.summary).toContain("Filed proposal");
  expect(result.summary).toContain("nothing was written");
  expect(await fs.readFile(join(store.workspaceRoot, "Projects", "alpha.md"), "utf8")).toBe(
    "# Alpha\n\nThe launch budget lives here.\n",
  );
});

test("auto writes through the gate with exactly the revision the read returned", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer = recordingWriter();
  const queue = recordingQueue();
  const result = await runTool(
    "note_write",
    {
      path: "Projects/alpha.md",
      content: "# rewritten\n",
      baseRevision: "rev-from-read",
    },
    { ...ctx, tiers: policy, writer, proposals: queue },
  );
  expect(queue.calls).toEqual([]);
  expect(writer.calls).toHaveLength(1);
  expect(writer.calls[0]).toEqual(
    expect.objectContaining({
      principal: ALLOWED,
      verb: "write",
      path: "Projects/alpha.md",
      baseRevision: "rev-from-read",
      content: "# rewritten\n",
    }),
  );
  expect(result.summary).toContain("Wrote Projects/alpha.md");
});

test("note_propose files even where note_write would write immediately", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer = recordingWriter();
  const queue = recordingQueue();
  const result = await runTool(
    "note_propose",
    { path: "Projects/alpha.md", content: "# ask first\n" },
    { ...ctx, tiers: policy, writer, proposals: queue },
  );
  expect(writer.calls).toEqual([]);
  expect(queue.calls).toHaveLength(1);
  expect(result.summary).toContain("Filed proposal");
});

test("an auto write refuses to overwrite a note without its revision", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer = recordingWriter();
  const error = await failureCode(
    runTool(
      "note_write",
      { path: "Projects/alpha.md", content: "# unchecked\n" },
      { ...ctx, tiers: policy, writer, proposals: recordingQueue() },
    ),
  );
  expect(error.status).toBe(409);
  expect(error.code).toBe("note-revision-required");
  expect(writer.calls).toEqual([]);
});

test("a brand-new note may be created without a base revision", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer = recordingWriter();
  await runTool(
    "note_write",
    { path: "Projects/new.md", content: "# new\n" },
    { ...ctx, tiers: policy, writer, proposals: recordingQueue() },
  );
  expect(writer.calls[0].baseRevision).toBeNull();
});

test("a denied auto write surfaces the policy reason as a named 403", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer: WriteGateLike = {
    write: async () => ({
      ok: false,
      reason: "denied",
      detail: "No grant covers Projects/alpha.md for this agent.",
    }),
  };
  const error = await failureCode(
    runTool(
      "note_write",
      { path: "Projects/alpha.md", content: "# no\n", baseRevision: "r1" },
      { ...ctx, tiers: policy, writer, proposals: recordingQueue() },
    ),
  );
  expect(error.status).toBe(403);
  expect(error.code).toBe("tool-write-denied");
  expect(error.message).toContain("No grant");
});

test("a conflict from the gate is a 409, never a silent overwrite", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer: WriteGateLike = {
    write: async () => ({
      ok: false,
      reason: "conflict",
      detail: "The note changed since this proposal was created. Nothing was written.",
    }),
  };
  const error = await failureCode(
    runTool(
      "note_write",
      { path: "Projects/alpha.md", content: "# stale\n", baseRevision: "r-old" },
      { ...ctx, tiers: policy, writer, proposals: recordingQueue() },
    ),
  );
  expect(error.status).toBe(409);
  expect(error.code).toBe("tool-write-conflict");
});

test("a write tool with no configured writer or queue fails closed by name", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const error = await failureCode(
    runTool("note_write", { path: "Projects/new.md", content: "# x\n" }, ctx),
  );
  expect(error.code).toBe("agent-writes-unconfigured");
  await policy.setDefaultTier({ defaultTier: "propose" });
  const proposed = await failureCode(
    runTool("note_propose", { path: "Projects/new.md", content: "# x\n" }, ctx),
  );
  expect(proposed.code).toBe("agent-writes-unconfigured");
});

