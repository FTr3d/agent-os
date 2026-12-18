import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { Digest, Proposal } from "../../shared/types";
import { createApp } from "../../domain/app.js";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";

/**
 * The approval gate is the policy now, not a release flag. These tests drive
 * the real HTTP surface: a proposal applies when a grant allows it, is refused
 * when none does, and a stale or re-reviewed decision never writes. The one
 * remaining refusal is the explicit AGENT_OS_DISABLE_APPROVAL=1 kill switch.
 */

let root: string;
let vault: string;
let server: Server | null = null;
let base: string;

const digest: Digest = {
  summary: "Recorded work.",
  decisions: [],
  actions: [],
  toolCalls: 0,
  tools: [],
  files: [],
  noteRefs: [],
  outcome: "completed",
};

const revisionOf = (content: string) =>
  createHash("sha256").update(content).digest("hex");

function proposalFor(input: {
  id: string;
  targetPath: string;
  baseRevision: string | null;
}): Proposal {
  return {
    id: input.id,
    key: `codex:${input.id}:item-1`,
    source: "codex",
    sessionId: `codex:${input.id}`,
    externalSessionId: input.id,
    principal: "agent:codex:default",
    title: `Proposal ${input.id}`,
    targetPath: input.targetPath,
    baseRevision: input.baseRevision,
    content: "\nApproved addition.\n",
    digest,
    createdAt: "2026-12-07T12:00:00.000Z",
    status: "pending",
    decidedAt: null,
    appliedRevision: null,
    denial: null,
  };
}

async function startServer(input: {
  proposals: Proposal[];
  env?: Record<string, string>;
}) {
  root = await mkdtemp(join(tmpdir(), "agent-os-approval-policy-"));
  vault = join(root, "vault");
  await mkdir(join(vault, "Daily"), { recursive: true });
  await writeFile(join(vault, "Daily", "2026-12-07.md"), "# Today\n");
  await mkdir(join(root, "data", "state"), { recursive: true });
  await writeFile(
    join(root, "data", "state", "proposals.json"),
    JSON.stringify(input.proposals, null, 2),
  );
  // Approval is live by default, so the capture policy the write path needs
  // must be reviewed: this is the same fixture every other write test uses.
  seedReviewedPolicySync(join(root, "data"));
  const app = createApp(join(root, "data"), {
    workspaceRoot: vault,
    env: input.env ?? {},
    sources: {
      codexHome: join(root, "missing"),
      hermesHome: join(root, "missing"),
      cloud: null,
    },
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server!.once("listening", resolve));
  await (app.locals as { ready: Promise<unknown> }).ready;
  base = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
}

afterEach(async () => {
  if (server)
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = null;
  if (root)
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
});

async function call(
  path: string,
  method: "GET" | "POST" = "GET",
  body?: unknown,
) {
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
  return { status: response.status, data } as {
    status: number;
    data: Record<string, unknown> | null;
  };
}

async function daily() {
  return readFile(join(vault, "Daily", "2026-12-07.md"), "utf8");
}

async function readProposals() {
  return JSON.parse(
    await readFile(join(root, "data", "state", "proposals.json"), "utf8"),
  ) as Proposal[];
}

async function readAudit() {
  try {
    return JSON.parse(
      await readFile(join(root, "data", "state", "audit.json"), "utf8"),
    ) as {
      principal: string;
      action: string;
      target: string;
      outcome: string;
      detail: string;
    }[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function grantAppend() {
  const granted = await call("/api/grants", "POST", {
    principal: "agent:codex:default",
    scope: { workspaceId: "x-canonical", globs: ["Daily/**"] },
    verbs: ["append", "write"],
  });
  expect(granted.status).toBe(201);
}

async function snapshots() {
  return call("/api/workspaces/x-canonical/snapshots");
}

describe("the policy is the gate", () => {
  test("apply lands when a grant allows it: appended, checkpointed and audited", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-a",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Today\n"),
        }),
      ],
    });
    await grantAppend();

    const applied = await call("/api/proposals/proposal-a/apply", "POST", {});
    expect(applied.status).toBe(200);
    expect(applied.data?.outcome).toBe("applied");
    expect(await daily()).toBe("# Today\n\nApproved addition.\n");
    expect((await readProposals())[0]).toEqual(
      expect.objectContaining({ status: "applied" }),
    );
    const checkpoint = await snapshots();
    expect(checkpoint.status).toBe(200);
    expect(
      (checkpoint.data as unknown as { cause: string }[]).map(
        (snapshot) => snapshot.cause,
      ),
    ).toEqual(expect.arrayContaining(["pre:agent:append", "agent:append"]));
    expect(await readAudit()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          principal: "agent:codex:default",
          action: "append",
          target: "Daily/2026-12-07.md",
          outcome: "allowed",
        }),
      ]),
    );
  });

  test("apply is denied without a grant and records the reason on the proposal", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-a",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Today\n"),
        }),
      ],
    });

    const denied = await call("/api/proposals/proposal-a/apply", "POST", {});
    expect(denied.status).toBe(403);
    expect((denied.data as { code?: string }).code).toBe("denied");
    expect(String((denied.data as { error?: string }).error)).toContain(
      "No grant",
    );
    expect(await daily()).toBe("# Today\n");
    const saved = await readProposals();
    expect(saved[0].status).toBe("pending");
    expect(saved[0].denial).toContain("No grant");
    expect(await readAudit()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          principal: "agent:codex:default",
          action: "append",
          outcome: "denied",
        }),
      ]),
    );
    // A denied apply writes nothing, so it creates no checkpoint.
    expect((await snapshots()).data).toEqual([]);
  });

  test("a stale proposal reports the conflict and never overwrites", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-stale",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Outdated\n"),
        }),
      ],
    });
    await grantAppend();

    const refused = await call(
      "/api/proposals/proposal-stale/apply",
      "POST",
      {},
    );
    expect(refused.status).toBe(409);
    expect((refused.data as { code?: string }).code).toBe("conflict");
    expect((await readProposals())[0].status).toBe("conflict");
    expect(await daily()).toBe("# Today\n");
  });

  test("approve applies the reviewed append exactly once and consumes the token", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-a",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Today\n"),
        }),
      ],
    });

    const review = await call("/api/proposals/proposal-a/review", "POST", {});
    expect(review.status).toBe(200);
    expect(review.data?.current).toEqual(
      expect.objectContaining({ content: "# Today\n" }),
    );
    const token = review.data?.reviewToken as string;

    const approved = await call("/api/proposals/proposal-a/approve", "POST", {
      reviewToken: token,
    });
    expect(approved.status).toBe(200);
    expect(approved.data?.outcome).toBe("applied");
    expect(await daily()).toBe("# Today\n\nApproved addition.\n");

    const replay = await call("/api/proposals/proposal-a/approve", "POST", {
      reviewToken: token,
    });
    expect(replay.status).toBe(409);
    expect((replay.data as { code?: string }).code).toBe("review");
    expect(await daily()).toBe("# Today\n\nApproved addition.\n");
  });

  test("content changed after review is refused before anything is written", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-a",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Today\n"),
        }),
      ],
    });
    const review = await call("/api/proposals/proposal-a/review", "POST", {});
    const changed = await readProposals();
    changed[0].content = "\nA different addition.\n";
    await writeFile(
      join(root, "data", "state", "proposals.json"),
      JSON.stringify(changed, null, 2),
    );

    const refused = await call("/api/proposals/proposal-a/approve", "POST", {
      reviewToken: review.data?.reviewToken,
    });
    expect(refused.status).toBe(409);
    expect((refused.data as { code?: string }).code).toBe("review");
    expect(await daily()).toBe("# Today\n");
  });

  test("a rejected proposal cannot be reopened and leaves one durable decision", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-rejected",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Today\n"),
        }),
      ],
    });
    await grantAppend();

    const review = await call(
      "/api/proposals/proposal-rejected/review",
      "POST",
      {},
    );
    expect(review.status).toBe(200);
    const reviewToken = review.data?.reviewToken;

    const rejected = await call(
      "/api/proposals/proposal-rejected/reject",
      "POST",
      {},
    );
    expect(rejected.status).toBe(200);
    expect(rejected.data?.status).toBe("rejected");
    const decidedAt = rejected.data?.decidedAt;
    expect(typeof decidedAt).toBe("string");

    const again = await call(
      "/api/proposals/proposal-rejected/reject",
      "POST",
      {},
    );
    expect(again.status).toBe(200);
    expect(again.data?.decidedAt).toBe(decidedAt);

    const apply = await call(
      "/api/proposals/proposal-rejected/apply",
      "POST",
      {},
    );
    expect(apply.status).toBe(409);
    expect(String(apply.data?.error)).toContain("already rejected");

    const approve = await call(
      "/api/proposals/proposal-rejected/approve",
      "POST",
      { reviewToken },
    );
    expect(approve.status).toBe(409);
    expect((approve.data as { code?: string }).code).toBe("review");
    expect(
      (approve.data as { proposal?: { status?: string } }).proposal?.status,
    ).toBe("rejected");

    const rebase = await call(
      "/api/proposals/proposal-rejected/rebase",
      "POST",
      {},
    );
    expect(rebase.status).toBe(409);
    expect(String(rebase.data?.error)).toContain("already rejected");

    expect(await daily()).toBe("# Today\n");
    expect(await readProposals()).toEqual([
      expect.objectContaining({
        id: "proposal-rejected",
        status: "rejected",
        decidedAt,
      }),
    ]);
    expect(
      (await readAudit()).filter((entry) => entry.action === "proposal.reject"),
    ).toHaveLength(1);
    expect((await snapshots()).data).toEqual([]);
  });
});

