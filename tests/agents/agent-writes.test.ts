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
  AuditEntry,
  Note,
  Proposal,
  ProposalReview,
  Snapshot,
} from "../../shared/types.js";

/**
 * Approval tiers through the real stack: a real Store, a real WriteGate with
 * Recovery attached, and the HTTP routes. What is asserted here is the
 * acceptance sentence — auto writes leave a recovery checkpoint, a read-only
 * workspace refuses by name, and a proposal lands only through the reviewed,
 * revision-checked path.
 */

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const PRINCIPAL = "agent:hermes-local:writer";

let root: string;
let dataRoot: string;
let vault: string;
let server: Server;
let base: string;
let workspaceId: string;
let ctx: AgentToolContext;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  root = await mkdtemp(join(SCRATCH, "agent-os-agent-writes-"));
  dataRoot = join(root, "data");
  vault = join(root, "vault");
  await mkdir(join(vault, "Projects"), { recursive: true });
  await writeFile(
    join(vault, "Projects", "alpha.md"),
    "# Alpha\n\nFirst draft.\n",
  );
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
    note: "agent-writes fixture",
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

const note = () => readFile(join(vault, "Projects", "alpha.md"), "utf8");

async function snapshots(): Promise<Snapshot[]> {
  const answer = await call(`/api/workspaces/${workspaceId}/snapshots`);
  expect(answer.status).toBe(200);
  return answer.data as unknown as Snapshot[];
}

async function audit(): Promise<AuditEntry[]> {
  const answer = await call("/api/audit?limit=200");
  expect(answer.status).toBe(200);
  return answer.data as unknown as AuditEntry[];
}

async function setDefault(tier: AgentPolicy["defaultTier"]) {
  const answer = await call("/api/agent-policy", "PUT", { defaultTier: tier });
  expect(answer.status).toBe(200);
  expect((answer.data as unknown as AgentPolicy).defaultTier).toBe(tier);
}

async function readRevision(): Promise<string> {
  const answer = await call(
    "/api/file?path=" + encodeURIComponent("Projects/alpha.md"),
  );
  expect(answer.status).toBe(200);
  return (answer.data as unknown as Note).revision;
}

describe("auto", () => {
  test("an auto write lands through the gate and leaves a recovery checkpoint", async () => {
    await setDefault("auto");
    const revision = await readRevision();
    const before = (await snapshots()).length;

    const result = await runTool(
      "note_write",
      {
        path: "Projects/alpha.md",
        content: "# Alpha\n\nSecond draft.\n",
        baseRevision: revision,
      },
      ctx,
    );
    expect(result.summary).toContain("Wrote Projects/alpha.md");
    expect(await note()).toBe("# Alpha\n\nSecond draft.\n");

    // A human save and this write both go through recovery.mutate: the
    // pre/post pair is the undo the acceptance sentence asks for.
    const after = await snapshots();
    expect(after.length).toBeGreaterThan(before);
    expect(after.map((snapshot) => snapshot.cause)).toEqual(
      expect.arrayContaining(["pre:agent:write", "agent:write"]),
    );
    const entry = (await audit()).find(
      (candidate) =>
        candidate.action === "write" && candidate.outcome === "allowed",
    );
    expect(entry).toEqual(
      expect.objectContaining({
        principal: PRINCIPAL,
        target: "Projects/alpha.md",
        outcome: "allowed",
      }),
    );
    expect(entry?.revisionAfter).toEqual(expect.any(String));
  });

  test("a stale revision is a 409 and the newer text survives", async () => {
    await setDefault("auto");
    const stale = "0".repeat(64);
    const error = await runTool(
      "note_write",
      {
        path: "Projects/alpha.md",
        content: "# Clobber\n",
        baseRevision: stale,
      },
      ctx,
    ).then(
      () => null,
      (reason: unknown) => reason as { status: number; code?: string },
    );
    expect(error?.status).toBe(409);
    expect(error?.code).toBe("tool-write-conflict");
    expect(await note()).toBe("# Alpha\n\nFirst draft.\n");
  });
});

