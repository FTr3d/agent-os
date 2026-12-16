import { randomUUID } from "node:crypto";
import type {
  AgentPolicy,
  ApprovalTier,
  AuditEntry,
  EffectivePermission,
  Grant,
  GrantScope,
  TierResolution,
  TierRule,
  Verb,
} from "../../shared/types.js";
import { APPROVAL_TIERS, VERBS } from "../../shared/types.js";
import { ApiError, Store, required } from "./store.js";
import { validateWorkspacePath } from "../workspace/files.js";
import { matchesGlob } from "../workspace/workspace.js";
import {
  decideTier,
  widenVerdict,
  TIER_ORDER,
} from "../../shared/policy/tiers.js";

export type Binding = { sessionId?: string | null; taskId?: string | null };

const PRINCIPAL = /^(user|agent:[a-z0-9-]+:[a-z0-9._-]+)$/;

const DEFAULT_TIER: ApprovalTier = "propose";

/**
 * Audit entries that must survive ring rotation. A widening grant is the
 * recorded authority to loosen a tier; the ordinary ring is a bounded log of
 * what happened, not a record of standing authority.
 */
const DURABLE_AUDIT_FILE = "audit-grants";
const DURABLE_AUDIT_ACTIONS = new Set(["policy.tier-grant"]);

/**
 * One audit chain per store. Two Policy instances over the same data root
 * (a reload, a second workspace view) must serialise against each other, so
 * the chain lives beside the store rather than on the instance.
 */
const auditChains = new WeakMap<Store, Promise<unknown>>();

/**
 * Persisted tier policy. One file for the data root because a workspace id is
 * user input and never a filename here. A missing entry is `propose`, never
 * inherited from another workspace.
 */
type TierState = {
  version: 1;
  defaults: Record<string, ApprovalTier>;
  rules: TierRule[];
};

const isTier = (value: unknown): value is ApprovalTier =>
  typeof value === "string" && APPROVAL_TIERS.includes(value as ApprovalTier);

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

/** The scope half of a tier rule, named the way a person reads it. */
export function tierScopeText(rule: Pick<TierRule, "scope">): string {
  if (rule.scope.notePaths.length) return rule.scope.notePaths.join(", ");
  if (rule.scope.globs.length) return rule.scope.globs.join(", ");
  return "whole workspace";
}

/**
 * Specificity of one tier rule lives in `shared/policy/tiers.ts` with the rest of
 * resolution, because the Approvals form renders the same judgement.
 */

