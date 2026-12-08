import { randomUUID } from "node:crypto";
import type {
  Digest,
  IngestSession,
  Note,
  Proposal,
  ProposalReview,
  ProposalStatus,
  Workspace,
} from "../shared/types.js";
import { ApiError, Store, revision as contentRevision } from "./store.js";
import { Policy } from "./policy.js";
import type { ApprovalAuthority } from "./gate.js";
import { WriteGate } from "./gate.js";
import { linkFor, readLinkSettings } from "./links.js";
import { renderProposal } from "./ingest/extract.js";

const DEFAULT_REVIEW_TTL_MS = 5 * 60_000;

/**
 * A decision refusal with a machine-readable code and the current proposal so
 * the UI can distinguish stale content, an already-decided proposal and an
 * expired/replayed review token. ApiError stays the generic transport error.
 */
export class ProposalDecisionError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: "conflict" | "already-decided" | "review",
    public proposal?: Proposal,
  ) {
    super(message);
    this.name = "ProposalDecisionError";
  }
}

/** A filesystem/Store race during publication is a proposal conflict. */
function lateStoreConflict(error: unknown): boolean {
  const e = error as NodeJS.ErrnoException & { status?: number };
  return (
    e.code === "ENOENT" ||
    e.code === "EEXIST" ||
    e.code === "ENOTEMPTY" ||
    e.status === 409
  );
}

type ReviewToken = {
  proposalId: string;
  workspaceId: string;
  principal: string;
  targetPath: string;
  status: ProposalStatus;
  contentHash: string;
  /** Monotonic per-proposal review generation; rebase/decision advances it. */
  generation: number;
  proposalBaseRevision: string | null;
  expectedExists: boolean;
  expectedRevision: string | null;
  expiresAt: number;
};

export function cursorKey(session: IngestSession): string {
  const last = session.turns[session.turns.length - 1];
  const item = last?.items[last.items.length - 1];
  return `${session.id}:${item?.id ?? "empty"}`;
}

export class Proposals {
  /** Short-lived and in-memory by design: a restart fails closed, never reopens. */
  private reviewTokens = new Map<string, ReviewToken>();
  /** Per-proposal review generation; in-memory like tokens, fail closed. */
  private reviewGenerations = new Map<string, number>();
  private now: () => number;
  private reviewTtlMs: number;

  constructor(
    private store: Store,
    private policy: Policy,
    private gate: WriteGate,
    private workspace: Workspace,
    options: { now?: () => number; reviewTtlMs?: number } = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.reviewTtlMs = options.reviewTtlMs ?? DEFAULT_REVIEW_TTL_MS;
  }

  private async index() {
    const entries = await this.store.list();
    return {
      notes: entries.filter((e) => e.kind === "file").map((e) => e.path),
      settings: await readLinkSettings(this.workspace.root),
    };
  }

  private generation(id: string): number {
    return this.reviewGenerations.get(id) ?? 0;
  }

  /**
   * Advance the review generation and drop every outstanding token for this
   * proposal. Rebase must invalidate approval even when the revision and bytes
   * are unchanged (a no-op rebase or a conflict→pending round trip).
   */
  private invalidateReviews(id: string): void {
    this.reviewGenerations.set(id, this.generation(id) + 1);
    for (const [token, record] of this.reviewTokens)
      if (record.proposalId === id) this.reviewTokens.delete(token);
  }

