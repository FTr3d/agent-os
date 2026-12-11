import * as React from "react";
import type {
  RestoreChange,
  RestorePreview as RestorePreviewDto,
} from "../../shared/types";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import "./file-history-panels.css";

export type RestorePreviewProps = {
  preview: RestorePreviewDto;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
  /** Display name used by the typed whole-workspace confirmation. */
  workspaceName?: string;
  /** Reload the preview after a stale/expired refusal. Never called automatically. */
  onRepreview?: () => void | Promise<void>;
};

const ACTION_LABEL: Record<RestoreChange["action"], string> = {
  add: "Added",
  change: "Changed",
  remove: "Removed",
};

export function formatRestoreDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export type RestoreFailureKind =
  | "stale"
  | "expired"
  | "uncertain"
  | "refused"
  | "failed";

export type PreviewFailure = {
  status?: number;
  message: string;
  kind: RestoreFailureKind;
};

/**
 * Only complete, non-interpolated server templates prove a pre-effect refusal.
 * A filename such as `create a new preview.md` appears inside a post-write
 * assertion message, so substring matching would falsely promise no effect.
 * Anything else (including every 503) defaults to an uncertain outcome.
 */
const PROVEN_PRE_EFFECT_REFUSAL = new Set([
  "Restore preview is invalid, expired or already used; create a new preview.",
  "Restore preview expired; create a new preview.",
  "There is nothing to restore from this preview.",
  "The recovery policy changed since this preview; create a new preview.",
  "Workspace files changed since this preview (including an addition); create a new preview.",
  "Workspace directories changed since this preview; create a new preview.",
]);

/**
 * Classify a restore failure by evidence in the server's message, never by
 * status alone: the same 409 covers a harmless pre-effect stale refusal and a
 * post-write result that requires recovery. Only an exact known non-path
 * template may promise that nothing changed; everything else is uncertain.
 */
export function previewFailure(error: unknown): PreviewFailure {
  const record =
    error && typeof error === "object"
      ? (error as { status?: unknown; message?: unknown })
      : {};
  const status =
    typeof record.status === "number" ? record.status : undefined;
  const message =
    typeof record.message === "string" && record.message.trim()
      ? record.message
      : "Restore failed.";

  if (status === 409 && PROVEN_PRE_EFFECT_REFUSAL.has(message)) {
    return {
      status,
      message,
      kind: /expired/i.test(message) ? "expired" : "stale",
    };
  }
  if (status === 409 || status === 503) {
    return { status, message, kind: "uncertain" };
  }
  return { status, message, kind: "failed" };
}

function isStale(failure: PreviewFailure): boolean {
  return failure.kind === "stale";
}

function isExpired(failure: PreviewFailure): boolean {
  return failure.kind === "expired";
}

function isUncertain(failure: PreviewFailure): boolean {
  return failure.kind === "uncertain";
}