describe("the diagnostic kill switch", () => {
  test("AGENT_OS_DISABLE_APPROVAL=1 refuses apply and approve and writes nothing", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-a",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Today\n"),
        }),
      ],
      env: { AGENT_OS_DISABLE_APPROVAL: "1" },
    });
    await grantAppend();

    const refused = await call("/api/proposals/proposal-a/apply", "POST", {});
    expect(refused.status).toBe(403);
    expect((refused.data as { code?: string }).code).toBe("approval-disabled");
    expect(await daily()).toBe("# Today\n");

    // Review still works (it only compares); the write it would authorize is
    // what the switch refuses, and the token stays unconsumed.
    const review = await call("/api/proposals/proposal-a/review", "POST", {});
    expect(review.status).toBe(200);
    for (const attempt of [1, 2]) {
      const approve = await call("/api/proposals/proposal-a/approve", "POST", {
        reviewToken: review.data?.reviewToken,
      });
      expect(approve.status, `attempt ${attempt}`).toBe(403);
      expect((approve.data as { code?: string }).code).toBe(
        "approval-disabled",
      );
    }
    expect(await daily()).toBe("# Today\n");
    expect((await snapshots()).data).toEqual([]);
  });
});

describe("transport", () => {
  test("authentication runs before any refusal or audit entry", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-a",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Today\n"),
        }),
      ],
      env: { AGENT_OS_PASSWORD: "a-long-test-password" },
    });

    const unauthenticated = await call(
      "/api/proposals/proposal-a/apply",
      "POST",
      {},
    );
    expect(unauthenticated.status).toBe(401);
    expect(await readAudit()).toEqual([]);
    expect(await daily()).toBe("# Today\n");
  });
});
