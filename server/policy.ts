import { randomUUID } from "node:crypto";
import type {
  AuditEntry,
  EffectivePermission,
  Grant,
  GrantScope,
  Verb,
} from "../shared/types.js";
import { VERBS } from "../shared/types.js";
import { ApiError, Store, required } from "./store.js";
import { validateWorkspacePath } from "./files.js";
import { matchesGlob } from "./workspace.js";

export type Binding = { sessionId?: string | null; taskId?: string | null };

const PRINCIPAL = /^(user|agent:[a-z0-9-]+:[a-z0-9._-]+)$/;

function rank(scope: GrantScope): number {
  if (scope.taskId) return 4;
  if (scope.sessionId) return 3;
  if (scope.notePaths.length) return 2;
  if (scope.globs.length) return 1;
  return 0;
}

function scopeMatches(
  scope: GrantScope,
  workspaceId: string,
  path: string,
  binding: Binding,
): boolean {
  if (scope.workspaceId !== workspaceId) return false;
  if (scope.taskId && scope.taskId !== binding.taskId) return false;
  if (scope.sessionId && scope.sessionId !== binding.sessionId) return false;
  if (scope.notePaths.length && !scope.notePaths.includes(path)) return false;
  if (
    scope.globs.length &&
    !scope.globs.some((glob) => matchesGlob(path, glob))
  )
    return false;
  return true;
}

function scopeText(scope: GrantScope): string {
  if (scope.taskId) return `task ${scope.taskId}`;
  if (scope.sessionId) return `session ${scope.sessionId}`;
  if (scope.notePaths.length) return scope.notePaths.join(", ");
  if (scope.globs.length) return scope.globs.join(", ");
  return "whole workspace";
}

export class Policy {
  constructor(
    private store: Store,
    private workspaceId: string,
  ) {}

  async list(): Promise<Grant[]> {
    return this.store.json<Grant[]>("grants", []);
  }

  async create(input: unknown): Promise<Grant> {
    const body = (input ?? {}) as Partial<Grant>;
    const principal = required(body.principal, "principal");
    if (!PRINCIPAL.test(principal))
      throw new ApiError(
        400,
        "principal must be `user` or `agent:<runtime>:<profile>`",
      );
    const scope = body.scope as Partial<GrantScope> | undefined;
    if (!scope || typeof scope !== "object")
      throw new ApiError(400, "scope is required");
    const globs = Array.isArray(scope.globs)
      ? scope.globs.filter(
          (g): g is string => typeof g === "string" && !!g.trim(),
        )
      : [];
    const notePaths = Array.isArray(scope.notePaths)
      ? scope.notePaths.filter(
          (p): p is string => typeof p === "string" && !!p.trim(),
        )
      : [];
    if (
      scope.workspaceId !== this.workspaceId ||
      (!globs.length && !notePaths.length && !scope.sessionId && !scope.taskId)
    )
      throw new ApiError(
        400,
        "A grant must name this workspace and a scope (globs, a note, a session or a task)",
      );
    const verbs = Array.isArray(body.verbs)
      ? [...new Set(body.verbs)].filter((v): v is Verb =>
          VERBS.includes(v as Verb),
        )
      : [];
    if (!verbs.length) throw new ApiError(400, "verbs must be a nonempty list");
    // An agent may propose, not write, unless the user explicitly says so.
    const grant: Grant = {
      id: randomUUID(),
      principal,
      scope: {
        workspaceId: this.workspaceId,
        globs,
        notePaths,
        sessionId:
          typeof scope.sessionId === "string" && scope.sessionId
            ? scope.sessionId
            : null,
        taskId:
          typeof scope.taskId === "string" && scope.taskId
            ? scope.taskId
            : null,
      },
      verbs,
      createdAt: new Date().toISOString(),
      revokedAt: null,
      note: typeof body.note === "string" ? body.note.slice(0, 280) : "",
    };
    const grants = await this.list();
    await this.store.putJson("grants", [...grants, grant]);
    try {
      await this.audit({
        principal: "user",
        action: "grant.create",
        target: principal,
        sessionId: grant.scope.sessionId,
        grantId: grant.id,
        outcome: "allowed",
        revisionBefore: null,
        revisionAfter: null,
        detail: `${verbs.join(",")} on ${scopeText(grant.scope)}`,
      });
    } catch (error) {
      throw new ApiError(
        503,
        `The grant was saved but its audit entry failed; reload grants before retrying. ${error instanceof Error ? error.message : ""}`,
        "AUDIT_FAILED",
        { grantId: grant.id, grant },
      );
    }
    return grant;
  }

