import { useCallback, useEffect, useRef, useState } from "react";
import type {
  HistoryPurgePreview,
  HistoryPurgeResult,
  RecoveryPolicy,
  RecoveryStatus,
  Workspace,
} from "../../../shared/types";
import { api, ApiError } from "../../client/api";
import { registerShellUtility } from "../../app/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import "./recovery-settings.css";

/**
 * The recovery contract the panel consumes. Production passes the shared
 * `api`; tests inject the same surface to render degraded/unavailable states
 * that a healthy fixture cannot produce.
 */
export type RecoveryClient = {
  workspace: () => Promise<Workspace>;
  recoveryStatus: (workspaceId: string) => Promise<RecoveryStatus>;
  updateRecoveryPolicy: (
    workspaceId: string,
    includes: string[],
    acknowledge?: boolean,
  ) => Promise<RecoveryPolicy>;
  purgePreview: (workspaceId: string) => Promise<HistoryPurgePreview>;
  purgeHistory: (
    workspaceId: string,
    token: string,
    confirm?: boolean,
  ) => Promise<HistoryPurgeResult>;
};

export type RecoverySettingsPanelProps = {
  onClose?: () => void;
  client?: RecoveryClient;
};

const PURGE_CONFIRMATION = "purge";

function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Try again.";
}

function includeLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function formatTime(value: string | null): string {
  if (!value) return "never";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString();
}