describe("read-only", () => {
  test("an agent cannot write in a read-only workspace, even holding the write grant", async () => {
    await setDefault("read-only");
    const before = (await snapshots()).length;
    const error = await runTool(
      "note_write",
      {
        path: "Projects/alpha.md",
        content: "# Refused\n",
        baseRevision: await readRevision(),
      },
      ctx,
    ).then(
      () => null,
      (reason: unknown) =>
        reason as { status: number; code?: string; message: string },
    );
    expect(error?.status).toBe(403);
    expect(error?.code).toBe("tool-tier-read-only");
    expect(error?.message).toContain("read-only");
    expect(await note()).toBe("# Alpha\n\nFirst draft.\n");
    expect((await snapshots()).length).toBe(before);
  });
});

describe("propose", () => {
  test("a proposal lands only through review and replaces the note, never appends", async () => {
    await setDefault("propose");
    const revision = await readRevision();
    const filed = await runTool(
      "note_write",
      {
        path: "Projects/alpha.md",
        content: "# Alpha\n\nA reviewed replacement.\n",
        baseRevision: revision,
      },
      ctx,
    );
    expect(filed.summary).toContain("Filed proposal");
    expect(await note()).toBe("# Alpha\n\nFirst draft.\n");

    const list = await call("/api/proposals?status=pending");
    const [proposal] = list.data as unknown as Proposal[];
    expect(proposal.targetPath).toBe("Projects/alpha.md");
    expect(proposal.operation).toBe("replace");
    expect(proposal.baseRevision).toBe(revision);

    const review = await call(
      `/api/proposals/${proposal.id}/review`,
      "POST",
      {},
    );
    expect(review.status).toBe(200);
    const reviewed = review.data as unknown as ProposalReview;
    // The comparison the panel renders is the note as it is now plus the exact
    // proposed Markdown — never a summary.
    expect(reviewed.current?.content).toBe("# Alpha\n\nFirst draft.\n");
    expect(reviewed.proposal.content).toBe(
      "# Alpha\n\nA reviewed replacement.\n",
    );

    const approved = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      {
        reviewToken: reviewed.reviewToken,
      },
    );
    expect(approved.status).toBe(200);
    expect(await note()).toBe("# Alpha\n\nA reviewed replacement.\n");
    const saved = (await call("/api/proposals")).data as unknown as Proposal[];
    expect(saved.find((entry) => entry.id === proposal.id)?.status).toBe(
      "applied",
    );
  });

  test("a proposal whose target changed after review is refused, never overwritten", async () => {
    await setDefault("propose");
    const revision = await readRevision();
    await runTool(
      "note_write",
      {
        path: "Projects/alpha.md",
        content: "# Proposed\n",
        baseRevision: revision,
      },
      ctx,
    );
    const [proposal] = (await call("/api/proposals?status=pending"))
      .data as unknown as Proposal[];
    const review = await call(
      `/api/proposals/${proposal.id}/review`,
      "POST",
      {},
    );
    const reviewed = review.data as unknown as ProposalReview;

    // Someone saves newer text between review and approve.
    const saved = await call("/api/file", "PUT", {
      path: "Projects/alpha.md",
      revision,
      content: "# Alpha\n\nNewer human text.\n",
    });
    expect(saved.status).toBe(200);

    const refused = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      {
        reviewToken: reviewed.reviewToken,
      },
    );
    expect(refused.status).toBe(409);
    expect(refused.data?.code).toBe("conflict");
    expect(await note()).toBe("# Alpha\n\nNewer human text.\n");

    // Rebase re-binds the proposal to the current revision; it can then be
    // reviewed and applied, but only after a fresh comparison.
    const rebased = await call(
      `/api/proposals/${proposal.id}/rebase`,
      "POST",
      {},
    );
    expect(rebased.status).toBe(200);
    const fresh = await call(
      `/api/proposals/${proposal.id}/review`,
      "POST",
      {},
    );
    expect(fresh.status).toBe(200);
    const applied = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      {
        reviewToken: (fresh.data as unknown as ProposalReview).reviewToken,
      },
    );
    expect(applied.status).toBe(200);
    expect(await note()).toBe("# Proposed\n");
  });
});