  async revoke(id: string): Promise<Grant> {
    const grants = await this.list();
    const grant = grants.find((g) => g.id === id);
    if (!grant) throw new ApiError(404, "Grant not found");
    if (grant.revokedAt) return grant;
    const next = { ...grant, revokedAt: new Date().toISOString() };
    await this.store.putJson(
      "grants",
      grants.map((g) => (g.id === id ? next : g)),
    );
    try {
      await this.audit({
        principal: "user",
        action: "grant.revoke",
        target: grant.principal,
        sessionId: grant.scope.sessionId,
        grantId: grant.id,
        outcome: "allowed",
        revisionBefore: null,
        revisionAfter: null,
        detail: scopeText(grant.scope),
      });
    } catch (error) {
      throw new ApiError(
        503,
        `The revocation was saved but its audit entry failed; reload grants before retrying. ${error instanceof Error ? error.message : ""}`,
        "AUDIT_FAILED",
        { grantId: grant.id, grant: next },
      );
    }
    return next;
  }

  /**
   * Default deny. Most specific binding wins; two equally specific grants that
   * disagree resolve to deny, so a broad grant can never widen a narrow one.
   */
  async effective(
    principal: string,
    path: string,
    verb: Verb,
    binding: Binding = {},
  ): Promise<EffectivePermission> {
    const workspaceId = this.workspaceId;
    const sessionId = binding.sessionId ?? null;
    const taskId = binding.taskId ?? null;
    if (principal === "user")
      return {
        workspaceId,
        principal,
        path,
        verb,
        sessionId,
        taskId,
        allowed: true,
        reason: "The user owns the workspace.",
        grantId: null,
      };
    const grants = (await this.list()).filter(
      (g) => !g.revokedAt && g.principal === principal,
    );
    const matching = grants.filter((g) =>
      scopeMatches(g.scope, this.workspaceId, path, binding),
    );
    if (!matching.length)
      return {
        workspaceId,
        principal,
        path,
        verb,
        sessionId,
        taskId,
        allowed: false,
        reason: `No grant covers ${path} for ${principal}.`,
        grantId: null,
      };
    const top = Math.max(...matching.map((g) => rank(g.scope)));
    const specific = matching.filter((g) => rank(g.scope) === top);
    const deniers = specific.filter((g) => !g.verbs.includes(verb));
    if (deniers.length)
      return {
        workspaceId,
        principal,
        path,
        verb,
        sessionId,
        taskId,
        allowed: false,
        reason:
          specific.length > 1
            ? `Conflicting ${scopeText(specific[0].scope)} grants: one does not allow ${verb}.`
            : `Grant for ${scopeText(specific[0].scope)} does not allow ${verb}.`,
        grantId: specific[0].id,
      };
    return {
      workspaceId,
      principal,
      path,
      verb,
      sessionId,
      taskId,
      allowed: true,
      reason: `Allowed by grant on ${scopeText(specific[0].scope)}.`,
      grantId: specific[0].id,
    };
  }

  /** Validated inspection that binds and echoes the exact examined identity. */
  async inspect(input: unknown): Promise<EffectivePermission> {
    const body = (input ?? {}) as Record<string, unknown>;
    const principal = required(body.principal, "principal");
    if (!PRINCIPAL.test(principal))
      throw new ApiError(
        400,
        "principal must be `user` or `agent:<runtime>:<profile>`",
      );
    const verb = body.verb as Verb;
    if (!VERBS.includes(verb)) throw new ApiError(400, "Unknown verb");
    const path = validateWorkspacePath(body.path, { allowDotfiles: true });
    const bindingValue = (value: unknown, name: string): string | null => {
      if (value === undefined || value === null) return null;
      if (typeof value !== "string")
        throw new ApiError(400, `${name} must be text`);
      const trimmed = value.trim();
      if (!trimmed) return null;
      if (trimmed.length > 200 || /[\x00-\x1f\x7f]/.test(trimmed))
        throw new ApiError(400, `${name} is invalid`);
      return trimmed;
    };
    return this.effective(principal, path, verb, {
      sessionId: bindingValue(body.sessionId, "sessionId"),
      taskId: bindingValue(body.taskId, "taskId"),
    });
  }

  async audit(entry: Omit<AuditEntry, "id" | "at">): Promise<AuditEntry> {
    const full: AuditEntry = {
      ...entry,
      id: randomUUID(),
      at: new Date().toISOString(),
    };
    const log = await this.store.json<AuditEntry[]>("audit", []);
    // Newest last; cap keeps the file bounded without losing recent history.
    await this.store.putJson("audit", [...log, full].slice(-500));
    return full;
  }

  async auditLog(limit = 100): Promise<AuditEntry[]> {
    return (await this.store.json<AuditEntry[]>("audit", []))
      .slice(-limit)
      .reverse();
  }
}