  async list(status?: ProposalStatus): Promise<Proposal[]> {
    const all = await this.store.json<Proposal[]>("proposals", []);
    return (status ? all.filter((p) => p.status === status) : all).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  async get(id: string): Promise<Proposal> {
    const found = (await this.list()).find((p) => p.id === id);
    if (!found) throw new ApiError(404, "Proposal not found");
    return found;
  }

  async create(input: {
    session: IngestSession;
    digest: Digest;
    targetPath: string;
  }): Promise<{ proposal: Proposal; created: boolean }> {
    const key = cursorKey(input.session);
    const existing = (await this.list()).find((p) => p.key === key);
    if (existing) return { proposal: existing, created: false };

    const index = await this.index();
    let baseRevision: string | null = null;
    let existingNote = true;
    try {
      baseRevision = (await this.store.read(input.targetPath)).revision;
    } catch (e) {
      const missing =
        (e as NodeJS.ErrnoException).code === "ENOENT" ||
        (e as ApiError).status === 404;
      if (!missing) throw e;
      existingNote = false;
    }
    const content = renderProposal(input.session, input.digest, {
      existing: existingNote,
      noteLink: (path) =>
        linkFor(path, {
          notes: index.notes,
          settings: index.settings,
          from: input.targetPath,
        }),
    });
    const proposal: Proposal = {
      id: randomUUID(),
      key,
      source: input.session.source,
      sessionId: input.session.id,
      externalSessionId: input.session.externalId,
      principal: `agent:${input.session.source}:default`,
      title: input.session.title,
      targetPath: input.targetPath,
      baseRevision,
      content,
      digest: input.digest,
      createdAt: new Date().toISOString(),
      status: "pending",
      decidedAt: null,
      appliedRevision: null,
      denial: null,
    };
    const all = await this.store.json<Proposal[]>("proposals", []);
    // Another proposal may have landed while the index was read.
    const raced = all.find((p) => p.key === key);
    if (raced) return { proposal: raced, created: false };
    await this.store.putJson("proposals", [...all, proposal]);
    return { proposal, created: true };
  }

  async apply(id: string): Promise<{
    proposal: Proposal;
    outcome: "applied" | "denied" | "conflict";
    detail: string;
  }> {
    const proposal = await this.get(id);
    if (proposal.status === "applied" || proposal.status === "rejected")
      throw new ApiError(409, `Proposal already ${proposal.status}`);

    // The proposal's own base revision is the expected existence, never the
    // target's current existence. A deleted note must conflict, not become a
    // create; a note created after a create proposal must conflict too.
    const expectedExists = proposal.baseRevision !== null;
    let result: Awaited<ReturnType<WriteGate["write"]>>;
    try {
      result = await this.gate.write({
        principal: proposal.principal,
        sessionId: proposal.sessionId,
        verb: expectedExists ? "append" : "write",
        path: proposal.targetPath,
        baseRevision: proposal.baseRevision,
        content: proposal.content,
      });
    } catch (error) {
      if (!lateStoreConflict(error)) throw error;
      const next = await this.save({
        ...proposal,
        status: "conflict" as ProposalStatus,
        denial: null,
      });
      this.invalidateReviews(proposal.id);
      return {
        proposal: next,
        outcome: "conflict",
        detail: "The target changed while the write was published. Nothing was written.",
      };
    }

    if (!result.ok && result.reason === "denied") {
      await this.save({ ...proposal, denial: result.detail });
      return { proposal: await this.get(id), outcome: "denied", detail: result.detail };
    }
    if (!result.ok) {
      const next = await this.save({
        ...proposal,
        status: "conflict" as ProposalStatus,
        denial: null,
      });
      this.invalidateReviews(proposal.id);
      return { proposal: next, outcome: "conflict", detail: result.detail };
    }
    const next = await this.save({
      ...proposal,
      status: "applied",
      appliedRevision: result.note.revision,
      decidedAt: new Date().toISOString(),
      denial: null,
    });
    this.invalidateReviews(proposal.id);
    return {
      proposal: next,
      outcome: "applied",
      detail: `${result.created ? "Created" : "Appended to"} ${proposal.targetPath}.`,
    };
  }

  /**
   * Read the current target and mint a short-lived, single-use token bound to
   * this exact proposal state. Review refuses if the proposal is no longer a
   * fresh pending comparison, so the person never approves a stale diff.
   */
  async review(id: string): Promise<ProposalReview> {
    const proposal = await this.get(id);
    if (proposal.status === "applied" || proposal.status === "rejected")
      throw new ProposalDecisionError(
        409,
        `Proposal already ${proposal.status}`,
        "already-decided",
        proposal,
      );
    if (proposal.status !== "pending")
      throw new ProposalDecisionError(
        409,
        "This proposal needs a rebase before it can be approved.",
        "conflict",
        proposal,
      );

    const current = await this.readTarget(proposal.targetPath);
    const stale = this.staleness(proposal, current);
    if (stale)
      throw new ProposalDecisionError(409, stale, "conflict", proposal);

    const now = this.now();
    for (const [token, record] of this.reviewTokens)
      if (record.expiresAt <= now) this.reviewTokens.delete(token);

    const reviewToken = randomUUID();
    const expiresAt = now + this.reviewTtlMs;
    this.reviewTokens.set(reviewToken, {
      proposalId: proposal.id,
      workspaceId: this.workspace.id,
      principal: proposal.principal,
      targetPath: proposal.targetPath,
      status: proposal.status,
      contentHash: contentRevision(proposal.content),
      generation: this.generation(proposal.id),
      proposalBaseRevision: proposal.baseRevision,
      expectedExists: current !== null,
      expectedRevision: current?.revision ?? null,
      expiresAt,
    });
    return {
      proposal,
      current,
      reviewToken,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  /**
   * Consume the token synchronously (before any await after the proposal read)
   * and apply exactly the reviewed append/create through the write gate. A
   * replay, a changed proposal, or a changed target fails closed.
   */
  async approve(
    id: string,
    reviewToken: unknown,
  ): Promise<{ proposal: Proposal; outcome: "applied"; detail: string }> {
    const proposal = await this.get(id);
    const token = typeof reviewToken === "string" ? reviewToken : "";
    const record = token ? this.reviewTokens.get(token) : undefined;
    // One synchronous delete: concurrent callers cannot both consume it.
    if (record) this.reviewTokens.delete(token);

    if (!record)
      throw new ProposalDecisionError(
        409,
        "This approval is invalid, expired or already used. Review the proposal again.",
        "review",
        proposal,
      );
    const now = this.now();
    if (now >= record.expiresAt)
      throw new ProposalDecisionError(
        409,
        "This approval expired before it was submitted. Review the proposal again.",
        "review",
        proposal,
      );
    if (
      record.workspaceId !== this.workspace.id ||
      record.proposalId !== proposal.id ||
      record.principal !== proposal.principal ||
      record.targetPath !== proposal.targetPath ||
      record.status !== proposal.status ||
      record.contentHash !== contentRevision(proposal.content) ||
      record.generation !== this.generation(proposal.id) ||
      record.proposalBaseRevision !== proposal.baseRevision
    )
      throw new ProposalDecisionError(
        409,
        "The proposal changed after it was reviewed. Nothing was written; review it again.",
        "review",
        proposal,
      );
    if (proposal.status === "applied" || proposal.status === "rejected")
      throw new ProposalDecisionError(
        409,
        `Proposal already ${proposal.status}`,
        "already-decided",
        proposal,
      );
    if (proposal.status !== "pending")
      throw new ProposalDecisionError(
        409,
        "This proposal needs a rebase before it can be approved.",
        "conflict",
        proposal,
      );

    const current = await this.readTarget(proposal.targetPath);
    const changed =
      record.expectedExists !== (current !== null) ||
      (current !== null && current.revision !== record.expectedRevision);
    if (changed) {
      const next = await this.save({
        ...proposal,
        status: "conflict" as ProposalStatus,
        denial: null,
      });
      this.invalidateReviews(proposal.id);
      throw new ProposalDecisionError(
        409,
        "The target changed or disappeared after review. Nothing was written; rebase and review the comparison again.",
        "conflict",
        next,
      );
    }

    const approval: ApprovalAuthority = {
      tokenId: token,
      proposalId: proposal.id,
      workspaceId: this.workspace.id,
      principal: proposal.principal,
      path: proposal.targetPath,
      baseRevision: record.expectedRevision,
      contentHash: record.contentHash,
    };
    const result = await this.gate.write({
      principal: proposal.principal,
      sessionId: proposal.sessionId,
      verb: record.expectedExists ? "append" : "write",
      path: proposal.targetPath,
      baseRevision: record.expectedRevision,
      content: proposal.content,
      approval,
    }).catch(async (error: unknown) => {
      if (!lateStoreConflict(error)) throw error;
      const next = await this.save({
        ...proposal,
        status: "conflict" as ProposalStatus,
        denial: null,
      });
      this.invalidateReviews(proposal.id);
      throw new ProposalDecisionError(
        409,
        "The target changed while the write was published. Nothing was written; rebase and review again.",
        "conflict",
        next,
      );
    });
    if (!result.ok) {
      if (result.reason === "conflict") {
        const next = await this.save({
          ...proposal,
          status: "conflict" as ProposalStatus,
          denial: null,
        });
        this.invalidateReviews(proposal.id);
        throw new ProposalDecisionError(
          409,
          "The target changed before the write. Nothing was written; rebase and review again.",
          "conflict",
          next,
        );
      }
      throw new ProposalDecisionError(403, result.detail, "review", proposal);
    }

    const next = await this.save({
      ...proposal,
      status: "applied",
      appliedRevision: result.note.revision,
      decidedAt: new Date(now).toISOString(),
      denial: null,
    });
    this.invalidateReviews(proposal.id);
    await this.policy.audit({
      principal: "user",
      action: "proposal.approve",
      target: proposal.targetPath,
      sessionId: proposal.sessionId,
      grantId: null,
      outcome: "allowed",
      revisionBefore: record.expectedRevision,
      revisionAfter: result.note.revision,
      detail: `Approved proposal ${proposal.id} for one ${
        record.expectedExists ? "append" : "create"
      }; no persistent grant was created.`,
    });
    return {
      proposal: next,
      outcome: "applied",
      detail: `${result.created ? "Created" : "Appended to"} ${proposal.targetPath}.`,
    };
  }

  private async readTarget(path: string): Promise<Note | null> {
    try {
      return await this.store.read(path);
    } catch (e) {
      const missing =
        (e as NodeJS.ErrnoException).code === "ENOENT" ||
        (e as ApiError).status === 404;
      if (!missing) throw e;
      return null;
    }
  }

  private staleness(proposal: Proposal, current: Note | null): string | null {
    if (proposal.baseRevision === null) {
      if (current)
        return "The target note now exists, but this proposal expected to create it. Rebase before approving.";
      return null;
    }
    if (!current)
      return "The target note no longer exists. Rebase before approving; an append is never converted into a create.";
    if (current.revision !== proposal.baseRevision)
      return "The note changed since this proposal was created. Rebase and review the comparison again.";
    return null;
  }

  async reject(id: string): Promise<Proposal> {
    const proposal = await this.get(id);
    if (proposal.status === "applied")
      throw new ApiError(409, "An applied proposal cannot be rejected");
    if (proposal.status === "rejected") return proposal;
    const next = await this.save({
      ...proposal,
      status: "rejected",
      decidedAt: new Date().toISOString(),
      denial: null,
    });
    this.invalidateReviews(proposal.id);
    await this.policy.audit({
      principal: "user",
      action: "proposal.reject",
      target: proposal.targetPath,
      sessionId: proposal.sessionId,
      grantId: null,
      outcome: "allowed",
      revisionBefore: proposal.baseRevision,
      revisionAfter: null,
      detail: `Rejected proposal ${proposal.id}.`,
    });
    return next;
  }

  async rebase(id: string): Promise<Proposal> {
    const proposal = await this.get(id);
    if (proposal.status === "applied" || proposal.status === "rejected")
      throw new ApiError(409, `Proposal already ${proposal.status}`);
    const current = await this.readTarget(proposal.targetPath);
    // Rebasing refreshes the revision, never rewrites the reviewed operation:
    // a deleted append target cannot become a create and a create target that
    // now exists cannot become an append.
    if ((proposal.baseRevision !== null) !== (current !== null)) {
      const next = await this.save({
        ...proposal,
        status: "conflict" as ProposalStatus,
        denial: null,
      });
      this.invalidateReviews(proposal.id);
      throw new ProposalDecisionError(
        409,
        proposal.baseRevision !== null
          ? "The target note no longer exists; rebasing an append would turn it into a create. Nothing was written."
          : "The target note now exists; rebasing a create would turn it into an append. Nothing was written.",
        "conflict",
        next,
      );
    }
    const next = await this.save({
      ...proposal,
      baseRevision: current?.revision ?? null,
      status: "pending",
      denial: null,
    });
    // Rebase requires a fresh review even when the note bytes and revision are
    // unchanged, so every token issued before this transition is dead.
    this.invalidateReviews(proposal.id);
    return next;
  }

  private async save(next: Proposal): Promise<Proposal> {
    const all = await this.store.json<Proposal[]>("proposals", []);
    await this.store.putJson(
      "proposals",
      all.map((p) => (p.id === next.id ? next : p)),
    );
    return next;
  }
}