function formatBytes(value: number | null): string {
  if (value === null) return "unavailable";
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = value / 1024;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[index]}`;
}

function shortSignature(signature: string): string {
  return signature.length > 12 ? `${signature.slice(0, 12)}…` : signature;
}

/**
 * Recovery settings is a shell utility, like Permissions: it reads the real
 * status/policy/usage/health endpoints, hosts the explicit policy review the
 * capture gate requires, and runs a previewed, confirmed history purge.
 */
export function RecoverySettingsPanel({
  onClose,
  client = api,
}: RecoverySettingsPanelProps) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [status, setStatus] = useState<RecoveryStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [authoritative, setAuthoritative] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [message, setMessage] = useState("");

  const [includesText, setIncludesText] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedPolicy, setSavedPolicy] = useState<RecoveryPolicy | null>(null);

  const [preview, setPreview] = useState<HistoryPurgePreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [purging, setPurging] = useState(false);
  const [purgeError, setPurgeError] = useState("");
  const [purgeResult, setPurgeResult] = useState<HistoryPurgeResult | null>(
    null,
  );

  const mountedRef = useRef(true);
  const loadGeneration = useRef(0);
  const savingRef = useRef(false);
  const previewingRef = useRef(false);
  const purgingRef = useRef(false);

  const applyStatus = useCallback((next: RecoveryStatus) => {
    setStatus(next);
    setIncludesText(next.policy.includes.join("\n"));
    setAcknowledged(false);
  }, []);

  const load = useCallback(
    async ({ quiet = false }: { quiet?: boolean } = {}) => {
      const generation = ++loadGeneration.current;
      if (!quiet) {
        setLoading(true);
        setLoadError("");
        setAuthoritative(false);
      }
      try {
        const nextWorkspace = await client.workspace();
        const nextStatus = await client.recoveryStatus(nextWorkspace.id);
        if (generation !== loadGeneration.current || !mountedRef.current)
          return;
        if (nextStatus.workspaceId !== nextWorkspace.id) {
          setLoadError(
            "The server reported recovery state for a different workspace. Reload before changing anything.",
          );
          setAuthoritative(false);
          setLoading(false);
          return;
        }
        setWorkspace(nextWorkspace);
        applyStatus(nextStatus);
        setAuthoritative(true);
        setLoadError("");
      } catch (error) {
        if (generation !== loadGeneration.current || !mountedRef.current)
          return;
        setLoadError(messageOf(error));
        setAuthoritative(false);
      } finally {
        if (generation === loadGeneration.current && mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [applyStatus, client],
  );

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadGeneration.current += 1;
    };
  }, [load]);

  const busy = loading || saving || purging || previewing;
  const ready = authoritative && !loading && !!workspace && !!status;
  const policy = status?.policy ?? null;
  const usage = status?.usage ?? null;
  const history = status?.history ?? null;
  const healthUnavailable = !!status && !status.history.ok;
  const reviewRequired = !!status?.reviewRequired;
  // Degraded is a real health/recovery failure, not the expected
  // review-required gate (which `ok:false` also encodes).
  const degraded =
    !!status &&
    status.history.ok &&
    !status.ok &&
    !status.reviewRequired &&
    !status.recoveryRequired;
  const workspaceLabel = workspace
    ? `${workspace.name} (${workspace.id})`
    : "this workspace";

  const draftIncludes = includeLines(includesText);
  const draftChanged =
    !!policy &&
    (draftIncludes.length !== policy.includes.length ||
      draftIncludes.some((glob, index) => glob !== policy.includes[index]));

  async function savePolicy(acknowledge: boolean) {
    if (!workspace || !status || !ready || savingRef.current) return;
    if (acknowledge && !acknowledged) return;
    savingRef.current = true;
    setSaving(true);
    setActionError("");
    setMessage("");
    setPurgeError("");
    try {
      const nextPolicy = await client.updateRecoveryPolicy(
        workspace.id,
        draftIncludes,
        acknowledge,
      );
      if (!mountedRef.current) return;
      setSavedPolicy(nextPolicy);
      const nextStatus = await client.recoveryStatus(workspace.id);
      if (!mountedRef.current) return;
      setStatus(nextStatus);
      setIncludesText(nextStatus.policy.includes.join("\n"));
      setAcknowledged(false);
      setMessage(
        nextPolicy.reviewed
          ? `Policy saved and reviewed for ${workspaceLabel}. Signature ${nextPolicy.signature}. Capture is admitted by this review; it does not create a checkpoint.`
          : `Includes saved for ${workspaceLabel}, but capture stays blocked until you review the effective policy. Signature ${nextPolicy.signature}.`,
      );
    } catch (error) {
      if (!mountedRef.current) return;
      setActionError(`Could not save the recovery policy: ${messageOf(error)}`);
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }

  async function requestPurgePreview() {
    if (!workspace || !ready || previewingRef.current) return;
    previewingRef.current = true;
    setPreviewing(true);
    setActionError("");
    setMessage("");
    setPurgeError("");
    setPurgeResult(null);
    try {
      const next = await client.purgePreview(workspace.id);
      if (!mountedRef.current) return;
      if (next.workspaceId !== workspace.id) {
        setActionError(
          "The purge preview belongs to a different workspace. Nothing was changed; create a new preview.",
        );
        setPreview(null);
        return;
      }
      setPreview(next);
      setConfirmText("");
    } catch (error) {
      if (!mountedRef.current) return;
      setPreview(null);
      setActionError(`Could not prepare a purge preview: ${messageOf(error)}`);
    } finally {
      previewingRef.current = false;
      if (mountedRef.current) setPreviewing(false);
    }
  }

  async function confirmPurge() {
    if (!workspace || !preview || purgingRef.current) return;
    if (confirmText.trim().toLowerCase() !== PURGE_CONFIRMATION) return;
    purgingRef.current = true;
    setPurging(true);
    setPurgeError("");
    const token = preview.token;
    try {
      const result = await client.purgeHistory(workspace.id, token, true);
      if (!mountedRef.current) return;
      setPurgeResult(result);
      setPreview(null);
      setConfirmOpen(false);
      setConfirmText("");
      setMessage(
        `Purge finished for ${workspaceLabel}: ${result.removedSnapshots} snapshot record(s) removed.`,
      );
      await load({ quiet: true });
    } catch (error) {
      if (!mountedRef.current) return;
      // The preview token is single-use and may now be expired or already
      // consumed, so close the confirmation and require a fresh preview rather
      // than implying the same review still applies.
      setPurgeError(messageOf(error));
      setPreview(null);
      setConfirmOpen(false);
      setConfirmText("");
    } finally {
      purgingRef.current = false;
      if (mountedRef.current) setPurging(false);
    }
  }

  return (
    <div
      className="recovery-settings"
      role="region"
      aria-label="Recovery settings"
    >
      <p className="recovery-intro">
        Recovery keeps automatic checkpoints of workspace file bytes in
        app-private history. Nothing is captured until the effective policy for
        this workspace is explicitly reviewed.
      </p>

      <div className="recovery-workspace-identity">
        <span className="recovery-workspace-label">Managing workspace</span>
        <strong>{workspaceLabel}</strong>
        <small>
          Policy, review state and purge here apply to this workspace only.
        </small>
      </div>

      {loadError && (
        <div className="recovery-message is-error" role="alert">
          <strong>Could not load recovery state.</strong> {loadError}
          <div className="recovery-inline-actions">
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        </div>
      )}
      {actionError && (
        <div className="recovery-message is-error" role="alert">
          {actionError}
        </div>
      )}
      {message && (
        <div className="recovery-message is-success" role="status">
          {message}
        </div>
      )}

      {loading && !status ? (
        <p className="recovery-empty" role="status">
          Loading recovery state…
        </p>
      ) : null}

      {status && (
        <>
          <section
            className="recovery-section"
            aria-labelledby="recovery-state-heading"
          >
            <div className="recovery-section-head">
              <div>
                <h3 id="recovery-state-heading">Protection state</h3>
                <p className="recovery-help">
                  Reported by the recovery status endpoint, not inferred from
                  page state.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void load({ quiet: true })}
                disabled={loading || busy}
              >
                Refresh
              </Button>
            </div>

            {healthUnavailable && (
              <div className="recovery-message is-error" role="alert">
                <strong>History store unavailable.</strong> {history?.detail}
                {history?.lastError
                  ? ` Last error: ${history.lastError}`
                  : ""}{" "}
                Capture and purge are refused while history cannot be read.
              </div>
            )}
            {status.recoveryRequired && !healthUnavailable && (
              <div className="recovery-message is-error" role="alert">
                <strong>Recovery required.</strong> {status.detail}{" "}
                {status.pending} pending change(s) must be resolved before
                history operations continue.
              </div>
            )}
            {degraded && (
              <div className="recovery-message is-error" role="alert">
                <strong>Recovery degraded.</strong> {status.detail} History
                operations may be refused until health recovers.
              </div>
            )}

            <dl className="recovery-facts">
              <div>
                <dt>Capture gate</dt>
                <dd>
                  {reviewRequired
                    ? "Blocked — policy review required"
                    : status.capture.state === "ready"
                      ? "Admitted by the reviewed policy"
                      : "Unknown"}
                </dd>
              </div>
              <div>
                <dt>Health</dt>
                <dd>
                  {healthUnavailable
                    ? "History unavailable"
                    : status.ok
                      ? "Healthy"
                      : "Degraded"}
                </dd>
              </div>
              <div>
                <dt>Pending changes</dt>
                <dd>{status.pending}</dd>
              </div>
              <div>
                <dt>Recovery required</dt>
                <dd>{status.recoveryRequired ? "Yes" : "No"}</dd>
              </div>
              <div>
                <dt>History version</dt>
                <dd>{history?.version ?? "—"}</dd>
              </div>
              <div>
                <dt>Last scan</dt>
                <dd>{formatTime(history?.lastScanAt ?? null)}</dd>
              </div>
            </dl>
            <p className="recovery-help">{status.capture.detail}</p>
            <p className="recovery-help">
              A ready policy admits future capture; it does not by itself prove
              that a checkpoint exists. Protection is established only after a
              verified checkpoint is observed.
            </p>
          </section>

          <section
            className="recovery-section"
            aria-labelledby="recovery-policy-heading"
          >
            <h3 id="recovery-policy-heading">Effective capture policy</h3>
            {reviewRequired ? (
              <div className="recovery-message is-notice" role="status">
                <strong>Capture blocked: policy review required.</strong> No
                startup, periodic, manual, protected-write, clone or restart
                checkpoint is created until the exact effective policy below is
                acknowledged. This cannot be waived, and acknowledging it does
                not retroactively capture or remove anything.
              </div>
            ) : (
              <div className="recovery-message is-success" role="status">
                <strong>Policy reviewed.</strong> Reviewed{" "}
                {formatTime(policy?.reviewedAt ?? null)}. Signature{" "}
                <code title={policy?.signature}>
                  {shortSignature(policy?.signature ?? "")}
                </code>
                .
              </div>
            )}

            <dl className="recovery-facts">
              <div>
                <dt>Additional includes</dt>
                <dd>
                  {policy && policy.includes.length > 0 ? (
                    <ul className="recovery-list" aria-label="Included globs">
                      {policy.includes.map((glob) => (
                        <li key={glob}>
                          <code>{glob}</code>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    "None — only the ordinary default set is captured."
                  )}
                </dd>
              </div>
              <div>
                <dt>Policy saved</dt>
                <dd>{formatTime(policy?.updatedAt ?? null)}</dd>
              </div>
              <div className="recovery-fact-wide">
                <dt>Full signature</dt>
                <dd>
                  <code className="recovery-signature">
                    {policy?.signature ?? ""}
                  </code>
                </dd>
              </div>
            </dl>

            <div className="recovery-exclusions">
              <h4>Never captured (cannot be overridden)</h4>
              <ul className="recovery-list" aria-label="Immutable exclusions">
                {(policy?.immutableExclusions ?? []).map((entry) => (
                  <li key={entry}>{entry}</li>
                ))}
              </ul>
            </div>
            <div className="recovery-exclusions">
              <h4>Default exclusions (an include can override these)</h4>
              <ul className="recovery-list" aria-label="Default exclusions">
                {(policy?.defaultExclusions ?? []).map((entry) => (
                  <li key={entry}>{entry}</li>
                ))}
              </ul>
              <p className="recovery-help">
                Including a path does not make filename exclusion a secret
                detector; immutable exclusions and symlinks stay excluded.
              </p>
            </div>

            <form
              className="recovery-form"
              aria-label="Review capture policy"
              onSubmit={(event) => {
                event.preventDefault();
                void savePolicy(acknowledged);
              }}
            >
              <div className="recovery-field">
                <Label htmlFor="recovery-includes">
                  Additional includes (workspace-relative globs)
                </Label>
                <textarea
                  id="recovery-includes"
                  className="recovery-mono"
                  value={includesText}
                  onChange={(event) => {
                    setIncludesText(event.target.value);
                    setAcknowledged(false);
                    setMessage("");
                    setActionError("");
                  }}
                  placeholder={"Build/**\n.env.local"}
                  rows={4}
                  spellCheck={false}
                  disabled={!ready || saving}
                />
                <small>
                  One glob per line. Only <code>*</code> and <code>**</code> are
                  operators; changes affect future capture only and never purge
                  or rewrite existing snapshots.
                </small>
              </div>

              <label className="recovery-check">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(event) => setAcknowledged(event.target.checked)}
                  disabled={!ready || saving}
                />
                <span>
                  <strong>I reviewed the effective policy above</strong>
                  <small>
                    Signature{" "}
                    <code title={policy?.signature}>
                      {shortSignature(policy?.signature ?? "")}
                    </code>
                    . Acknowledging binds this exact policy and admits future
                    capture.
                  </small>
                </span>
              </label>

              {savedPolicy && (
                <p className="recovery-help" role="status">
                  Last save: reviewed {savedPolicy.reviewed ? "yes" : "no"} ·
                  review required {savedPolicy.reviewRequired ? "yes" : "no"} ·
                  signature {shortSignature(savedPolicy.signature)}
                </p>
              )}
              {draftChanged && (
                <p className="recovery-help">
                  The draft differs from the saved policy; capture uses the
                  saved policy until you review and save again.
                </p>
              )}

              <div className="recovery-inline-actions">
                <Button
                  type="submit"
                  disabled={!ready || saving || !acknowledged}
                >
                  {saving ? "Saving…" : "Review and save policy"}
                </Button>
                {reviewRequired && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!ready || saving}
                    onClick={() => void savePolicy(false)}
                  >
                    Save includes without acknowledging
                  </Button>
                )}
              </div>
              {reviewRequired && (
                <p className="recovery-help">
                  Saving includes without acknowledging keeps capture blocked;
                  the next review must acknowledge the then-current policy.
                </p>
              )}
            </form>

            <div className="recovery-exclusions">
              <h4>Known limits</h4>
              <ul className="recovery-list" aria-label="Policy limitations">
                {(policy?.limitations ?? []).map((entry) => (
                  <li key={entry}>{entry}</li>
                ))}
              </ul>
            </div>
          </section>

          <section
            className="recovery-section"
            aria-labelledby="recovery-usage-heading"
          >
            <h3 id="recovery-usage-heading">History usage</h3>
            {usage && usage.measured === "unavailable" ? (
              <div className="recovery-message is-notice" role="status">
                <strong>Usage unavailable.</strong> {usage.detail} No count is
                shown because a zero would be fabricated.
              </div>
            ) : (
              <dl className="recovery-facts">
                <div>
                  <dt>Reachable history bytes</dt>
                  <dd>{formatBytes(usage?.bytes ?? null)}</dd>
                </div>
                <div>
                  <dt>Snapshots</dt>
                  <dd>{usage?.snapshots ?? "unavailable"}</dd>
                </div>
                <div className="recovery-fact-wide">
                  <dt>Measurement</dt>
                  <dd>{usage?.detail ?? "—"}</dd>
                </div>
              </dl>
            )}
            <p className="recovery-help">
              Local history is not an off-device backup. Bytes that leave the
              workspace while the app is stopped are observed only by the next
              scan.
            </p>
          </section>

          <section
            className="recovery-section"
            aria-labelledby="recovery-purge-heading"
          >
            <h3 id="recovery-purge-heading">Purge history</h3>
            <p className="recovery-help">
              Checkpoints are kept until you purge them: there is no automatic
              pruning, age limit or retention policy. Purge removes this
              workspace&apos;s snapshot refs and manifests; it is not secure
              erasure and it never deletes workspace files, tasks, grants, app
              state or native Git metadata.
            </p>

            <div className="recovery-inline-actions">
              <Button
                type="button"
                variant="outline"
                onClick={() => void requestPurgePreview()}
                disabled={!ready || busy}
              >
                {previewing ? "Preparing preview…" : "Preview purge"}
              </Button>
            </div>

            {purgeError && (
              <div className="recovery-message is-error" role="alert">
                <strong>Purge failed.</strong> {purgeError}
              </div>
            )}

            {preview && (
              <div
                className="recovery-preview"
                role="region"
                aria-label="Purge preview"
              >
                <h4>Preview for {workspaceLabel}</h4>
                <dl className="recovery-facts">
                  <div>
                    <dt>Snapshot records</dt>
                    <dd>{preview.snapshots.length}</dd>
                  </div>
                  <div>
                    <dt>Reachable bytes</dt>
                    <dd>{formatBytes(preview.bytes)}</dd>
                  </div>
                  <div>
                    <dt>Preview expires</dt>
                    <dd>{formatTime(preview.expiresAt)}</dd>
                  </div>
                  <div>
                    <dt>Secure erase</dt>
                    <dd>{preview.secureErase ? "Yes" : "No"}</dd>
                  </div>
                </dl>
                <ul className="recovery-list" aria-label="Purge warnings">
                  {preview.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
                <div className="recovery-inline-actions">
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => {
                      setConfirmText("");
                      setPurgeError("");
                      setConfirmOpen(true);
                    }}
                    disabled={purging}
                  >
                    Purge this history…
                  </Button>
                </div>
              </div>
            )}

            {purgeResult && (
              <div className="recovery-message is-success" role="status">
                <strong>Purge finished.</strong> Removed{" "}
                {purgeResult.removedSnapshots} snapshot record(s) and{" "}
                {formatBytes(purgeResult.bytes)}. Unreachable objects:{" "}
                {purgeResult.unreachableObjects ? "yes" : "not confirmed"}.
                Secure erase: {purgeResult.secureErase ? "yes" : "no"}.{" "}
                {purgeResult.detail}
              </div>
            )}
          </section>
        </>
      )}

      <Dialog
        open={confirmOpen}
        onOpenChange={(next) => {
          if (!next) {
            setConfirmOpen(false);
            setConfirmText("");
            setPurgeError("");
          }
        }}
      >
        <DialogContent
          role="alertdialog"
          showCloseButton={false}
          className="recovery-confirm-dialog"
        >
          <DialogHeader>
            <DialogTitle>Purge all history for {workspaceLabel}?</DialogTitle>
            <DialogDescription>
              This removes {preview?.snapshots.length ?? 0} snapshot record(s)
              and {formatBytes(preview?.bytes ?? null)} from reachable history.
              It cannot be undone, and it is not secure erasure: unreachable
              object bytes may remain in the private Git store or on backups.
              Workspace files, tasks, grants and native Git metadata are not
              deleted.
            </DialogDescription>
          </DialogHeader>
          <div className="recovery-field">
            <Label htmlFor="recovery-purge-confirm">
              Type {PURGE_CONFIRMATION} to confirm
            </Label>
            <Input
              id="recovery-purge-confirm"
              className="recovery-mono"
              value={confirmText}
              onChange={(event) => setConfirmText(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setConfirmOpen(false);
                setConfirmText("");
                setPurgeError("");
              }}
              disabled={purging}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void confirmPurge()}
              disabled={
                purging ||
                confirmText.trim().toLowerCase() !== PURGE_CONFIRMATION
              }
            >
              {purging ? "Purging…" : "Purge history"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {onClose && (
        <div className="recovery-inline-actions">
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
 * only a live App mount publishes the utility to the sidebar and workspace
 * menu, and unmount removes it again.
 */
export function registerRecoverySettingsUtility(): () => void {
  return registerShellUtility({
    id: "recovery",
    label: "Recovery",
    description:
      "Review the capture policy, inspect protection state and purge history.",
    status: "available",
    render: (close) => <RecoverySettingsPanel onClose={close} />,
  });
}

export default RecoverySettingsPanel;