function normalizeRule(value: unknown, workspaceId: string): TierRule | null {
  const rule = value as Partial<TierRule> | null;
  if (!rule || typeof rule !== "object") return null;
  if (typeof rule.id !== "string" || !rule.id) return null;
  if (!isTier(rule.tier)) return null;
  const scope = (rule.scope ?? {}) as Partial<TierRule["scope"]>;
  if (scope.workspaceId !== workspaceId) return null;
  const list = (input: unknown): string[] =>
    Array.isArray(input)
      ? input.filter(
          (item): item is string => typeof item === "string" && !!item.trim(),
        )
      : [];
  return {
    id: rule.id,
    principal:
      typeof rule.principal === "string" && rule.principal
        ? rule.principal
        : null,
    scope: {
      workspaceId,
      globs: list(scope.globs),
      notePaths: list(scope.notePaths),
    },
    tier: rule.tier,
    grant: rule.grant === true,
    createdAt: typeof rule.createdAt === "string" ? rule.createdAt : "",
    note: typeof rule.note === "string" ? rule.note.slice(0, 280) : "",
    revokedAt: typeof rule.revokedAt === "string" ? rule.revokedAt : null,
  };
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

  /* ------------------------------------------------------------------ *
   * Approval tiers (Q3, Q7, Q11). One workspace default plus rules that
   * narrow it per agent and/or per path. Resolution reuses the grant model's
   * shape — default deny, most specific wins, conflicts deny — and adds Q11:
   * a rule may tighten freely, and may only widen as an explicit grant that
   * is written to the audit log with its principal, scope and timestamp.
   * ------------------------------------------------------------------ */

  private async tierState(): Promise<TierState> {
    const raw = await this.store.json<Partial<TierState>>("agent-policy", {});
    const defaults: Record<string, ApprovalTier> = {};
    if (raw && typeof raw.defaults === "object" && raw.defaults !== null)
      for (const [id, tier] of Object.entries(raw.defaults))
        if (isTier(tier)) defaults[id] = tier;
    const rules = Array.isArray(raw?.rules)
      ? raw.rules
          .map((rule) => normalizeRule(rule, this.workspaceId))
          .filter((rule): rule is TierRule => rule !== null)
      : [];
    return { version: 1, defaults, rules };
  }

  private defaultTierOf(state: TierState): ApprovalTier {
    return state.defaults[this.workspaceId] ?? DEFAULT_TIER;
  }

  /** The workspace's tier policy, including revoked rules for the audit trail. */
  async agentPolicy(): Promise<AgentPolicy> {
    const state = await this.tierState();
    return {
      workspaceId: this.workspaceId,
      defaultTier: this.defaultTierOf(state),
      rules: state.rules,
    };
  }

  async setDefaultTier(input: unknown): Promise<AgentPolicy> {
    const body = (input ?? {}) as Record<string, unknown>;
    if (!isTier(body.defaultTier))
      throw new ApiError(
        400,
        "defaultTier must be read-only, propose or auto",
        "tier-unknown",
      );
    const next = body.defaultTier;
    const state = await this.tierState();
    const previous = this.defaultTierOf(state);
    if (next === previous) return this.agentPolicy();
    // Q11 holds across a default change too: an unlabelled rule must never
    // become a widening by lowering the default underneath it.
    const blocked = state.rules.filter(
      (rule) =>
        !rule.revokedAt &&
        !rule.grant &&
        TIER_ORDER[rule.tier] > TIER_ORDER[next],
    );
    if (blocked.length)
      throw new ApiError(
        409,
        `Lowering the default to ${next} would turn ${blocked.length === 1 ? "an unlabelled rule" : `${blocked.length} unlabelled rules`} into a widening grant (${blocked
          .map((rule) => `${rule.tier} on ${tierScopeText(rule)}`)
          .join(
            "; ",
          )}). Revoke ${blocked.length === 1 ? "it" : "them"} or re-create ${
          blocked.length === 1 ? "it" : "them"
        } as an explicit grant first.`,
        "tier-default-blocked",
      );
    await this.store.putJson("agent-policy", {
      ...state,
      defaults: { ...state.defaults, [this.workspaceId]: next },
    });
    await this.audit({
      principal: "user",
      action: "policy.default-tier",
      target: this.workspaceId,
      sessionId: null,
      grantId: null,
      outcome: "allowed",
      revisionBefore: null,
      revisionAfter: null,
      detail: `Agent write default: ${previous} → ${next}.`,
    });
    return this.agentPolicy();
  }

  async createTierRule(input: unknown): Promise<TierRule> {
    const body = (input ?? {}) as Record<string, unknown>;
    const principalInput = body.principal;
    if (
      principalInput !== undefined &&
      principalInput !== null &&
      principalInput !== ""
    ) {
      if (typeof principalInput !== "string" || !PRINCIPAL.test(principalInput))
        throw new ApiError(
          400,
          "principal must be `agent:<runtime>:<profile>` or null for every agent",
          "tier-principal-invalid",
        );
      if (principalInput === "user")
        throw new ApiError(
          400,
          "The user owns the workspace; a tier rule can only narrow an agent",
          "tier-principal-invalid",
        );
    }
    const principal =
      typeof principalInput === "string" && principalInput
        ? principalInput
        : null;

    const scope = body.scope as Partial<TierRule["scope"]> | undefined;
    if (scope !== undefined && (typeof scope !== "object" || scope === null))
      throw new ApiError(400, "scope must be an object", "tier-scope-invalid");
    if (
      scope &&
      scope.workspaceId !== undefined &&
      scope.workspaceId !== this.workspaceId
    )
      throw new ApiError(
        400,
        "A tier rule must name this workspace",
        "tier-scope-invalid",
      );
    const text = (value: unknown): string[] =>
      Array.isArray(value)
        ? [
            ...new Set(
              value.filter(
                (item): item is string =>
                  typeof item === "string" && !!item.trim(),
              ),
            ),
          ]
        : [];
    const globs = text(scope?.globs);
    const notePaths = text(scope?.notePaths);
    if (!principal && !globs.length && !notePaths.length)
      throw new ApiError(
        400,
        "A tier rule must name an agent, a glob or a note path",
        "tier-scope-invalid",
      );
    if (!isTier(body.tier))
      throw new ApiError(
        400,
        "tier must be read-only, propose or auto",
        "tier-unknown",
      );
    const tier = body.tier;

    const state = await this.tierState();
    const defaultTier = this.defaultTierOf(state);
    // Q11 is about the tier that already governs these paths, not about the
    // workspace default alone: a tightening glob makes a later, more specific
    // `auto` rule a widening even while the default is itself `auto`.
    const verdict = widenVerdict(
      { defaultTier, rules: state.rules },
      { principal, scope: { globs, notePaths }, tier },
    );
    const widens = verdict.widens;
    if (widens && body.grant !== true)
      throw new ApiError(
        400,
        `${tier} on ${globs.length ? globs.join(", ") : notePaths.join(", ") || "whole workspace"} would widen the ${verdict.baseline} that governs ${verdict.at ?? "this scope"}. Only an explicit grant may widen: pass grant: true to record and log it.`,
        "tier-widen-requires-grant",
      );

    const rule: TierRule = {
      id: randomUUID(),
      principal,
      scope: { workspaceId: this.workspaceId, globs, notePaths },
      tier,
      grant: widens,
      createdAt: new Date().toISOString(),
      note: typeof body.note === "string" ? body.note.slice(0, 280) : "",
      revokedAt: null,
    };
    // A widening grant is audited BEFORE it is stored: an unlogged widening is
    // the failure Q11 exists to prevent, while a log entry for a rule that
    // failed to persist only over-reports.
    if (widens)
      await this.audit({
        // The person owning the workspace is the actor; the rule's principal
        // is what the grant was widened FOR and stays in the detail/target.
        principal: "user",
        action: "policy.tier-grant",
        target: tierScopeText(rule),
        sessionId: null,
        grantId: null,
        outcome: "allowed",
        revisionBefore: null,
        revisionAfter: null,
        detail: `Widening grant: ${tier} on ${tierScopeText(rule)} for ${
          principal ?? "every agent"
        }, widening the ${verdict.baseline} that governs ${verdict.at ?? "this scope"}. Explicit and logged.`,
      });
    await this.store.putJson("agent-policy", {
      ...state,
      rules: [...state.rules, rule],
    });
    if (!widens)
      await this.audit({
        principal: "user",
        action: "policy.tier-rule",
        target: tierScopeText(rule),
        sessionId: null,
        grantId: null,
        outcome: "allowed",
        revisionBefore: null,
        revisionAfter: null,
        detail: `${tier} on ${tierScopeText(rule)} for ${principal ?? "every agent"}.`,
      });
    return rule;
  }

  async revokeTierRule(id: string): Promise<TierRule> {
    const state = await this.tierState();
    const rule = state.rules.find((candidate) => candidate.id === id);
    if (!rule) throw new ApiError(404, "Tier rule not found");
    if (rule.revokedAt) return rule;
    const next = { ...rule, revokedAt: new Date().toISOString() };
    await this.store.putJson("agent-policy", {
      ...state,
      rules: state.rules.map((candidate) =>
        candidate.id === id ? next : candidate,
      ),
    });
    await this.audit({
      principal: "user",
      action: "policy.tier-revoke",
      target: tierScopeText(rule),
      sessionId: null,
      grantId: null,
      outcome: "allowed",
      revisionBefore: null,
      revisionAfter: null,
      detail: `Revoked ${rule.tier} on ${tierScopeText(rule)} for ${
        rule.principal ?? "every agent"
      }${rule.grant ? " (widening grant)" : ""}.`,
    });
    return next;
  }

  /**
   * The tier for one (principal, path). Most specific rule wins; ties that
   * disagree resolve to the stricter tier, so no glob can escalate a write.
   * An unlabelled widening (only reachable through a hand-edited state file,
   * because creation and default changes both refuse it) never takes effect.
   */
  async tierFor(
    principal: string,
    path: string,
    _binding: Binding = {},
  ): Promise<TierResolution> {
    const workspaceId = this.workspaceId;
    const state = await this.tierState();
    const defaultTier = this.defaultTierOf(state);
    const base = { workspaceId, principal, path };
    if (principal === "user")
      return {
        ...base,
        tier: "auto",
        ruleId: null,
        reason: "The user owns the workspace.",
      };
    // Resolution lives in `shared/policy/tiers.ts` so the Approvals form judges a
    // draft rule exactly the way this call resolves the rules it files.
    const decision = decideTier(defaultTier, state.rules, principal, path);
    if (decision.suppressed)
      return {
        ...base,
        tier: decision.tier,
        ruleId: null,
        reason: `An unlabelled ${decision.suppressed.tier} rule on ${tierScopeText(decision.suppressed)} would widen the ${defaultTier} workspace default, so it is not applied.`,
      };
    if (!decision.rule)
      return {
        ...base,
        tier: defaultTier,
        ruleId: null,
        reason: `The workspace default is ${defaultTier}.`,
      };
    return {
      ...base,
      tier: decision.tier,
      ruleId: decision.rule.id,
      reason: decision.conflict
        ? `Conflicting rules on ${tierScopeText(decision.rule)} resolve to the stricter ${decision.rule.tier}.`
        : `${decision.tier} by the rule on ${tierScopeText(decision.rule)}.`,
    };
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

  /**
   * The audit trail is two records. The ring is the ordinary, bounded list
   * every write appends to (newest last, capped at 500 so the file cannot grow
   * without limit). A widening grant is a different statement — it is the
   * recorded authority to loosen a tier — so it is also appended to its own
   * durable list that no ring rotation can evict.
   */
  async audit(entry: Omit<AuditEntry, "id" | "at">): Promise<AuditEntry> {
    const full: AuditEntry = {
      ...entry,
      id: randomUUID(),
      at: new Date().toISOString(),
    };
    // Read-modify-write under one chain per store: two concurrent audits must
    // not both read the same list and drop each other's entry, which is
    // exactly how a grant record disappears.
    return this.withAuditLock(async () => {
      const log = await this.store.json<AuditEntry[]>("audit", []);
      // Newest last; cap keeps the file bounded without losing recent history.
      await this.store.putJson("audit", [...log, full].slice(-500));
      if (DURABLE_AUDIT_ACTIONS.has(full.action)) {
        const durable = await this.store.json<AuditEntry[]>(
          DURABLE_AUDIT_FILE,
          [],
        );
        await this.store.putJson(DURABLE_AUDIT_FILE, [...durable, full]);
      }
      return full;
    });
  }

  /**
   * Newest first, ring plus every durable grant, each entry once. The durable
   * list is merged in rather than replaced so a grant stays visible after the
   * ring has rotated past it.
   */
  async auditLog(limit = 100): Promise<AuditEntry[]> {
    const [ring, durable] = await Promise.all([
      this.store.json<AuditEntry[]>("audit", []),
      this.store.json<AuditEntry[]>(DURABLE_AUDIT_FILE, []),
    ]);
    const seen = new Set<string>();
    const merged: AuditEntry[] = [];
    for (const entry of [...ring, ...durable]) {
      if (!entry || typeof entry.id !== "string" || seen.has(entry.id))
        continue;
      seen.add(entry.id);
      merged.push(entry);
    }
    merged.sort((left, right) =>
      left.at < right.at ? -1 : left.at > right.at ? 1 : 0,
    );
    return merged.slice(-limit).reverse();
  }

  /** One audit read-modify-write at a time per store, wherever it is called. */
  private withAuditLock<T>(task: () => Promise<T>): Promise<T> {
    const previous = auditChains.get(this.store) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(task);
    auditChains.set(this.store, next);
    void next
      .finally(() => {
        if (auditChains.get(this.store) === next)
          auditChains.delete(this.store);
      })
      .catch(() => {});
    return next;
  }
}
