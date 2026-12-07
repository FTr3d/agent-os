import type { Note, Verb } from "../shared/types.js";
import { ApiError, Store } from "./store.js";
import { Policy } from "./policy.js";
import type { Recovery } from "./recovery.js";

export type GateRequest = {
  principal: string;
  sessionId?: string | null;
  taskId?: string | null;
  verb: Extract<Verb, "append" | "write" | "delete" | "rename">;
  path: string;
  /** Expected revision. `null` means "must not exist". */
  baseRevision?: string | null;
  content: string;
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

  async write(request: GateRequest): Promise<GateResult> {
    const permission = await this.policy.effective(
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
      const note = await this.protected(
        `agent:${request.verb}`,
        request.principal,
        () => this.store.update(request.path, existing.revision, content),
      );
      await this.policy.audit({
        principal: request.principal,
        action: request.verb,
        target: request.path,
        sessionId: request.sessionId ?? null,
        grantId: permission.grantId,
        outcome: "allowed",
        revisionBefore: existing.revision,
        revisionAfter: note.revision,
        detail: `Applied ${request.verb} via grant ${permission.grantId ?? "none"}.`,
      });
      return {
        ok: true,
        note,
        created: false,
        revisionBefore: existing.revision,
      };
    }

    if (request.verb === "append")
      return {
        ok: false,
        reason: "conflict",
        detail: "The target no longer exists.",
      };
    const note = await this.protected(
      `agent:${request.verb}`,
      request.principal,
      () => this.store.create(request.path, request.content),
    );
    await this.policy.audit({
      principal: request.principal,
      action: "create",
      target: request.path,
      sessionId: request.sessionId ?? null,
      grantId: permission.grantId,
      outcome: "allowed",
      revisionBefore: null,
      revisionAfter: note.revision,
      detail: `Created via grant ${permission.grantId ?? "none"}.`,
    });
    return { ok: true, note, created: true, revisionBefore: null };
  }
}
