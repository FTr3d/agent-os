import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../domain/app.js";
import {
  runTool,
  type AgentToolContext,
} from "../../domain/agents/agent-tools.js";
import type { Policy } from "../../domain/core/policy.js";
import type { WriteGate } from "../../domain/core/gate.js";
import type { Proposals } from "../../domain/agents/proposals.js";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import type {
  AgentPolicy,
  Note,
  Proposal,
  ProposalReview,
} from "../../shared/types.js";

/**
 * Write parity through the real stack: a real Store, a real WriteGate with
 * Recovery attached, and the HTTP routes. Every mutating capability is driven
 * twice against equivalent isolated fixtures — once as the hand path
 * (`PUT /api/file`, `POST /api/files`, the proposal review routes) and once as
 * the agent tool — and the two outcomes are asserted to be the same. The parity
 * claim is the write contract, not that the agent skips approval: each test
 * states the tier it runs under and expects that tier's outcome.
 *
 * The harness is the one `tests/agents/agent-writes.test.ts` uses, with two notes of
 * identical bytes: revisions are content hashes, so "same content" means the
 * same revision on both paths, which is what makes these assertions exact.
 */

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const PRINCIPAL = "agent:hermes-local:writer";
const SEED = "# Alpha\n\nFirst draft.\n";
const MANUAL = "Projects/manual.md";
const AGENT = "Projects/agent.md";
const STALE = "0".repeat(64);

let root: string;
let dataRoot: string;
let vault: string;
let server: Server;
let base: string;
let workspaceId: string;
let ctx: AgentToolContext;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  root = await mkdtemp(join(SCRATCH, "agent-os-write-parity-"));
  dataRoot = join(root, "data");
  vault = join(root, "vault");
  await mkdir(join(vault, "Projects"), { recursive: true });
  await writeFile(join(vault, MANUAL), SEED);
  await writeFile(join(vault, AGENT), SEED);
  seedReviewedPolicySync(dataRoot);
  const app = createApp(dataRoot, { workspaceRoot: vault });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const ready = (await (app.locals as { ready: Promise<unknown> }).ready) as {
    workspace: { id: string };
    policy: Policy;
    gate: WriteGate;
    proposals: Proposals;
  };
  workspaceId = ready.workspace.id;
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  ctx = {
    workspaceRoot: vault,
    excludes: [],
    principal: PRINCIPAL,
    sessionId: "chat-1",
    gate: ready.policy,
    tiers: ready.policy,
    writer: ready.gate,
    proposals: ready.proposals,
  };
  const granted = await call("/api/grants", "POST", {
    principal: PRINCIPAL,
    scope: {
      workspaceId,
      globs: ["**"],
      notePaths: [],
      sessionId: null,
      taskId: null,
    },
    verbs: ["read", "write", "append"],
    note: "agent-write-parity fixture",
  });
  expect(granted.status).toBe(201);
});

afterEach(async () => {
  if (server)
    await new Promise<void>((resolve) => server.close(() => resolve()));
  if (root)
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
});

async function call(path: string, method = "GET", body?: unknown) {
  const response = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return {
    status: response.status,
    data: data as Record<string, unknown> | null,
  };
}

type ToolRejection = { status: number; code?: string; message: string };

/** The agent path rejects by throwing; this turns that into an assertable row. */
async function rejection(run: Promise<unknown>): Promise<ToolRejection | null> {
  return run.then(
    () => null,
    (reason: unknown) => reason as ToolRejection,
  );
}

/** The hand path: the editor's GET. */
async function readNote(path: string): Promise<Note> {
  const answer = await call("/api/file?path=" + encodeURIComponent(path));
  expect(answer.status).toBe(200);
  return answer.data as unknown as Note;
}

/** The hand path: the editor's save (`PUT /api/file`, revision-checked). */
async function save(
  path: string,
  revision: string | undefined,
  content: string,
) {
  return call("/api/file", "PUT", { path, revision, content });
}

