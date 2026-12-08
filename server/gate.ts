import { promises as fs, constants } from "node:fs";
import type { Note, Verb } from "../shared/types.js";
import { ApiError, Store, revision as contentRevision } from "./store.js";
import { Policy } from "./policy.js";
import type { Recovery } from "./recovery.js";

/** A late filesystem change detected during conditional publication. */
class LateConflict extends Error {}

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
  | { ok: false; reason: "denied" | "conflict"; detail: string };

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

  private async protected<T>(cause: string, principal: string, task: () => Promise<T>) {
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

  /**
   * Append to an existing note without ever recreating it. Store.atomic writes
   * a temp file and renames it, which silently creates the target if an
   * external writer deleted it after the revision check. Opening the existing
   * inode without O_CREAT, appending with O_APPEND, and re-checking the inode
   * after the write keeps a deletion a conflict instead of a create.
   */
  private async appendExisting(existing: Note, addition: string): Promise<Note> {
    const file = await this.store.safe(existing.path);
    const link = await fs.lstat(file);
    if (link.isSymbolicLink())
      throw new ApiError(400, "Symlinks are not supported");
    if (!link.isFile()) throw new ApiError(400, "Not a file");
    let handle: import("node:fs/promises").FileHandle | null = null;
    try {
      handle = await fs.open(file, constants.O_RDWR | constants.O_APPEND);
      const stat = await handle.stat();
      if (!stat.isFile() || stat.ino !== link.ino)
        throw new LateConflict("The target changed before the append was published.");
      const current = await handle.readFile("utf8");
      if (contentRevision(current) !== existing.revision)
        throw new LateConflict("The note changed before the append was published.");
      const content = current.replace(/\n*$/, "\n") + addition;
      await handle.write(addition);
      await handle.sync();
      const after = await fs.lstat(file).catch(() => null);
      if (!after || after.ino !== stat.ino)
        throw new LateConflict("The target disappeared before the append was published.");
      const observed = await fs.readFile(file, "utf8");
      if (observed !== content)
        throw new LateConflict("The target changed while the append was published.");
      return {
        path: existing.path,
        content: observed,
        revision: contentRevision(observed),
      };
    } catch (error) {
      if (error instanceof LateConflict) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT")
        throw new LateConflict("The target no longer exists.");
      throw error;
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
  }

  private async lateConflict(
    request: GateRequest,
    grantId: string | null,
    revisionBefore: string | null,
    detail: string,
  ): Promise<GateResult> {
    await this.policy.audit({
      principal: request.principal,
      action: request.verb,
      target: request.path,
      sessionId: request.sessionId ?? null,
      grantId,
      outcome: "conflict",
      revisionBefore,
      revisionAfter: null,
      detail,
    });
    return { ok: false, reason: "conflict", detail };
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
          { sessionId: request.sessionId ?? null, taskId: request.taskId ?? null },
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
          detail: "The note changed since this proposal was created.",
        };
      }
      const content =
        request.verb === "append"
          ? existing.content.replace(/\n*$/, "\n") + request.content
          : request.content;
      let note: Note;
      if (request.verb === "append") {
        try {
          note = await this.protected(
            `agent:${request.verb}`,
            request.principal,
            () => this.appendExisting(existing, request.content),
          );
        } catch (error) {
          if (error instanceof LateConflict)
            return this.lateConflict(
              request,
              permission.grantId,
              existing.revision,
              `${error.message} Nothing was written.`,
            );
          throw error;
        }
      } else {
        try {
          note = await this.protected(
            `agent:${request.verb}`,
            request.principal,
            () => this.store.update(request.path, existing.revision, content),
          );
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "ENOENT")
            return this.lateConflict(
              request,
              permission.grantId,
              existing.revision,
              "The target disappeared before the write. Nothing was written.",
            );
          throw error;
        }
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
        detail: "The target no longer exists; an append was not converted into a create.",
      });
      return {
        ok: false,
        reason: "conflict",
        detail: "The target no longer exists.",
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
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EEXIST")
        return this.lateConflict(
          request,
          permission.grantId,
          null,
          "The target now exists; a create was not converted into an append.",
        );
      throw error;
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
