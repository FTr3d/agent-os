import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AuditEntry,
  EffectivePermission,
  Grant,
  GrantScope,
  Verb,
  Workspace,
} from "../../shared/types";
import { VERBS } from "../../shared/types";
import { api, ApiError, type GrantInput } from "../api";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { registerShellUtility } from "../navigation";
import "./permissions.css";

const PRINCIPAL = /^(user|agent:[a-z0-9-]+:[a-z0-9._-]+)$/;
const AUDIT_LIMIT = 50;

const VERB_LABELS: Record<Verb, string> = {
  read: "Read",
  propose: "Propose",
  append: "Append",
  write: "Write",
  delete: "Delete",
  rename: "Rename",
};

const VERB_HELP: Record<Verb, string> = {
  read: "See note contents and listings.",
  propose: "Create proposals without writing.",
  append: "Add to existing notes.",
  write: "Create and replace note contents.",
  delete: "Move notes to the trash.",
  rename: "Change note paths.",
};

type ScopeMode = "paths" | "notes" | "workspace";

type GrantDraft = {
  principal: string;
  scope: GrantScope;
  verbs: Verb[];
  note: string;
  wholeWorkspace: boolean;
};

/** Immutable identity of one effective-permission request. */
type InspectContext = {
  workspaceId: string;
  principal: string;
  path: string;
  verb: Verb;
  sessionId: string | null;
  taskId: string | null;
};

function sameInspection(
  left: InspectContext,
  right: InspectContext | null,
): boolean {
  return (
    !!right &&
    left.workspaceId === right.workspaceId &&
    left.principal === right.principal &&
    left.path === right.path &&
    left.verb === right.verb &&
    left.sessionId === right.sessionId &&
    left.taskId === right.taskId
  );
}

function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Try again.";
}

function linesOf(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function safePath(value: string, allowGlob: boolean): string | null {
  if (!value || value.length > 1024 || value.trim() !== value)
    return "Paths must be nonempty, trimmed and at most 1024 characters.";
  if (/[\u0000-\u001f\u007f]/.test(value))
    return "Paths cannot contain control characters.";
  if (value.includes("\\") || value.startsWith("/"))
    return "Paths must stay inside the workspace: no leading slash or backslash.";
  if (/^[A-Za-z]:/.test(value))
    return "Paths must be workspace-relative, not drive-letter paths.";
  if (value.startsWith("~"))
    return "Paths must be workspace-relative, not home-directory paths.";
  const parts = value.split("/");
  if (parts.some((part) => !part || part === "." || part === ".."))
    return "Paths must stay inside the workspace: no empty, . or .. segments.";
  if (!allowGlob && /[*?[\]]/.test(value))
    return "Exact note paths cannot contain wildcards. Use path patterns instead.";
  return null;
}

function safeBinding(value: string): boolean {
  return value.length <= 200 && !/[\u0000-\u001f\u007f\s]/.test(value);
}

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString();
}

function scopeSummary(scope: GrantScope): string {
  const bits: string[] = [];
  if (scope.sessionId) bits.push(`session ${scope.sessionId}`);
  if (scope.taskId) bits.push(`task ${scope.taskId}`);
  if (scope.notePaths.length) bits.push(`exact notes ${scope.notePaths.join(", ")}`);
  if (scope.globs.length === 1 && scope.globs[0] === "**")
    bits.push("the whole workspace (every path)");
  else if (scope.globs.length) bits.push(`path patterns ${scope.globs.join(", ")}`);
  if (!scope.notePaths.length && !scope.globs.length && !bits.length)
    bits.push("the whole workspace");
  return bits.join("; ");
}

function grantScopeText(scope: GrantScope): string {
  const bits: string[] = [];
  if (scope.sessionId) bits.push(`session ${scope.sessionId}`);
  if (scope.taskId) bits.push(`task ${scope.taskId}`);
  if (scope.notePaths.length) bits.push(`notes ${scope.notePaths.join(", ")}`);
  if (scope.globs.length === 1 && scope.globs[0] === "**")
    bits.push("whole workspace (every path)");
  else if (scope.globs.length) bits.push(`paths ${scope.globs.join(", ")}`);
  if (!scope.notePaths.length && !scope.globs.length && !bits.length)
    bits.push("whole workspace");
  return bits.join(" · ");
}

export type PermissionsPanelProps = {
  onClose?: () => void;
};