/** The hand path: creating a new note (`POST /api/files`). */
async function create(path: string, content: string) {
  return call("/api/files", "POST", { path, content });
}

/** The bytes on disk, independent of the store's view. */
const onDisk = (path: string) => readFile(join(vault, path), "utf8");

async function setDefault(tier: AgentPolicy["defaultTier"]) {
  const answer = await call("/api/agent-policy", "PUT", { defaultTier: tier });
  expect(answer.status).toBe(200);
  expect((answer.data as unknown as AgentPolicy).defaultTier).toBe(tier);
}

async function pendingProposals(): Promise<Proposal[]> {
  const answer = await call("/api/proposals?status=pending");
  expect(answer.status).toBe(200);
  return answer.data as unknown as Proposal[];
}

describe("write", () => {
  test("a valid revision writes the same bytes and revision on both paths", async () => {
    await setDefault("auto");
    const manualBefore = await readNote(MANUAL);
    const agentBefore = await readNote(AGENT);
    expect(manualBefore.revision).toBe(agentBefore.revision);
    const content = "# Alpha\n\nSecond draft.\n";

    const saved = await save(MANUAL, manualBefore.revision, content);
    expect(saved.status).toBe(200);
    const result = await runTool(
      "note_write",
      { path: AGENT, content, baseRevision: agentBefore.revision },
      ctx,
    );
    expect(result.summary).toContain(`Wrote ${AGENT}`);

    const manualAfter = await readNote(MANUAL);
    const agentAfter = await readNote(AGENT);
    expect(manualAfter.content).toBe(content);
    expect(agentAfter.content).toBe(content);
    expect(agentAfter.revision).toBe(manualAfter.revision);
    expect(manualAfter.revision).not.toBe(manualBefore.revision);
  });

  test("a stale revision is refused on both paths, with the same conflict", async () => {
    await setDefault("auto");
    const manualBefore = await readNote(MANUAL);
    const agentBefore = await readNote(AGENT);

    const saved = await save(MANUAL, STALE, "# Manual clobber\n");
    expect(saved.status).toBe(409);
    expect(String(saved.data?.error)).toMatch(/changed/i);
    const denied = await rejection(
      runTool(
        "note_write",
        { path: AGENT, content: "# Agent clobber\n", baseRevision: STALE },
        ctx,
      ),
    );
    expect(denied?.status).toBe(409);
    expect(denied?.code).toBe("tool-write-conflict");
    expect(denied?.message).toMatch(/changed/i);

    for (const [path, before] of [
      [MANUAL, manualBefore],
      [AGENT, agentBefore],
    ] as const) {
      const after = await readNote(path);
      expect(after.content).toBe(before.content);
      expect(after.revision).toBe(before.revision);
      expect(await onDisk(path)).toBe(SEED);
    }
  });

  test("an existing note with no revision at all is refused on both paths", async () => {
    await setDefault("auto");
    const manualBefore = await readNote(MANUAL);
    const agentBefore = await readNote(AGENT);

    // The UTF-8 body carries no `revision` field: the route refuses rather
    // than deriving one, so a hand save can never be last-writer-wins.
    const saved = await save(MANUAL, undefined, "# Unchecked\n");
    expect(saved.status).toBe(400);
    expect(String(saved.data?.error)).toMatch(/revision is required/);

    const denied = await rejection(
      runTool("note_write", { path: AGENT, content: "# Unchecked\n" }, ctx),
    );
    expect(denied?.status).toBe(409);
    expect(denied?.code).toBe("note-revision-required");

    expect(await onDisk(MANUAL)).toBe(SEED);
    expect(await onDisk(AGENT)).toBe(SEED);
    expect((await readNote(MANUAL)).revision).toBe(manualBefore.revision);
    expect((await readNote(AGENT)).revision).toBe(agentBefore.revision);
  });

  test("a new note with no revision is created by both paths", async () => {
    await setDefault("auto");
    const content = "# Fresh\n\nA new note.\n";
    const manualPath = "Projects/manual-new.md";
    const agentPath = "Projects/agent-new.md";

    const created = await create(manualPath, content);
    expect(created.status).toBe(201);
    const result = await runTool(
      "note_write",
      { path: agentPath, content },
      ctx,
    );
    expect(result.summary).toContain(`Created ${agentPath}`);

    const manual = await readNote(manualPath);
    const agent = await readNote(agentPath);
    expect(manual.content).toBe(content);
    expect(agent.content).toBe(content);
    expect(agent.revision).toBe(manual.revision);
    expect(await onDisk(manualPath)).toBe(content);
    expect(await onDisk(agentPath)).toBe(content);
  });

  test("a failed write leaves the previous content and revision intact", async () => {
    await setDefault("auto");
    const manualBefore = await readNote(MANUAL);
    const agentBefore = await readNote(AGENT);

    expect((await save(MANUAL, STALE, "# Clobber\n")).status).toBe(409);
    await rejection(
      runTool(
        "note_write",
        { path: AGENT, content: "# Clobber\n", baseRevision: STALE },
        ctx,
      ),
    );

    for (const [path, before] of [
      [MANUAL, manualBefore],
      [AGENT, agentBefore],
    ] as const) {
      const after = await readNote(path);
      expect(after).toEqual(
        expect.objectContaining({
          path,
          content: before.content,
          revision: before.revision,
        }),
      );
      expect(await onDisk(path)).toBe(before.content);
    }
  });
});

