import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { Digest, Proposal } from "../shared/types";
import { createApp } from "../server/app.js";

/**
 * The default release is fail-closed: live approval is deliberately disabled
 * until an enforceable storage/writer-ownership contract exists. These tests
 * exercise the real HTTP surface with no AGENT_OS_ENABLE_APPROVAL opt-in.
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
  root = await mkdtemp(join(tmpdir(), "agent-os-fail-closed-"));
  vault = join(root, "vault");
  await mkdir(join(vault, "Daily"), { recursive: true });
  await writeFile(join(vault, "Daily", "2026-12-07.md"), "# Today\n");
  await mkdir(join(root, "data", "state"), { recursive: true });
  await writeFile(
    join(root, "data", "state", "proposals.json"),
    JSON.stringify(input.proposals, null, 2),
  );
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
  // Init (store/clone registry persist) finishes after listen; awaiting keeps
  // afterEach's rm from racing it into an ENOENT/ENOTEMPTY teardown failure.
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

describe("fail-closed default (live approval disabled)", () => {
  test("HTTP apply refuses with a typed error, writes nothing and audits it", async () => {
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
    const before = await daily();

    const refused = await call("/api/proposals/proposal-a/apply", "POST", {});
    expect(refused.status).toBe(403);
    expect((refused.data as { code?: string }).code).toBe("approval-disabled");
    expect(String((refused.data as { error?: string }).error)).toContain(
      "disabled in this release",
    );

    expect(await daily()).toBe(before);
    expect((await readProposals())[0].status).toBe("pending");
    const audit = await readAudit();
    expect(audit).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "proposal.apply",
          outcome: "denied",
          target: "Daily/2026-12-07.md",
        }),
      ]),
    );
  });

  test("permission is evaluated before the release refusal", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-a",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Today\n"),
        }),
      ],
    });

    // No grant: this is the same default-deny a live release would apply, so
    // the caller sees the denial, not a release-state message.
    const denied = await call("/api/proposals/proposal-a/apply", "POST", {});
    expect(denied.status).toBe(403);
    expect((denied.data as { code?: string }).code).toBe("denied");
    expect(String((denied.data as { error?: string }).error)).toContain(
      "No grant",
    );

    const audit = await readAudit();
    expect(audit).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          principal: "agent:codex:default",
          action: "append",
          outcome: "denied",
        }),
      ]),
    );
  });

  test("a replayed apply stays refused and never mutates the proposal", async () => {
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

    for (const attempt of [1, 2]) {
      const refused = await call("/api/proposals/proposal-a/apply", "POST", {});
      expect(refused.status, `attempt ${attempt}`).toBe(403);
      expect((refused.data as { code?: string }).code).toBe(
        "approval-disabled",
      );
    }
    expect(await readProposals()).toEqual([
      expect.objectContaining({ id: "proposal-a", status: "pending" }),
    ]);
    expect(await daily()).toBe("# Today\n");
  });

  test("a stale proposal reports the conflict before the release refusal", async () => {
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

  test("HTTP approve refuses after review, keeps the token and writes nothing", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-a",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Today\n"),
        }),
      ],
    });

    // The read-only comparison still works; only the write is disabled.
    const review = await call("/api/proposals/proposal-a/review", "POST", {});
    expect(review.status).toBe(200);
    const token = review.data?.reviewToken as string;
    expect(token).toEqual(expect.any(String));

    const refused = await call("/api/proposals/proposal-a/approve", "POST", {
      reviewToken: token,
    });
    expect(refused.status).toBe(403);
    expect((refused.data as { code?: string }).code).toBe("approval-disabled");
    expect(await daily()).toBe("# Today\n");
    expect((await readProposals())[0].status).toBe("pending");
    expect(await readAudit()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          principal: "user",
          action: "proposal.approve",
          outcome: "denied",
        }),
      ]),
    );

    // The token was not consumed: a second attempt is the same refusal, not a
    // replay error. Nothing can reach the write it would authorize.
    const again = await call("/api/proposals/proposal-a/approve", "POST", {
      reviewToken: token,
    });
    expect(again.status).toBe(403);
    expect((again.data as { code?: string }).code).toBe("approval-disabled");
  });

  test("token validity is checked before the release refusal", async () => {
    await startServer({
      proposals: [
        proposalFor({
          id: "proposal-a",
          targetPath: "Daily/2026-12-07.md",
          baseRevision: revisionOf("# Today\n"),
        }),
      ],
    });

    const refused = await call("/api/proposals/proposal-a/approve", "POST", {
      reviewToken: "not-a-real-token",
    });
    expect(refused.status).toBe(409);
    expect((refused.data as { code?: string }).code).toBe("review");
    expect(await daily()).toBe("# Today\n");
  });

  test("content changed after review is refused before the release refusal", async () => {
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

    // Review first so a live token exists, then decide. The decision must
    // invalidate it: a reopened approval can never reuse the old review.
    const review = await call(
      "/api/proposals/proposal-rejected/review",
      "POST",
      {},
    );
    expect(review.status).toBe(200);
    const reviewToken = review.data?.reviewToken;
    expect(typeof reviewToken).toBe("string");

    const rejected = await call(
      "/api/proposals/proposal-rejected/reject",
      "POST",
      {},
    );
    expect(rejected.status).toBe(200);
    expect(rejected.data?.status).toBe("rejected");
    const decidedAt = rejected.data?.decidedAt;
    expect(typeof decidedAt).toBe("string");

    // Rejecting an already-rejected proposal is idempotent: one decision and
    // one audit entry, not a second decision.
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
    // The decision invalidated the review token, so the token gate refuses
    // first; either way nothing is written and the proposal stays rejected.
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
    const audit = await readAudit();
    expect(
      audit.filter((entry) => entry.action === "proposal.reject"),
    ).toHaveLength(1);
    expect(audit).toEqual(
      expect.not.arrayContaining([
        expect.objectContaining({ action: "proposal.apply" }),
        expect.objectContaining({ action: "proposal.approve" }),
      ]),
    );
    // A refused decision never creates a history checkpoint.
    expect(await call("/api/workspaces/x-canonical/snapshots")).toEqual({
      status: 200,
      data: [],
    });
  });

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