export function RestoreChangeList({
  changes,
}: {
  changes: RestoreChange[];
}) {
  if (changes.length === 0)
    return <p className="fhp-copy">No paths change in this restore.</p>;

  return (
    <ul className="fhp-changes" aria-label="Restore changes">
      {changes.map((change) => {
        const folder =
          change.kind === "directory" || change.entryKind === "folder";
        return (
          <li
            key={`${change.action}:${change.path}:${change.targetRevision ?? "absent"}`}
            className="fhp-change"
          >
            <div className="fhp-change-head">
              <span className={`fhp-action fhp-action--${change.action}`}>
                {ACTION_LABEL[change.action]}
              </span>
              <code className="fhp-path">{change.path}</code>
              <span className="fhp-meta">{folder ? "Folder" : "File"}</span>
            </div>
            <div className="fhp-change-meta">
              {(change.beforeMode || change.afterMode) && (
                <span className="fhp-mode">
                  Mode {change.beforeMode ?? "—"} → {change.afterMode ?? "—"}
                </span>
              )}
              {change.kind === "binary" && (
                <span className="fhp-kind">
                  Binary — exact bytes, no text diff
                </span>
              )}
              {change.kind === "directory" && (
                <span className="fhp-kind">Directory entry</span>
              )}
              {change.kind === "text" && change.action === "remove" && (
                <span className="fhp-kind">
                  Text file — removed from the workspace
                </span>
              )}
            </div>
            {change.diff && (
              <details className="fhp-change-diff">
                <summary>Text diff</summary>
                <pre tabIndex={0} aria-label={`Text diff for ${change.path}`}>
                  {change.diff}
                </pre>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Review-only restore panel. Nothing is applied until the user passes the
 * scope-specific confirmation gate and the parent's `onConfirm` resolves.
 */
export function RestorePreview({
  preview,
  onConfirm,
  onCancel,
  workspaceName,
  onRepreview,
}: RestorePreviewProps) {
  const titleId = React.useId();
  const expiryId = React.useId();
  const typeId = React.useId();
  const [singleOpen, setSingleOpen] = React.useState(false);
  const [strongOpen, setStrongOpen] = React.useState(false);
  const [typedName, setTypedName] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [failure, setFailure] = React.useState<PreviewFailure | null>(null);
  const [now, setNow] = React.useState(() => Date.now());

  const added = preview.changes.filter((c) => c.action === "add").length;
  const changed = preview.changes.filter((c) => c.action === "change").length;
  const removed = preview.changes.filter((c) => c.action === "remove").length;
  const wholeWorkspace = preview.path === null;
  const expires = Date.parse(preview.expiresAt);
  const expired = Number.isFinite(expires) && expires <= now;
  const confirmName = workspaceName?.trim() || preview.workspaceId;
  const canConfirm =
    !pending && !expired && !failure && preview.changes.length > 0;
  const typedMatches = typedName.trim() === confirmName;

  // A new token is a new destructive authorization. Never keep an open gate,
  // typed name or previous failure across a re-preview.
  React.useEffect(() => {
    setFailure(null);
    setSingleOpen(false);
    setStrongOpen(false);
    setTypedName("");
  }, [preview.token]);

  // Keep expiry current instead of only recomputing on unrelated renders.
  React.useEffect(() => {
    setNow(Date.now());
    if (!Number.isFinite(expires)) return;
    const remaining = expires - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(remaining + 25, 2_147_483_647),
    );
    return () => clearTimeout(timer);
  }, [expires, preview.token]);

  async function runConfirm() {
    setFailure(null);
    if (Number.isFinite(expires) && Date.now() >= expires) {
      setSingleOpen(false);
      setStrongOpen(false);
      setNow(Date.now());
      setFailure({
        kind: "expired",
        message: "Restore preview expired; create a new preview.",
      });
      return;
    }
    setPending(true);
    try {
      await onConfirm();
    } catch (error) {
      setStrongOpen(false);
      setSingleOpen(false);
      setFailure(previewFailure(error));
    } finally {
      setPending(false);
    }
  }

  async function repreview() {
    setFailure(null);
    setPending(true);
    try {
      await onRepreview?.();
    } catch (error) {
      setFailure(previewFailure(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      className="fhp-restore"
      aria-labelledby={titleId}
      data-restore-snapshot={preview.snapshotId}
    >
      <header className="fhp-restore-head">
        <div>
          <h3 id={titleId} className="fhp-restore-title">
            {wholeWorkspace
              ? "Restore entire workspace"
              : `Restore ${preview.path}`}
          </h3>
          <p className="fhp-copy">
            Review every path before anything changes. Restore is not atomic
            across files and never changes tasks, projects, grants or app
            settings.
          </p>
        </div>
        <p className="fhp-counts" aria-label="Restore summary">
          {added} added · {changed} changed · {removed} removed
        </p>
      </header>

      {failure && (
        <div
          className={`fhp-alert ${
            isStale(failure) || isExpired(failure)
              ? "fhp-alert--stale"
              : isUncertain(failure)
                ? "fhp-alert--uncertain"
                : ""
          }`}
          role="alert"
        >
          <h4>
            {isStale(failure)
              ? "Preview is stale"
              : isExpired(failure)
                ? "Preview expired"
                : isUncertain(failure)
                  ? "Restore outcome is uncertain"
                  : "Restore failed"}
          </h4>
          {isStale(failure) ? (
            <>
              <p>
                The preview no longer matches the workspace, so nothing was
                restored. Preview again to review the current state.
              </p>
              <p>{failure.message}</p>
            </>
          ) : isExpired(failure) ? (
            <>
              <p>
                The preview expired. Obtain a new preview before another
                attempt; this panel does not infer an outcome from expiry.
              </p>
              <p>{failure.message}</p>
            </>
          ) : isUncertain(failure) ? (
            <>
              <p>
                The restore request failed after it may have started writing.
                Files may have been partially changed. Review the current file
                and history before retrying; any unsaved draft was kept.
              </p>
              <p>{failure.message}</p>
              <p>
                If protected writes are blocked, follow the server&apos;s
                recovery guidance before making more changes.
              </p>
            </>
          ) : (
            <p>{failure.message}</p>
          )}
          {onRepreview && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void repreview()}
              disabled={pending}
            >
              Preview again
            </Button>
          )}
        </div>
      )}

      {expired && (
        <div className="fhp-alert" role="alert">
          <h4>Preview expired</h4>
          <p>
            Obtain a new preview before another attempt. Expiry does not
            establish what happened to an already-started request.
          </p>
          {onRepreview && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void repreview()}
              disabled={pending}
            >
              Preview again
            </Button>
          )}
        </div>
      )}

      <RestoreChangeList changes={preview.changes} />

      <div className="fhp-restore-section">
        <h4>Warnings</h4>
        {preview.warnings.length ? (
          <ul className="fhp-warnings" aria-label="Restore warnings">
            {preview.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        ) : (
          <p className="fhp-copy">No additional warnings.</p>
        )}
      </div>

      <p className="fhp-expiry" id={expiryId}>
        Preview expires {formatRestoreDate(preview.expiresAt)}. If it expires,
        preview again before restoring.
      </p>

      <div className="fhp-actions">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel preview
        </Button>
        {wholeWorkspace ? (
          <Button
            type="button"
            onClick={() => setStrongOpen(true)}
            disabled={!canConfirm}
            aria-describedby={expiryId}
          >
            Restore entire workspace
          </Button>
        ) : (
          <Button
            type="button"
            onClick={() => setSingleOpen(true)}
            disabled={!canConfirm}
            aria-describedby={expiryId}
          >
            {preview.path ? "Review file restore" : "Review restore"}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={singleOpen}
        title={`Restore ${preview.path ?? `${preview.changes.length} paths`}?`}
        description={`This replaces the current content with snapshot ${preview.snapshotId}. Intervening history is kept. Restore is not atomic across files.`}
        confirmLabel={preview.path ? "Restore file" : "Restore paths"}
        destructive
        onCancel={() => setSingleOpen(false)}
        onConfirm={() => {
          setSingleOpen(false);
          void runConfirm();
        }}
      />

      <Dialog
        open={strongOpen}
        onOpenChange={(next) => {
          if (!next && !pending) setStrongOpen(false);
        }}
      >
        <DialogContent
          role="alertdialog"
          showCloseButton={false}
          className="fhp-strong-dialog"
          aria-describedby={typeId}
        >
          <DialogHeader>
            <DialogTitle>Restore the entire workspace?</DialogTitle>
            <DialogDescription id={typeId}>
              This reviews {preview.changes.length} changed paths across{" "}
              {confirmName}. Restore is not atomic and intervening history is
              kept. Type the workspace name to continue.
            </DialogDescription>
          </DialogHeader>
          <form
            className="fhp-strong-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (canConfirm && typedMatches) void runConfirm();
            }}
          >
            <label htmlFor={typeId + "-name"}>
              Type the workspace name to confirm
            </label>
            <input
              id={typeId + "-name"}
              value={typedName}
              onChange={(event) => setTypedName(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={pending}
              aria-invalid={typedName.length > 0 && !typedMatches}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setStrongOpen(false)}
                disabled={pending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={!canConfirm || !typedMatches}
              >
                {pending ? "Restoring…" : "Restore whole workspace"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