describe("proposal", () => {
  test("note_propose never mutates the note, even where the tier would write", async () => {
    await setDefault("auto");
    const before = await readNote(AGENT);
    const content = "# Proposed\n";

    const filed = await runTool(
      "note_propose",
      { path: AGENT, content, baseRevision: before.revision },
      ctx,
    );
    expect(filed.summary).toContain("Filed proposal");

    const after = await readNote(AGENT);
    expect(after.content).toBe(before.content);
    expect(after.revision).toBe(before.revision);
    expect(await onDisk(AGENT)).toBe(SEED);

    const [proposal] = await pendingProposals();
    expect(proposal.targetPath).toBe(AGENT);
    expect(proposal.status).toBe("pending");
    expect(proposal.content).toBe(content);
    expect(proposal.baseRevision).toBe(before.revision);
  });

  test("omitting baseRevision binds the proposal to the note's revision at creation", async () => {
    await setDefault("auto");
    const before = await readNote(AGENT);

    await runTool(
      "note_propose",
      { path: AGENT, content: "# Bound to the current revision\n" },
      ctx,
    );

    const [proposal] = await pendingProposals();
    expect(proposal.targetPath).toBe(AGENT);
    expect(proposal.baseRevision).toBe(before.revision);
    expect((await readNote(AGENT)).revision).toBe(before.revision);
  });

  test("approval applies the same revision-checked write as the hand path", async () => {
    await setDefault("auto");
    const before = await readNote(AGENT);
    const manualBefore = await readNote(MANUAL);
    expect(manualBefore.revision).toBe(before.revision);
    const content = "# Alpha\n\nApproved replacement.\n";

    await runTool(
      "note_propose",
      { path: AGENT, content, baseRevision: before.revision },
      ctx,
    );
    const [proposal] = await pendingProposals();
    const review = await call(
      `/api/proposals/${proposal.id}/review`,
      "POST",
      {},
    );
    expect(review.status).toBe(200);
    const reviewed = review.data as unknown as ProposalReview;
    expect(reviewed.current?.content).toBe(SEED);

    // The hand path for the same edit: the editor save, revision-checked.
    const saved = await save(MANUAL, manualBefore.revision, content);
    expect(saved.status).toBe(200);
    const approved = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      { reviewToken: reviewed.reviewToken },
    );
    expect(approved.status).toBe(200);

    const manualAfter = await readNote(MANUAL);
    const agentAfter = await readNote(AGENT);
    expect(agentAfter.content).toBe(content);
    expect(agentAfter.content).toBe(manualAfter.content);
    expect(agentAfter.revision).toBe(manualAfter.revision);
    expect(await onDisk(AGENT)).toBe(manualAfter.content);

    const saved2 = (await call("/api/proposals")).data as unknown as Proposal[];
    expect(saved2.find((entry) => entry.id === proposal.id)?.status).toBe(
      "applied",
    );
  });

  test("a stale approval cannot overwrite a newer edit, exactly like a stale save", async () => {
    await setDefault("auto");
    const before = await readNote(AGENT);
    const manualBefore = await readNote(MANUAL);
    expect(manualBefore.revision).toBe(before.revision);
    const proposed = "# Approved text\n";
    const newer = "# Alpha\n\nNewer human text.\n";

    await runTool(
      "note_propose",
      { path: AGENT, content: proposed, baseRevision: before.revision },
      ctx,
    );
    const [proposal] = await pendingProposals();
    const review = await call(
      `/api/proposals/${proposal.id}/review`,
      "POST",
      {},
    );
    expect(review.status).toBe(200);
    const reviewed = review.data as unknown as ProposalReview;

    // Someone saves newer text on both fixtures after the review.
    expect((await save(MANUAL, manualBefore.revision, newer)).status).toBe(200);
    expect((await save(AGENT, before.revision, newer)).status).toBe(200);

    // The hand path holding the now-stale revision is refused...
    expect((await save(MANUAL, before.revision, proposed)).status).toBe(409);
    // ...and so is the approval reviewed against that same stale revision.
    const refused = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      { reviewToken: reviewed.reviewToken },
    );
    expect(refused.status).toBe(409);
    expect(refused.data?.code).toBe("conflict");

    expect(await onDisk(MANUAL)).toBe(newer);
    expect(await onDisk(AGENT)).toBe(newer);
    expect((await readNote(AGENT)).revision).toBe(
      (await readNote(MANUAL)).revision,
    );
  });
});

