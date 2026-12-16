import type { Note, Verb } from "../../shared/types.js";
import { ApiError, Store, revision as contentRevision } from "./store.js";
import { Policy } from "./policy.js";
import type { Recovery } from "../workspace/recovery.js";

function approvalDetail(request: GateRequest, text: string): string {
  return request.approval
    ? `${text} under single-use user approval for proposal ${request.approval.proposalId}.`
    : text;
}

/**
 * A single-use authorization created by the server when a person reviews one
 * pending proposal. It is never persisted as a grant and is only valid for the
 * exact append/create described by the reviewed proposal.
 */
export type ApprovalAuthority = {
  tokenId: string;
  proposalId: string;
  workspaceId: string;
  principal: string;
  path: string;
  baseRevision: string | null;
  contentHash: string;
};

export type GateRequest = {
  principal: string;
  sessionId?: string | null;
  taskId?: string | null;
  verb: Extract<Verb, "append" | "write" | "delete" | "rename">;
  path: string;
  /** Expected revision. `null` means "must not exist". */
  baseRevision?: string | null;
  content: string;
  /** User approval for exactly this proposal; bypasses only the grant lookup. */
  approval?: ApprovalAuthority;
};

export type GateResult =
  | { ok: true; note: Note; created: boolean; revisionBefore: string | null }
  | {
      ok: false;
      reason: "denied" | "conflict";
      detail: string;
      /** Whether any reviewed byte may have been published. */
      effect?: "none" | "uncertain";
    };

/**
 * The single chokepoint for agent writes. Every proposal apply, and any future
 * agent-facing endpoint, must call `write` — there is no second write path.
 */
export class WriteGate {
  constructor(
    private store: Store,
    private policy: Policy,
    private recovery?: Recovery,
    private workspaceId?: string,
  ) {}

  private async protected<T>(
    cause: string,
    principal: string,
    task: () => Promise<T>,
  ) {
    if (!this.recovery || !this.workspaceId) return task();
    return this.recovery.mutate(
      this.workspaceId,
      { cause, actor: principal },
      task,
    );
  }

  /**
   * The client never chooses this object; the proposal service constructs it
   * from a consumed review token. Still re-check every binding here so a bug or
   * a direct caller cannot stretch one approval to another write.
   */
  private approvalProblem(request: GateRequest): string | null {
    const approval = request.approval;
    if (!approval) return null;
    if (request.verb !== "append" && request.verb !== "write")
      return "A single-proposal approval only authorizes an append or create.";
    if (!this.workspaceId || approval.workspaceId !== this.workspaceId)
      return "The approval is for a different workspace.";
    if (approval.principal !== request.principal)
      return "The approval is for a different principal.";
    if (approval.path !== request.path)
      return "The approval is for a different target.";
    if (approval.baseRevision !== (request.baseRevision ?? null))
      return "The approval is for a different base revision.";
    if (approval.contentHash !== contentRevision(request.content))
      return "The approval is for different reviewed content.";
    return null;
  }