export function PermissionsPanel({ onClose }: PermissionsPanelProps) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [authoritative, setAuthoritative] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [auditError, setAuditError] = useState("");
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");

  const [principal, setPrincipal] = useState("");
  const [scopeMode, setScopeMode] = useState<ScopeMode>("paths");
  const [globsText, setGlobsText] = useState("");
  const [notePathsText, setNotePathsText] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [note, setNote] = useState("");
  const [verbs, setVerbs] = useState<Verb[]>([]);
  const [wholeConfirmed, setWholeConfirmed] = useState(false);
  const [formError, setFormError] = useState("");
  const [review, setReview] = useState<GrantDraft | null>(null);
  const [creating, setCreating] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<Grant | null>(null);
  const [revoking, setRevoking] = useState(false);

  const [inspectPrincipal, setInspectPrincipal] = useState("");
  const [inspectPath, setInspectPath] = useState("");
  const [inspectVerb, setInspectVerb] = useState<Verb>("read");
  const [inspectSession, setInspectSession] = useState("");
  const [inspectTask, setInspectTask] = useState("");
  const [permission, setPermission] = useState<EffectivePermission | null>(null);
  const [inspectError, setInspectError] = useState("");
  const [inspectNotice, setInspectNotice] = useState("");
  const [inspecting, setInspecting] = useState(false);

  const reviewButtonRef = useRef<HTMLButtonElement | null>(null);
  const revokeReturnFocus = useRef<HTMLElement | null>(null);
  const grantRefs = useRef(new Map<string, HTMLElement>());
  const loadGeneration = useRef(0);
  const auditGeneration = useRef(0);
  const inspectGeneration = useRef(0);
  const inspectContext = useRef<InspectContext | null>(null);
  const creatingRef = useRef(false);
  const revokingRef = useRef(false);
  const mountedRef = useRef(true);

  const invalidateInspection = useCallback((notice = "") => {
    inspectGeneration.current += 1;
    inspectContext.current = null;
    setPermission(null);
    setInspectError("");
    setInspectNotice(notice);
    setInspecting(false);
  }, []);

  const refreshAudit = useCallback(async () => {
    const generation = ++auditGeneration.current;
    try {
      const entries = await api.audit(AUDIT_LIMIT);
      if (generation !== auditGeneration.current || !mountedRef.current) return;
      setAudit(entries);
      setAuditError("");
    } catch (error) {
      if (generation !== auditGeneration.current || !mountedRef.current) return;
      setAuditError(messageOf(error));
    }
  }, []);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    invalidateInspection();
    setAuthoritative(false);
    setLoading(true);
    setLoadError("");
    try {
      const [nextWorkspace, nextGrants] = await Promise.all([
        api.workspace(),
        api.grants(),
      ]);
      if (generation !== loadGeneration.current || !mountedRef.current) return;
      setWorkspace(nextWorkspace);
      setGrants(nextGrants);
      setAuthoritative(true);
    } catch (error) {
      if (generation !== loadGeneration.current || !mountedRef.current) return;
      setLoadError(messageOf(error));
      setAuthoritative(false);
      setLoading(false);
      return;
    }
    if (generation !== loadGeneration.current || !mountedRef.current) return;
    await refreshAudit();
    if (generation === loadGeneration.current && mountedRef.current)
      setLoading(false);
  }, [invalidateInspection, refreshAudit]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadGeneration.current += 1;
      auditGeneration.current += 1;
      inspectGeneration.current += 1;
      inspectContext.current = null;
    };
  }, []);

  const scopedGrants = useMemo(
    () =>
      workspace
        ? grants.filter((grant) => grant.scope.workspaceId === workspace.id)
        : [],
    [grants, workspace],
  );
  const foreignGrants = useMemo(
    () =>
      workspace
        ? grants.filter((grant) => grant.scope.workspaceId !== workspace.id)
        : [],
    [grants, workspace],
  );

  // Write actions stay closed until a complete load has produced one coherent
  // workspace/grant snapshot. A failed refresh keeps the last snapshot visible
  // for context but makes it read-only.
  const managementReady =
    authoritative &&
    !loading &&
    !!workspace &&
    !loadError &&
    foreignGrants.length === 0;

  const orderedGrants = useMemo(
    () =>
      [...scopedGrants].sort((left, right) => {
        const leftRevoked = left.revokedAt ? 1 : 0;
        const rightRevoked = right.revokedAt ? 1 : 0;
        return (
          leftRevoked - rightRevoked ||
          right.createdAt.localeCompare(left.createdAt)
        );
      }),
    [scopedGrants],
  );

  const preview = (() => {
    const where = workspace
      ? `Workspace ${workspace.name} (${workspace.id}). `
      : "Workspace not loaded yet. ";
    if (scopeMode === "workspace")
      return workspace
        ? `Whole workspace — every path in ${workspace.name} (${workspace.id}).`
        : "Whole workspace.";
    if (scopeMode === "paths") {
      const patterns = linesOf(globsText);
      return patterns.length
        ? `${where}Path patterns: ${patterns.join(", ")}`
        : `${where}No path patterns yet. Nothing is widened for you.`;
    }
    const notes = linesOf(notePathsText);
    return notes.length
      ? `${where}Exact notes: ${notes.join(", ")}`
      : `${where}No exact notes yet. Nothing is widened for you.`;
  })();

  function toggleVerb(verb: Verb) {
    setVerbs((current) =>
      current.includes(verb)
        ? current.filter((item) => item !== verb)
        : [...current, verb],
    );
  }

  function resetDraft() {
    setPrincipal("");
    setScopeMode("paths");
    setGlobsText("");
    setNotePathsText("");
    setSessionId("");
    setTaskId("");
    setNote("");
    setVerbs([]);
    setWholeConfirmed(false);
    setFormError("");
  }

  function validateDraft(): { draft?: GrantDraft; error?: string } {
    const cleanPrincipal = principal.trim();
    if (!PRINCIPAL.test(cleanPrincipal))
      return {
        error:
          "Use `user` or `agent:<runtime>:<profile>`, for example `agent:codex:default`.",
      };
    if (!verbs.length) return { error: "Select at least one verb." };
    if (!workspace)
      return { error: "The workspace is not loaded yet. Refresh and retry." };

    const scope: GrantScope = {
      workspaceId: workspace.id,
      globs: [],
      notePaths: [],
      sessionId: null,
      taskId: null,
    };

    if (scopeMode === "workspace") {
      if (!wholeConfirmed)
        return {
          error:
            "A whole-workspace grant is never granted by leaving fields empty. Check the acknowledgement to choose it explicitly.",
        };
      // The API requires a nonempty scope. "**" is the explicit, visible
      // representation of every path; it is never prefilled for the user.
      scope.globs = ["**"];
    } else if (scopeMode === "paths") {
      const patterns = linesOf(globsText);
      if (!patterns.length)
        return {
          error:
            "Enter at least one path pattern, or choose Whole workspace explicitly.",
        };
      for (const pattern of patterns) {
        const problem = safePath(pattern, true);
        if (problem) return { error: problem };
      }
      scope.globs = patterns;
    } else {
      const notes = linesOf(notePathsText);
      if (!notes.length)
        return {
          error:
            "Enter at least one exact note path, or choose Whole workspace explicitly.",
        };
      for (const notePath of notes) {
        const problem = safePath(notePath, false);
        if (problem) return { error: problem };
      }
      scope.notePaths = notes;
    }

    const cleanSession = sessionId.trim();
    if (cleanSession && !safeBinding(cleanSession))
      return {
        error:
          "Session binding cannot contain spaces or control characters.",
      };
    const cleanTask = taskId.trim();
    if (cleanTask && !safeBinding(cleanTask))
      return {
        error: "Task binding cannot contain spaces or control characters.",
      };
    scope.sessionId = cleanSession || null;
    scope.taskId = cleanTask || null;

    return {
      draft: {
        principal: cleanPrincipal,
        scope,
        verbs: VERBS.filter((verb) => verbs.includes(verb)),
        note: note.trim().slice(0, 280),
        wholeWorkspace: scopeMode === "workspace",
      },
    };
  }

  function handleReview() {
    if (!managementReady) {
      setFormError(
        "Grant management is paused until a successful reload. Retry the load before creating a grant.",
      );
      setReview(null);
      return;
    }
    const result = validateDraft();
    if (result.error || !result.draft) {
      setFormError(result.error ?? "Check the grant details.");
      setReview(null);
      return;
    }
    setFormError("");
    setActionError("");
    setMessage("");
    setRevokeTarget(null);
    setReview(result.draft);
  }

  function cancelReview() {
    if (creatingRef.current) return;
    setReview(null);
    setActionError("");
  }

  function cancelRevoke() {
    if (revokingRef.current) return;
    setRevokeTarget(null);
    setActionError("");
  }

  async function createReviewedGrant() {
    if (!review || !workspace || !managementReady || creatingRef.current)
      return;
    creatingRef.current = true;
    invalidateInspection();
    setCreating(true);
    setActionError("");
    try {
      const created = await api.createGrant({
        principal: review.principal,
        scope: review.scope,
        verbs: review.verbs,
        note: review.note,
      } satisfies GrantInput);
      if (!mountedRef.current) return;
      setGrants((current) => [created, ...current]);
      setMessage(
        `Granted ${created.verbs.map((verb) => VERB_LABELS[verb]).join(", ")} on ${scopeSummary(created.scope)} in ${workspace.name} (${workspace.id}). This persists until revoked.`,
      );
      setReview(null);
      resetDraft();
      await refreshAudit();
    } catch (error) {
      if (!mountedRef.current) return;
      setActionError(messageOf(error));
    } finally {
      creatingRef.current = false;
      if (mountedRef.current) {
        setCreating(false);
        invalidateInspection(
          "Grant policy may have changed. Run the check again for current access.",
        );
      }
    }
  }

  async function revokeGrant() {
    if (
      !revokeTarget ||
      !workspace ||
      !managementReady ||
      revokingRef.current
    )
      return;
    const target = revokeTarget;
    revokingRef.current = true;
    invalidateInspection();
    setRevoking(true);
    setActionError("");
    try {
      const next = await api.revokeGrant(target);
      if (!mountedRef.current) return;
      setGrants((current) =>
        current.map((grant) => (grant.id === next.id ? next : grant)),
      );
      setMessage(
        `Revoked ${next.principal}'s grant in ${workspace?.name ?? "this workspace"}. The audit record is kept.`,
      );
      setRevokeTarget(null);
      const row = grantRefs.current.get(target.id);
      if (row) window.setTimeout(() => row.focus(), 0);
      await refreshAudit();
    } catch (error) {
      if (!mountedRef.current) return;
      setActionError(messageOf(error));
    } finally {
      revokingRef.current = false;
      if (mountedRef.current) {
        setRevoking(false);
        invalidateInspection(
          "Grant policy may have changed. Run the check again for current access.",
        );
      }
    }
  }

  async function checkPermission(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInspectNotice("");
    const cleanPrincipal = inspectPrincipal.trim();
    const cleanPath = inspectPath.trim();
    if (!PRINCIPAL.test(cleanPrincipal)) {
      setInspectError(
        "Use `user` or `agent:<runtime>:<profile>` when checking permission.",
      );
      setPermission(null);
      return;
    }
    const problem = safePath(cleanPath, false);
    if (problem) {
      setInspectError(problem);
      setPermission(null);
      return;
    }
    if (inspectSession.trim() && !safeBinding(inspectSession.trim())) {
      setInspectError("Session binding cannot contain spaces or control characters.");
      setPermission(null);
      return;
    }
    if (inspectTask.trim() && !safeBinding(inspectTask.trim())) {
      setInspectError("Task binding cannot contain spaces or control characters.");
      setPermission(null);
      return;
    }
    if (!workspace) {
      setInspectError("The workspace is not loaded yet. Refresh and retry.");
      setPermission(null);
      return;
    }
    const context: InspectContext = {
      workspaceId: workspace.id,
      principal: cleanPrincipal,
      path: cleanPath,
      verb: inspectVerb,
      sessionId: inspectSession.trim() || null,
      taskId: inspectTask.trim() || null,
    };
    const generation = ++inspectGeneration.current;
    inspectContext.current = context;
    setInspectError("");
    setInspecting(true);
    try {
      const result = await api.permission(
        context.principal,
        context.path,
        context.verb,
        context.sessionId ?? undefined,
        context.taskId ?? undefined,
      );
      if (
        generation !== inspectGeneration.current ||
        !sameInspection(context, inspectContext.current)
      )
        return;
      if (result.workspaceId !== context.workspaceId) {
        setInspectError(
          "The server inspected a different workspace than requested. Check the fields and retry.",
        );
        setPermission(null);
        return;
      }
      if (
        result.principal !== context.principal ||
        result.path !== context.path ||
        result.verb !== context.verb
      ) {
        setInspectError(
          "The server returned a different inspection than requested. Check the fields and retry.",
        );
        setPermission(null);
        return;
      }
      if (
        result.sessionId !== context.sessionId ||
        result.taskId !== context.taskId
      ) {
        setInspectError(
          "The server echoed a different session or task binding than requested. Check the fields and retry.",
        );
        setPermission(null);
        return;
      }
      setPermission(result);
    } catch (error) {
      if (
        generation !== inspectGeneration.current ||
        !sameInspection(context, inspectContext.current)
      )
        return;
      setInspectError(messageOf(error));
      setPermission(null);
    } finally {
      if (generation === inspectGeneration.current) setInspecting(false);
    }
  }

  const workspaceLabel = workspace
    ? `${workspace.name} (${workspace.id})`
    : "this workspace";
  const reviewSummary = review
    ? `Allow ${review.principal} — verbs: ${review.verbs
        .map((verb) => VERB_LABELS[verb])
        .join(", ")}; scope: ${scopeSummary(review.scope)}; workspace: ${workspaceLabel}; session: ${review.scope.sessionId ?? "any"}; task: ${review.scope.taskId ?? "any"}. This persists until revoked.`
    : "";
  const reviewDescription = review
    ? `${reviewSummary}${
        review.wholeWorkspace
          ? ` This covers every note in ${workspaceLabel} and is not the same as approving a single proposal.`
          : ""
      }${actionError ? ` Could not create the grant: ${actionError}` : ""}`
    : "";
  const revokeDescription = revokeTarget
    ? `Remove this grant for ${revokeTarget.principal} (${revokeTarget.verbs
        .map((verb) => VERB_LABELS[verb])
        .join(", ")} on ${grantScopeText(revokeTarget.scope)} in ${workspaceLabel}). This removes only this grant; other matching grants may still allow access, or may change which policy wins. Check effective permission again after revoking. The audit record is kept.${
        actionError ? ` Could not revoke the grant: ${actionError}` : ""
      }`
    : "";

  return (
    <div className="permissions-panel" role="region" aria-label="Permissions">
      <p className="permissions-intro">
        Persistent grants let an agent act beyond one reviewed proposal. They
        stay in effect until revoked. Approving a proposal is separate and
        authorizes only that proposal's reviewed append.
      </p>

      <div className="permissions-workspace-identity">
        <span className="permissions-workspace-label">Managing workspace</span>
        <strong>{workspaceLabel}</strong>
        <small>
          Grants created here are scoped to this workspace only. This panel does
          not manage other registered workspaces.
        </small>
      </div>

      {loadError && (
        <div className="permissions-message is-error" role="alert">
          <strong>Could not load permissions.</strong> {loadError}
          <div className="permissions-inline-actions">
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        </div>
      )}
      {actionError && !review && !revokeTarget && (
        <div className="permissions-message is-error" role="alert">
          {actionError}
        </div>
      )}
      {message && (
        <div className="permissions-message is-success" role="status">
          {message}
        </div>
      )}

      <section className="permissions-section" aria-labelledby="permissions-grants-heading">
        <div className="permissions-section-head">
          <div>
            <h3 id="permissions-grants-heading">Persistent grants</h3>
            <p className="permissions-help">
              Active and revoked grants for {workspaceLabel}. Revocation keeps
              the audit history.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void load()}
            disabled={loading}
          >
            Refresh
          </Button>
        </div>

        {loading ? (
          <p className="permissions-empty" role="status">
            Loading grants and audit…
          </p>
        ) : orderedGrants.length === 0 ? (
          <p className="permissions-empty">
            No persistent grants yet. An agent can still propose changes that
            you approve one at a time.
          </p>
        ) : (
          <div className="permissions-list">
            {orderedGrants.map((grant) => {
              const headingId = `permissions-grant-${grant.id}`;
              const revoked = Boolean(grant.revokedAt);
              return (
                <article
                  className="permissions-grant"
                  key={grant.id}
                  ref={(node) => {
                    if (node) grantRefs.current.set(grant.id, node);
                    else grantRefs.current.delete(grant.id);
                  }}
                  tabIndex={-1}
                  aria-labelledby={headingId}
                >
                  <header>
                    <h4 id={headingId}>{grant.principal}</h4>
                    <span
                      className={
                        "permissions-tag " +
                        (revoked ? "is-revoked" : "is-active")
                      }
                    >
                      {revoked ? "Revoked" : "Active"}
                    </span>
                  </header>
                  <dl className="permissions-facts">
                    <div>
                      <dt>Workspace</dt>
                      <dd>{grant.scope.workspaceId}</dd>
                    </div>
                    <div>
                      <dt>Scope</dt>
                      <dd>{grantScopeText(grant.scope)}</dd>
                    </div>
                    <div>
                      <dt>Verbs</dt>
                      <dd>
                        {grant.verbs
                          .map((verb) => VERB_LABELS[verb])
                          .join(", ")}
                      </dd>
                    </div>
                    <div>
                      <dt>Created</dt>
                      <dd>{formatTime(grant.createdAt)}</dd>
                    </div>
                    {grant.revokedAt && (
                      <div>
                        <dt>Revoked</dt>
                        <dd>{formatTime(grant.revokedAt)}</dd>
                      </div>
                    )}
                    {grant.note && (
                      <div className="permissions-fact-wide">
                        <dt>Note</dt>
                        <dd>{grant.note}</dd>
                      </div>
                    )}
                  </dl>

                  {!revoked && (
                    <div className="permissions-inline-actions">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-haspopup="dialog"
                        disabled={!managementReady || revoking}
                        onClick={(event) => {
                          if (!managementReady) return;
                          revokeReturnFocus.current = event.currentTarget;
                          setReview(null);
                          setActionError("");
                          setMessage("");
                          setRevokeTarget(grant);
                        }}
                      >
                        Revoke
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        {foreignGrants.length > 0 && (
          <div className="permissions-message is-error" role="alert">
            <strong>Workspace mismatch.</strong> {foreignGrants.length} grant
            {foreignGrants.length === 1 ? " belongs" : "s belong"} to another
            workspace and {foreignGrants.length === 1 ? "is" : "are"} not
            managed here. Reload before changing anything.
          </div>
        )}
      </section>

      <section className="permissions-section" aria-labelledby="permissions-create-heading">
        <h3 id="permissions-create-heading">Grant permission</h3>
        <p className="permissions-help">
          Choose an exact principal and scope. Nothing is preselected and
          patterns are never widened automatically.
        </p>

        <form
          className="permissions-form"
          aria-label="Create persistent grant"
          onSubmit={(event) => {
            event.preventDefault();
            handleReview();
          }}
        >
            <div className="permissions-grid">
              <div className="permissions-field">
                <Label htmlFor="permissions-principal">Principal</Label>
                <Input
                  id="permissions-principal"
                  className="permissions-mono"
                  value={principal}
                  onChange={(event) => setPrincipal(event.target.value)}
                  placeholder="agent:codex:default"
                  autoComplete="off"
                  spellCheck={false}
                />
                <small>
                  `user` or `agent:&lt;runtime&gt;:&lt;profile&gt;`.
                </small>
              </div>
              <div className="permissions-field">
                <Label htmlFor="permissions-note">Note (optional)</Label>
                <Input
                  id="permissions-note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  maxLength={280}
                  placeholder="Why this grant exists"
                />
                <small>{280 - note.length} characters left.</small>
              </div>
            </div>

            <fieldset className="permissions-scope-types">
              <legend>Scope type</legend>
              {(
                [
                  ["paths", "Path patterns", "Glob paths such as Daily/**"],
                  ["notes", "Exact notes", "One full note path per line"],
                  ["workspace", "Whole workspace", "Every note in the workspace"],
                ] as const
              ).map(([value, label, hint]) => (
                <label className="permissions-radio" key={value}>
                  <input
                    type="radio"
                    aria-label={`${label} scope`}
                    name="permissions-scope-mode"
                    value={value}
                    checked={scopeMode === value}
                    onChange={() => {
                      setScopeMode(value);
                      setFormError("");
                      setWholeConfirmed(false);
                    }}
                  />
                  <span>
                    <strong>{label}</strong>
                    <small>{hint}</small>
                  </span>
                </label>
              ))}
            </fieldset>

            {scopeMode === "paths" && (
              <div className="permissions-field">
                <Label htmlFor="permissions-globs">Path patterns</Label>
                <textarea
                  id="permissions-globs"
                  className="permissions-mono"
                  value={globsText}
                  onChange={(event) => setGlobsText(event.target.value)}
                  placeholder={"Daily/**\nProjects/*.md"}
                  rows={3}
                  spellCheck={false}
                />
                <small>
                  One workspace-relative pattern per line. Patterns match whole
                  paths; nothing is rewritten or widened for you.
                </small>
              </div>
            )}

            {scopeMode === "notes" && (
              <div className="permissions-field">
                <Label htmlFor="permissions-note-paths">Exact note paths</Label>
                <textarea
                  id="permissions-note-paths"
                  className="permissions-mono"
                  value={notePathsText}
                  onChange={(event) => setNotePathsText(event.target.value)}
                  placeholder={"Daily/2026-12-07.md\nProjects/Launch.md"}
                  rows={3}
                  spellCheck={false}
                />
                <small>
                  One complete workspace-relative note path per line. Wildcards
                  are not accepted here.
                </small>
              </div>
            )}

            {scopeMode === "workspace" && (
              <div className="permissions-workspace-choice">
                <p className="permissions-warning">
                  A whole-workspace grant is never granted by leaving fields
                  empty. Check the acknowledgement to choose it explicitly. It
                  covers every note and is wider than one proposal.
                </p>
                <label className="permissions-check">
                  <input
                    type="checkbox"
                    checked={wholeConfirmed}
                    onChange={(event) =>
                      setWholeConfirmed(event.target.checked)
                    }
                  />
                  <span>
                    <strong>
                      I understand this grant covers every note in this workspace
                    </strong>
                    <small>
                      This persists until revoked and is wider than one proposal.
                    </small>
                  </span>
                </label>
              </div>
            )}

            <fieldset className="permissions-verbs">
              <legend>Allowed verbs</legend>
              {VERBS.map((verb) => (
                <label className="permissions-check" key={verb}>
                  <input
                    type="checkbox"
                    aria-label={VERB_LABELS[verb]}
                    checked={verbs.includes(verb)}
                    onChange={() => toggleVerb(verb)}
                  />
                  <span>
                    <strong>{VERB_LABELS[verb]}</strong>
                    <small>{VERB_HELP[verb]}</small>
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="permissions-grid">
              <div className="permissions-field">
                <Label htmlFor="permissions-session">
                  Session binding (optional)
                </Label>
                <Input
                  id="permissions-session"
                  className="permissions-mono"
                  value={sessionId}
                  onChange={(event) => setSessionId(event.target.value)}
                  placeholder="codex:t1"
                  autoComplete="off"
                  spellCheck={false}
                />
                <small>Limit the grant to one imported session.</small>
              </div>
              <div className="permissions-field">
                <Label htmlFor="permissions-task">Task binding (optional)</Label>
                <Input
                  id="permissions-task"
                  className="permissions-mono"
                  value={taskId}
                  onChange={(event) => setTaskId(event.target.value)}
                  placeholder="task id"
                  autoComplete="off"
                  spellCheck={false}
                />
                <small>Limit the grant to one task.</small>
              </div>
            </div>

            <div className="permissions-scope-preview" aria-live="polite">
              <strong>Exact scope to be granted</strong>
              <p>{preview}</p>
            </div>

            {formError && (
              <div className="permissions-message is-error" role="alert">
                {formError}
              </div>
            )}

            <div className="permissions-inline-actions">
              <Button
                ref={reviewButtonRef}
                type="submit"
                disabled={
                  !managementReady ||
                  (scopeMode === "workspace" && !wholeConfirmed)
                }
              >
                Review grant
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={resetDraft}
                disabled={creating}
              >
                Clear
              </Button>
            </div>
          </form>
      </section>

      <section className="permissions-section" aria-labelledby="permissions-inspect-heading">
        <h3 id="permissions-inspect-heading">Check effective permission</h3>
        <p className="permissions-help">
          Ask the existing server policy about one exact path in this
          workspace. This does not create or change a grant. Supply the session
          and task bindings you want inspected; the result echoes the exact
          bindings the server checked, and a task-bound grant matches only the
          inspected task.
        </p>
        <form
          className="permissions-form"
          aria-label="Check effective permission"
          onSubmit={(event) => void checkPermission(event)}
        >
          <div className="permissions-grid">
            <div className="permissions-field">
              <Label htmlFor="permissions-inspect-principal">Principal</Label>
              <Input
                id="permissions-inspect-principal"
                className="permissions-mono"
                value={inspectPrincipal}
                onChange={(event) => {
                  invalidateInspection();
                  setInspectPrincipal(event.target.value);
                }}
                placeholder="agent:codex:default"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div className="permissions-field">
              <Label htmlFor="permissions-inspect-path">Exact note path</Label>
              <Input
                id="permissions-inspect-path"
                className="permissions-mono"
                value={inspectPath}
                onChange={(event) => {
                  invalidateInspection();
                  setInspectPath(event.target.value);
                }}
                placeholder="Daily/2026-12-07.md"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div className="permissions-field">
              <Label htmlFor="permissions-inspect-verb">Verb</Label>
              <Select
                value={inspectVerb}
                onValueChange={(value) => {
                  invalidateInspection();
                  setInspectVerb(value as Verb);
                }}
              >
                <SelectTrigger
                  id="permissions-inspect-verb"
                  className="w-full"
                  aria-label="Verb"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VERBS.map((verb) => (
                    <SelectItem value={verb} key={verb}>
                      {VERB_LABELS[verb]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="permissions-field">
              <Label htmlFor="permissions-inspect-session">
                Session binding (optional)
              </Label>
              <Input
                id="permissions-inspect-session"
                className="permissions-mono"
                value={inspectSession}
                onChange={(event) => {
                  invalidateInspection();
                  setInspectSession(event.target.value);
                }}
                placeholder="codex:t1"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div className="permissions-field">
              <Label htmlFor="permissions-inspect-task">
                Task binding (optional)
              </Label>
              <Input
                id="permissions-inspect-task"
                className="permissions-mono"
                value={inspectTask}
                onChange={(event) => {
                  invalidateInspection();
                  setInspectTask(event.target.value);
                }}
                placeholder="task-42"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          </div>

          {inspectError && (
            <div className="permissions-message is-error" role="alert">
              {inspectError}
            </div>
          )}

          {inspectNotice && (
            <div className="permissions-message is-notice" role="status">
              {inspectNotice}
            </div>
          )}

          <div className="permissions-inline-actions">
            <Button
              type="submit"
              variant="outline"
              disabled={inspecting || loading}
            >
              {inspecting ? "Checking…" : "Check effective permission"}
            </Button>
          </div>

          {permission && (
            <div
              className={
                "permissions-result " +
                (permission.allowed ? "is-allowed" : "is-denied")
              }
              role="status"
            >
              <strong>{permission.allowed ? "Allowed" : "Denied"}</strong>
              <p>{permission.reason}</p>
              <small>
                {permission.principal} · {VERB_LABELS[permission.verb]} ·{" "}
                {permission.path}
              </small>
              <small>Workspace {workspaceLabel}</small>
              <small>Inspected workspace {permission.workspaceId}</small>
              <small>
                Session {permission.sessionId ?? "none"} · task{" "}
                {permission.taskId ?? "none"}
              </small>
              {permission.grantId && (
                <small className="permissions-mono">
                  Grant {permission.grantId}
                </small>
              )}
            </div>
          )}
        </form>
      </section>

      <section className="permissions-section" aria-labelledby="permissions-audit-heading">
        <div className="permissions-section-head">
          <div>
            <h3 id="permissions-audit-heading">Recent audit</h3>
            <p className="permissions-help">
              Latest {AUDIT_LIMIT} events, newest first.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void refreshAudit()}
          >
            Refresh audit
          </Button>
        </div>

        {auditError && (
          <div className="permissions-message is-error" role="alert">
            {auditError}
          </div>
        )}
        {audit.length === 0 && !auditError ? (
          <p className="permissions-empty">No audit entries yet.</p>
        ) : (
          <ol className="permissions-audit">
            {audit.map((entry) => (
              <li key={entry.id}>
                <div className="permissions-audit-head">
                  <code>{entry.action}</code>
                  <span
                    className={"permissions-outcome is-" + entry.outcome}
                  >
                    {entry.outcome}
                  </span>
                </div>
                <p>
                  <strong>{entry.principal}</strong> → {entry.target}
                </p>
                {entry.detail && (
                  <p className="permissions-audit-detail">{entry.detail}</p>
                )}
                <small className="permissions-audit-meta">
                  {formatTime(entry.at)}
                  {entry.grantId ? ` · grant ${entry.grantId}` : ""}
                </small>
              </li>
            ))}
          </ol>
        )}
      </section>

      <ConfirmDialog
        open={!!review}
        returnFocusTo={reviewButtonRef.current}
        title={
          review?.wholeWorkspace
            ? "Create a whole-workspace grant?"
            : "Create this persistent grant?"
        }
        description={reviewDescription}
        confirmLabel={creating ? "Creating…" : "Create grant"}
        cancelLabel="Cancel"
        onCancel={cancelReview}
        onConfirm={() => void createReviewedGrant()}
      />

      <ConfirmDialog
        open={!!revokeTarget}
        returnFocusTo={revokeReturnFocus.current}
        title="Revoke this grant?"
        description={revokeDescription}
        confirmLabel={revoking ? "Revoking…" : "Revoke grant"}
        cancelLabel="Cancel"
        destructive
        onCancel={cancelRevoke}
        onConfirm={() => void revokeGrant()}
      />

      {onClose && (
        <div className="permissions-inline-actions">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Explicit host integration. Importing this module does not register anything;
 * the app integrator calls this once when the shell is ready.
 */
export function registerPermissionsUtility(): () => void {
  return registerShellUtility({
    id: "permissions",
    label: "Permissions",
    description:
      "Inspect, grant and revoke persistent workspace permissions.",
    status: "available",
    render: (close) => <PermissionsPanel onClose={close} />,
  });
}

export default PermissionsPanel;
