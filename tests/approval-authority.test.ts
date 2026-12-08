import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { Digest, Proposal, Workspace } from "../shared/types";
import { createApp } from "../server/app.js";
import { Store } from "../server/store.js";
import { Policy } from "../server/policy.js";
import { WriteGate } from "../server/gate.js";
import { Proposals, ProposalDecisionError } from "../server/proposals.js";
import { createDemoApi, DEMO_STORAGE_KEY } from "../src/demo";
import type { DemoStorage } from "../src/demo";

let root: string;
let vault: string;
let server: Server;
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
  content?: string;
  status?: Proposal["status"];
  principal?: string;
}): Proposal {
  return {
    id: input.id,
    key: `codex:${input.id}:item-1`,
    source: "codex",
    sessionId: `codex:${input.id}`,
    externalSessionId: input.id,
    principal: input.principal ?? "agent:codex:default",
    title: `Proposal ${input.id}`,
    targetPath: input.targetPath,
    baseRevision: input.baseRevision,
    content: input.content ?? "\nApproved addition.\n",
    digest,
    createdAt: "2026-12-07T12:00:00.000Z",
    status: input.status ?? "pending",
    decidedAt: null,
    appliedRevision: null,
    denial: null,
  };
}

async function startServer(proposals: Proposal[]) {
  root = await mkdtemp(join(tmpdir(), "agent-os-approval-"));
  vault = join(root, "vault");
  await mkdir(join(vault, "Daily"), { recursive: true });
  await writeFile(join(vault, "Daily", "2026-12-07.md"), "# Today\n");
  await mkdir(join(root, "data", "state"), { recursive: true });
  await writeFile(
    join(root, "data", "state", "proposals.json"),
    JSON.stringify(proposals, null, 2),
  );
  server = createApp(join(root, "data"), {
    workspaceRoot: vault,
    env: {},
    sources: {
      codexHome: join(root, "missing"),
      hermesHome: join(root, "missing"),
      cloud: null,
    },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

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

async function writeProposals(items: Proposal[]) {
  await writeFile(
    join(root, "data", "state", "proposals.json"),
    JSON.stringify(items, null, 2),
  );
}

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (root) await rm(root, { recursive: true, force: true });
});

describe("single-proposal approval over real HTTP", () => {
  const baseRevision = revisionOf("# Today\n");
  let proposal: Proposal;

  beforeEach(async () => {
    proposal = proposalFor({
      id: "proposal-a",
      targetPath: "Daily/2026-12-07.md",
      baseRevision,
    });
    await startServer([proposal]);
  });

  test("authenticated review + approve writes once without any grant", async () => {
    const grantsBefore = await call("/api/grants");
    expect(grantsBefore.data).toEqual([]);

    const review = await call(`/api/proposals/${proposal.id}/review`, "POST", {});
    expect(review.status).toBe(200);
    expect(review.data?.reviewToken).toEqual(expect.any(String));
    expect(review.data?.expiresAt).toEqual(expect.any(String));
    expect((review.data?.current as { content: string }).content).toBe("# Today\n");

    const approved = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      { reviewToken: review.data?.reviewToken },
    );
    expect(approved.status).toBe(200);
    const content = await daily();
    expect(content).toBe("# Today\n\nApproved addition.\n");

    // No persistent grant was created by the user's approval.
    expect((await call("/api/grants")).data).toEqual([]);

    const audit = (await call("/api/audit?limit=20")).data as unknown as {
      action: string;
      principal: string;
      grantId: string | null;
      outcome: string;
      detail: string;
    }[];
    const approvalEntry = audit.find(
      (entry) => entry.action === "proposal.approve",
    );
    expect(approvalEntry?.principal).toBe("user");
    expect(approvalEntry?.grantId).toBe(null);
    const gateEntry = audit.find(
      (entry) => entry.action === "append" && entry.outcome === "allowed",
    );
    expect(gateEntry?.grantId).toBe(null);
    expect(gateEntry?.detail).toContain("single-use user approval");
  });

  test("replay of the consumed token is refused and cannot double-write", async () => {
    const review = await call(`/api/proposals/${proposal.id}/review`, "POST", {});
    const token = review.data?.reviewToken as string;
    expect(
      (await call(`/api/proposals/${proposal.id}/approve`, "POST", { reviewToken: token }))
        .status,
    ).toBe(200);

    const replay = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      { reviewToken: token },
    );
    expect(replay.status).toBe(409);
    expect((replay.data as { code?: string }).code).toBe("review");
    expect((await daily()).match(/Approved addition\./g)).toHaveLength(1);
  });

  test("one proposal's token cannot approve another proposal", async () => {
    await writeFile(join(vault, "Daily", "Other.md"), "# Other\n");
    await writeProposals([
      proposal,
      proposalFor({
        id: "proposal-b",
        targetPath: "Daily/Other.md",
        baseRevision: revisionOf("# Other\n"),
        content: "\nB addition.\n",
      }),
    ]);
    const review = await call(`/api/proposals/${proposal.id}/review`, "POST", {});
    const crossed = await call("/api/proposals/proposal-b/approve", "POST", {
      reviewToken: review.data?.reviewToken,
    });
    expect(crossed.status).toBe(409);
    expect((crossed.data as { code?: string }).code).toBe("review");
    expect(await readFile(join(vault, "Daily", "Other.md"), "utf8")).toBe(
      "# Other\n",
    );
  });

  test("changed content, principal or status after review is refused", async () => {
    const contentReview = await call(
      `/api/proposals/${proposal.id}/review`,
      "POST",
      {},
    );
    const changedContent = await readProposals();
    changedContent[0].content = "\nA different addition.\n";
    await writeProposals(changedContent);
    const contentAttempt = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      { reviewToken: contentReview.data?.reviewToken },
    );
    expect(contentAttempt.status).toBe(409);
    expect((contentAttempt.data as { code?: string }).code).toBe("review");
    expect(await daily()).toBe("# Today\n");

    // Restore the reviewed content for the next binding check.
    await writeProposals([proposal]);
    const principalReview = await call(
      `/api/proposals/${proposal.id}/review`,
      "POST",
      {},
    );
    const changedPrincipal = await readProposals();
    changedPrincipal[0].principal = "agent:codex:other";
    await writeProposals(changedPrincipal);
    const principalAttempt = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      { reviewToken: principalReview.data?.reviewToken },
    );
    expect(principalAttempt.status).toBe(409);
    expect((principalAttempt.data as { code?: string }).code).toBe("review");
    expect(await daily()).toBe("# Today\n");

    // A status change between review and approval is also refused.
    await writeProposals([proposal]);
    const statusReview = await call(
      `/api/proposals/${proposal.id}/review`,
      "POST",
      {},
    );
    expect(
      (await call(`/api/proposals/${proposal.id}/reject`, "POST", {})).status,
    ).toBe(200);
    const statusAttempt = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      { reviewToken: statusReview.data?.reviewToken },
    );
    expect(statusAttempt.status).toBe(409);
    expect(await daily()).toBe("# Today\n");
  });

  test("deleting the reviewed target after review conflicts and never creates it", async () => {
    const review = await call(`/api/proposals/${proposal.id}/review`, "POST", {});
    await rm(join(vault, "Daily", "2026-12-07.md"));
    const attempt = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      { reviewToken: review.data?.reviewToken },
    );
    expect(attempt.status).toBe(409);
    expect((attempt.data as { code?: string }).code).toBe("conflict");
    await expect(
      readFile(join(vault, "Daily", "2026-12-07.md"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
    const saved = await readProposals();
    expect(saved[0].status).toBe("conflict");
  });

  test("a token issued before a rebase cannot approve afterwards, even when bytes are unchanged", async () => {
    const review = await call(`/api/proposals/${proposal.id}/review`, "POST", {});
    const rebased = await call(`/api/proposals/${proposal.id}/rebase`, "POST", {});
    expect(rebased.status).toBe(200);
    expect((rebased.data as { status?: string }).status).toBe("pending");
    expect((rebased.data as { baseRevision?: string }).baseRevision).toBe(
      revisionOf("# Today\n"),
    );

    const stale = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      { reviewToken: review.data?.reviewToken },
    );
    expect(stale.status).toBe(409);
    expect((stale.data as { code?: string }).code).toBe("review");
    expect(await daily()).toBe("# Today\n");
  });

  test("an external revision change after review is a conflict with no write", async () => {
    const review = await call(`/api/proposals/${proposal.id}/review`, "POST", {});
    await writeFile(
      join(vault, "Daily", "2026-12-07.md"),
      "# Today\n\nExternal edit.\n",
    );
    const attempt = await call(
      `/api/proposals/${proposal.id}/approve`,
      "POST",
      { reviewToken: review.data?.reviewToken },
    );
    expect(attempt.status).toBe(409);
    expect((attempt.data as { code?: string }).code).toBe("conflict");
    expect(await daily()).toContain("External edit.");
    expect(await daily()).not.toContain("Approved addition.");
  });

  test("concurrent approvals consume the token once and write once", async () => {
    const review = await call(`/api/proposals/${proposal.id}/review`, "POST", {});
    const token = review.data?.reviewToken as string;
    const [first, second] = await Promise.all([
      call(`/api/proposals/${proposal.id}/approve`, "POST", { reviewToken: token }),
      call(`/api/proposals/${proposal.id}/approve`, "POST", { reviewToken: token }),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const rejected = first.status === 409 ? first : second;
    expect((rejected.data as { code?: string }).code).toBe("review");
    const content = await daily();
    expect(content.match(/Approved addition\./g)).toHaveLength(1);
  });

  test("the agent apply endpoint stays default-denied without a grant", async () => {
    const denied = await call(`/api/proposals/${proposal.id}/apply`, "POST", {});
    expect(denied.status).toBe(403);
    expect((denied.data as { code?: string }).code).toBe("denied");
    expect(await daily()).toBe("# Today\n");
    expect((await call("/api/grants")).data).toEqual([]);
  });
});

describe("server-token and gate authority scope", () => {
  let store: Store;
  let policy: Policy;
  let gate: WriteGate;
  let proposals: Proposals;
  let clock: number;
  const workspace: Workspace = {
    id: "ws-test",
    name: "Test",
    root: "",
    excludes: [],
    dailyPattern: "Daily/YYYY/MM/YYYY-MM-DD.md",
  };

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "agent-os-approval-unit-"));
    vault = join(root, "vault");
    workspace.root = vault;
    await mkdir(join(vault, "Daily"), { recursive: true });
    await writeFile(join(vault, "Daily", "2026-12-07.md"), "# Today\n");
    store = new Store(join(root, "data"), { workspaceRoot: vault });
    await store.init();
    policy = new Policy(store, workspace.id);
    gate = new WriteGate(store, policy, undefined, workspace.id);
    clock = Date.parse("2026-12-07T12:00:00.000Z");
    proposals = new Proposals(store, policy, gate, workspace, {
      now: () => clock,
      reviewTtlMs: 1_000,
    });
    await store.putJson("proposals", [
      proposalFor({
        id: "proposal-a",
        targetPath: "Daily/2026-12-07.md",
        baseRevision: revisionOf("# Today\n"),
      }),
    ]);
  });

  test("a review token expires as explicit server truth", async () => {
    const review = await proposals.review("proposal-a");
    expect(Date.parse(review.expiresAt)).toBe(clock + 1_000);
    clock += 1_001;
    await expect(
      proposals.approve("proposal-a", review.reviewToken),
    ).rejects.toBeInstanceOf(ProposalDecisionError);
    await expect(
      proposals.approve("proposal-a", review.reviewToken),
    ).rejects.toMatchObject({ status: 409, code: "review" });
    expect(await readFile(join(vault, "Daily", "2026-12-07.md"), "utf8")).toBe(
      "# Today\n",
    );
  });

  test("the gate refuses any approval stretched to another scope", async () => {
    const content = "\nGate addition.\n";
    const approval = {
      tokenId: "token-1",
      proposalId: "proposal-a",
      workspaceId: workspace.id,
      principal: "agent:codex:default",
      path: "Daily/2026-12-07.md",
      baseRevision: revisionOf("# Today\n"),
      contentHash: revisionOf(content),
    };
    const request = {
      principal: "agent:codex:default",
      verb: "append" as const,
      path: "Daily/2026-12-07.md",
      baseRevision: revisionOf("# Today\n"),
      content,
    };

    for (const stretched of [
      { ...approval, workspaceId: "other-workspace" },
      { ...approval, principal: "agent:codex:other" },
      { ...approval, path: "Daily/Other.md" },
      { ...approval, baseRevision: null },
    ]) {
      const result = await gate.write({ ...request, approval: stretched });
      expect(result.ok).toBe(false);
    }
    const wrongContent = await gate.write({
      ...request,
      content: "\nDifferent content.\n",
      approval,
    });
    expect(wrongContent.ok).toBe(false);
    expect(await readFile(join(vault, "Daily", "2026-12-07.md"), "utf8")).toBe(
      "# Today\n",
    );

    const allowed = await gate.write({ ...request, approval });
    expect(allowed.ok).toBe(true);
    expect(await readFile(join(vault, "Daily", "2026-12-07.md"), "utf8")).toBe(
      "# Today\n\nGate addition.\n",
    );
  });

  test("a target deleted after gate validation is a conflict and is never recreated", async () => {
    // The third read is the gate's pre-publication read; deleting immediately
    // afterwards models the external-writer window between validation and the
    // append. Conditional publication must not rename a new file into place.
    class DeletingStore extends Store {
      reads = 0;
      async read(input: unknown) {
        const note = await super.read(input);
        this.reads += 1;
        if (this.reads === 3) await rm(join(vault, note.path));
        return note;
      }
    }
    const lateRoot = join(root, "late-publication");
    const lateStore = new DeletingStore(lateRoot, { workspaceRoot: vault });
    await lateStore.init();
    const latePolicy = new Policy(lateStore, workspace.id);
    const lateGate = new WriteGate(
      lateStore,
      latePolicy,
      undefined,
      workspace.id,
    );
    const lateProposals = new Proposals(
      lateStore,
      latePolicy,
      lateGate,
      workspace,
    );
    await lateStore.putJson("proposals", [
      proposalFor({
        id: "proposal-late",
        targetPath: "Daily/2026-12-07.md",
        baseRevision: revisionOf("# Today\n"),
        content: "\nLate deletion addition.\n",
      }),
    ]);

    const review = await lateProposals.review("proposal-late");
    await expect(
      lateProposals.approve("proposal-late", review.reviewToken),
    ).rejects.toMatchObject({ status: 409, code: "conflict" });
    await expect(
      readFile(join(vault, "Daily", "2026-12-07.md"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
    const saved = await lateStore.json<Proposal[]>("proposals", []);
    expect(saved[0].status).toBe("conflict");
  });
});

describe("demo approval parity", () => {
  function storage(): DemoStorage {
    const values = new Map<string, string>();
    return {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value);
      },
    };
  }

  test("no-grant approval, replay refusal and no grant creation", async () => {
    const store = storage();
    const api = createDemoApi(store);
    const pending = (await api.proposals("pending"))[0];
    const grantsBefore = (await api.grants()).length;
    const review = await api.reviewProposal(pending.id);
    expect(review.reviewToken).toEqual(expect.any(String));
    const result = await api.approveProposal(pending.id, review.reviewToken);
    expect(result.proposal.status).toBe("applied");
    expect((await api.grants()).length).toBe(grantsBefore);
    const note = await api.note(pending.targetPath);
    expect(note.content).toContain("Check the hosted session API");
    await expect(
      api.approveProposal(pending.id, review.reviewToken),
    ).rejects.toMatchObject({ status: 409, data: { code: "review" } });
    expect((await api.grants()).length).toBe(grantsBefore);
  });

  test("a token cannot approve a different pending proposal in the demo", async () => {
    const store = storage();
    const api = createDemoApi(store);
    const pending = await api.proposals("pending");
    const first = pending[0];
    const second = pending.find((proposal) => proposal.id !== first.id)!;
    const before = (await api.note(second.targetPath)).content;
    const review = await api.reviewProposal(first.id);
    await expect(
      api.approveProposal(second.id, review.reviewToken),
    ).rejects.toMatchObject({ status: 409, data: { code: "review" } });
    expect((await api.note(second.targetPath)).content).toBe(before);
  });

  test("deleting the reviewed target at approval conflicts instead of recreating it", async () => {
    const store = storage();
    const api = createDemoApi(store);
    const pending = (await api.proposals("pending"))[0];
    const target = await api.note(pending.targetPath);
    const review = await api.reviewProposal(pending.id);
    await api.trash(target);
    await expect(
      api.approveProposal(pending.id, review.reviewToken),
    ).rejects.toMatchObject({ status: 409, data: { code: "conflict" } });
    await expect(api.note(pending.targetPath)).rejects.toMatchObject({
      status: 404,
    });
  });

  test("the demo persists no review tokens and fails closed after reload", async () => {
    const store = storage();
    const first = createDemoApi(store);
    const pending = (await first.proposals("pending"))[0];
    const review = await first.reviewProposal(pending.id);
    // A new page instance has no token registry: the old token is refused.
    const reloaded = createDemoApi(store);
    await expect(
      reloaded.approveProposal(pending.id, review.reviewToken),
    ).rejects.toMatchObject({ status: 409, data: { code: "review" } });
    const raw = JSON.parse(store.getItem(DEMO_STORAGE_KEY) ?? "{}");
    expect(JSON.stringify(raw)).not.toContain(review.reviewToken);
  });

  test("demo rebase invalidates a token issued before the rebase", async () => {
    const store = storage();
    const api = createDemoApi(store);
    const pending = (await api.proposals("pending"))[0];
    const before = (await api.note(pending.targetPath)).content;
    const review = await api.reviewProposal(pending.id);
    const rebased = await api.rebaseProposal(pending);
    expect(rebased.status).toBe("pending");
    await expect(
      api.approveProposal(pending.id, review.reviewToken),
    ).rejects.toMatchObject({ status: 409, data: { code: "review" } });
    expect((await api.note(pending.targetPath)).content).toBe(before);
  });

  test("demo rebase cannot reopen an applied or rejected proposal", async () => {
    const store = storage();
    const api = createDemoApi(store);
    const pending = await api.proposals("pending");
    const applied = pending[0];
    const rejected = pending[1];
    const review = await api.reviewProposal(applied.id);
    await api.approveProposal(applied.id, review.reviewToken);
    const afterApply = (await api.note(applied.targetPath)).content;

    await expect(api.rebaseProposal(applied)).rejects.toMatchObject({
      status: 409,
      data: { code: "already-decided" },
    });
    await expect(api.reviewProposal(applied.id)).rejects.toMatchObject({
      status: 409,
      data: { code: "already-decided" },
    });
    expect((await api.note(applied.targetPath)).content).toBe(afterApply);
    expect((await api.grants()).length).toBeGreaterThan(0);

    await api.rejectProposal(rejected);
    await expect(api.rebaseProposal(rejected)).rejects.toMatchObject({
      status: 409,
      data: { code: "already-decided" },
    });
    expect(
      (await api.proposals()).find((proposal) => proposal.id === rejected.id)
        ?.status,
    ).toBe("rejected");
  });
});
