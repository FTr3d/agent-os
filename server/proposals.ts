import { randomUUID } from "node:crypto";
import type {
  Digest,
  IngestSession,
  Proposal,
  ProposalStatus,
  Workspace,
} from "../shared/types.js";
import { ApiError, Store } from "./store.js";
import { Policy } from "./policy.js";
import { WriteGate } from "./gate.js";
import { linkFor, readLinkSettings, type LinkSettings } from "./links.js";
import { renderProposal } from "./ingest/extract.js";

export function cursorKey(session: IngestSession): string {
  const last = session.turns[session.turns.length - 1];
  const item = last?.items[last.items.length - 1];
  return `${session.id}:${item?.id ?? "empty"}`;
}

export class Proposals {
  private links: { notes: string[]; settings: LinkSettings } | null = null;
  constructor(
    private store: Store,
    private policy: Policy,
    private gate: WriteGate,
    private workspace: Workspace,
  ) {}

  private async index() {
    if (!this.links) {
      const entries = await this.store.list();
      this.links = {
        notes: entries.filter((e) => e.kind === "file").map((e) => e.path),
        settings: await readLinkSettings(this.workspace.root),
      };
    }
    return this.links;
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

    let exists = true;
    try {
      await this.store.read(proposal.targetPath);
    } catch (e) {
      const missing =
        (e as NodeJS.ErrnoException).code === "ENOENT" ||
        (e as ApiError).status === 404;
      if (!missing) throw e;
      exists = false;
    }

    const result = await this.gate.write({
      principal: proposal.principal,
      sessionId: proposal.sessionId,
      verb: exists ? "append" : "write",
      path: proposal.targetPath,
      baseRevision: exists ? proposal.baseRevision : null,
      content: proposal.content,
    });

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
      return { proposal: next, outcome: "conflict", detail: result.detail };
    }
    const next = await this.save({
      ...proposal,
      status: "applied",
      appliedRevision: result.note.revision,
      decidedAt: new Date().toISOString(),
      denial: null,
    });
    return {
      proposal: next,
      outcome: "applied",
      detail: `${result.created ? "Created" : "Appended to"} ${proposal.targetPath}.`,
    };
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
    let baseRevision: string | null = null;
    try {
      baseRevision = (await this.store.read(proposal.targetPath)).revision;
    } catch (e) {
      const missing =
        (e as NodeJS.ErrnoException).code === "ENOENT" ||
        (e as ApiError).status === 404;
      if (!missing) throw e;
    }
    return this.save({
      ...proposal,
      baseRevision,
      status: "pending",
      denial: null,
    });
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