  private async readIfAny(path: string): Promise<Note | null> {
    try {
      return await this.store.read(path);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || (error as ApiError).status === 404) return null;
      throw error;
    }
  }

  /**
   * Publish through the owning Store so the existing path containment, symlink
   * refusal, atomic temp-file write, recovery journal/checkpoint and mode
   * preservation stay in force. This deliberately holds no writable descriptor:
   * a path-based rename can never mutate a file that was moved outside the
   * workspace, unlike the previous inode append.
   *
   * Residual POSIX boundary: Node exposes no conditional rename/CAS. If an
   * external writer deletes the target after Store.update's revision read but
   * before its rename, the rename can still create the target; if it writes
   * between that read and the rename, its bytes can be replaced. These windows
   * cannot be eliminated here and are reported as an explicit limit, not as a
   * property this implementation proves.
   */
  private async conflict(
    request: GateRequest,
    grantId: string | null,
    revisionBefore: string | null,
    revisionAfter: string | null,
    outcome: "conflict" | "failed",
    detail: string,
  ): Promise<GateResult> {
    await this.policy.audit({
      principal: request.principal,
      action: request.verb,
      target: request.path,
      sessionId: request.sessionId ?? null,
      grantId,
      outcome,
      revisionBefore,
      revisionAfter,
      detail,
    });
    return {
      ok: false,
      reason: "conflict",
      detail,
      effect: outcome === "failed" ? "uncertain" : "none",
    };
  }

  /**
   * The Store write may have completed before a later read/rename/sync error
   * surfaced. Reconcile against the observed note: an exact expected revision is
   * a success; anything else is an uncertain effect that must be verified, not
   * described as "nothing was written".
   */
  private async publicationFailure(
    request: GateRequest,
    grantId: string | null,
    revisionBefore: string,
    expectedContent: string,
    error: unknown,
  ): Promise<GateResult> {
    // Recovery/journal failures (and any other owned-service error) must
    // propagate: a completed-looking file write is not protected success.
    if (error instanceof ApiError && error.status !== 409) throw error;
    const observed = await this.readIfAny(request.path);
    if (observed && observed.revision === contentRevision(expectedContent)) {
      await this.policy.audit({
        principal: request.principal,
        action: request.verb,
        target: request.path,
        sessionId: request.sessionId ?? null,
        grantId,
        outcome: "allowed",
        revisionBefore,
        revisionAfter: observed.revision,
        detail: approvalDetail(
          request,
          "Recovered a completed write after a late publication error.",
        ),
      });
      return {
        ok: true,
        note: observed,
        created: false,
        revisionBefore,
      };
    }
    const preEffect =
      error instanceof ApiError &&
      error.status === 409 &&
      observed !== null &&
      observed.revision !== contentRevision(expectedContent);
    if (preEffect)
      return this.conflict(
        request,
        grantId,
        revisionBefore,
        null,
        "conflict",
        "The note changed before the append was published. Nothing was written by this approval.",
      );
    const detail = observed
      ? "The note changed while the append was being published. The reviewed addition may already be present; verify the note and recovery state before retrying."
      : "The target disappeared while the append was being published. The reviewed addition may or may not have been written; verify the note and recovery state before retrying.";
    return this.conflict(
      request,
      grantId,
      revisionBefore,
      observed?.revision ?? null,
      "failed",
      detail,
    );
  }

  async write(request: GateRequest): Promise<GateResult> {
    const approvalProblem = this.approvalProblem(request);
    if (approvalProblem) {
      await this.policy.audit({
        principal: request.principal,
        action: request.verb,
        target: request.path,
        sessionId: request.sessionId ?? null,
        grantId: null,
        outcome: "denied",
        revisionBefore: null,
        revisionAfter: null,
        detail: approvalProblem,
      });
      return { ok: false, reason: "denied", detail: approvalProblem };
    }
    const approval = request.approval;
    const permission = approval
      ? {
          principal: request.principal,
          path: request.path,
          verb: request.verb,
          allowed: true,
          reason: `Approved by the user for proposal ${approval.proposalId} only.`,
          grantId: null,
        }
      : await this.policy.effective(
          request.principal,
          request.path,
          request.verb,
          {
            sessionId: request.sessionId ?? null,
            taskId: request.taskId ?? null,
          },
        );
    if (!permission.allowed) {
      await this.policy.audit({
        principal: request.principal,
        action: request.verb,
        target: request.path,
        sessionId: request.sessionId ?? null,
        grantId: permission.grantId,
        outcome: "denied",
        revisionBefore: null,
        revisionAfter: null,
        detail: permission.reason,
      });
      return { ok: false, reason: "denied", detail: permission.reason };
    }

    let existing: Note | null = null;
    try {
      existing = await this.store.read(request.path);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && (e as ApiError).status !== 404) throw e;
    }

    if (existing) {
      if (
        request.baseRevision !== undefined &&
        request.baseRevision !== existing.revision
      ) {
        await this.policy.audit({
          principal: request.principal,
          action: request.verb,
          target: request.path,
          sessionId: request.sessionId ?? null,
          grantId: permission.grantId,
          outcome: "conflict",
          revisionBefore: existing.revision,
          revisionAfter: null,
          detail: "Target changed since the proposal was created.",
        });
        return {
          ok: false,
          reason: "conflict",
          detail:
            "The note changed since this proposal was created. Nothing was written.",
        };
      }
      const content =
        request.verb === "append"
          ? existing.content.replace(/\n*$/, "\n") + request.content
          : request.content;
      let note: Note;
      try {
        note = await this.protected(
          `agent:${request.verb}`,
          request.principal,
          () => this.store.update(request.path, existing.revision, content),
        );
      } catch (error) {
        return this.publicationFailure(
          request,
          permission.grantId,
          existing.revision,
          content,
          error,
        );
      }
      await this.policy.audit({
        principal: request.principal,
        action: request.verb,
        target: request.path,
        sessionId: request.sessionId ?? null,
        grantId: permission.grantId,
        outcome: "allowed",
        revisionBefore: existing.revision,
        revisionAfter: note.revision,
        detail: approval
          ? `Applied ${request.verb} under single-use user approval for proposal ${approval.proposalId}.`
          : `Applied ${request.verb} via grant ${permission.grantId ?? "none"}.`,
      });
      return {
        ok: true,
        note,
        created: false,
        revisionBefore: existing.revision,
      };
    }

    if (request.verb === "append") {
      await this.policy.audit({
        principal: request.principal,
        action: request.verb,
        target: request.path,
        sessionId: request.sessionId ?? null,
        grantId: permission.grantId,
        outcome: "conflict",
        revisionBefore: null,
        revisionAfter: null,
        detail:
          "The target no longer exists; an append was not converted into a create.",
      });
      return {
        ok: false,
        reason: "conflict",
        detail:
          "The target no longer exists; an append is never converted into a create. Nothing was written.",
      };
    }
    let note: Note;
    try {
      note = await this.protected(
        `agent:${request.verb}`,
        request.principal,
        () => this.store.create(request.path, request.content),
      );
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EEXIST")
        return this.conflict(
          request,
          permission.grantId,
          null,
          null,
          "conflict",
          "The target now exists; the reviewed create was not converted into an append and nothing was written.",
        );
      const observed = await this.readIfAny(request.path);
      if (observed && observed.revision === contentRevision(request.content))
        return {
          ok: true,
          note: observed,
          created: true,
          revisionBefore: null,
        };
      return this.conflict(
        request,
        permission.grantId,
        null,
        observed?.revision ?? null,
        "failed",
        observed
          ? "The target changed while the create was being published. The reviewed content may already be present; verify the note and recovery state before retrying."
          : "The target disappeared while the create was being published; the reviewed content may or may not have been written. Verify the note and recovery state before retrying.",
      );
    }
    await this.policy.audit({
      principal: request.principal,
      action: "create",
      target: request.path,
      sessionId: request.sessionId ?? null,
      grantId: permission.grantId,
      outcome: "allowed",
      revisionBefore: null,
      revisionAfter: note.revision,
      detail: approval
        ? `Created under single-use user approval for proposal ${approval.proposalId}.`
        : `Created via grant ${permission.grantId ?? "none"}.`,
    });
    return { ok: true, note, created: true, revisionBefore: null };
  }
}