describe("tiers", () => {
  test("read-only refuses both mutating tools and writes nothing", async () => {
    await setDefault("read-only");
    const revision = (await readNote(AGENT)).revision;

    for (const id of ["note_write", "note_propose"] as const) {
      const denied = await rejection(
        runTool(
          id,
          { path: AGENT, content: "# Refused\n", baseRevision: revision },
          ctx,
        ),
      );
      expect(denied?.status, id).toBe(403);
      expect(denied?.code, id).toBe("tool-tier-read-only");
      expect(denied?.message, id).toContain("read-only");
    }

    expect(await onDisk(AGENT)).toBe(SEED);
    expect((await readNote(AGENT)).revision).toBe(revision);
    expect(await pendingProposals()).toEqual([]);
  });

  test("propose files a proposal where the hand path would write", async () => {
    await setDefault("propose");
    const before = await readNote(AGENT);
    const manualBefore = await readNote(MANUAL);
    const content = "# Tiered\n";

    const filed = await runTool(
      "note_write",
      { path: AGENT, content, baseRevision: before.revision },
      ctx,
    );
    expect(filed.summary).toContain("Filed proposal");
    expect(await onDisk(AGENT)).toBe(SEED);
    const [proposal] = await pendingProposals();
    expect(proposal.baseRevision).toBe(before.revision);
    expect(proposal.content).toBe(content);

    // The approval tier is an agent-only control; the hand save in the same
    // workspace is not routed through it. The write contract is identical once
    // the proposal is approved (previous test).
    const saved = await save(MANUAL, manualBefore.revision, content);
    expect(saved.status).toBe(200);
    expect(await onDisk(MANUAL)).toBe(content);
  });
});
