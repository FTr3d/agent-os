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

type PreviewFailure = { status?: number; message: string };

export function previewFailure(error: unknown): PreviewFailure {
  if (error && typeof error === "object") {
    const record = error as { status?: unknown; message?: unknown };
    return {
      status: typeof record.status === "number" ? record.status : undefined,
      message:
        typeof record.message === "string" && record.message.trim()
          ? record.message
          : "Restore failed.",
    };
  }
  return { message: "Restore failed." };
}

function isStale(failure: PreviewFailure): boolean {
  return (
    failure.status === 409 ||
    /stale|changed since|expired|already used/i.test(failure.message)
  );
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
                <pre>{change.diff}</pre>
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

  const added = preview.changes.filter((c) => c.action === "add").length;
  const changed = preview.changes.filter((c) => c.action === "change").length;
  const removed = preview.changes.filter((c) => c.action === "remove").length;
  const wholeWorkspace = preview.path === null;
  const expires = Date.parse(preview.expiresAt);
  const expired = Number.isFinite(expires) && expires <= Date.now();
  const confirmName = workspaceName?.trim() || preview.workspaceId;
  const canConfirm = !pending && !expired && preview.changes.length > 0;
  const typedMatches = typedName.trim() === confirmName;

  React.useEffect(() => {
    setFailure(null);
  }, [preview.token]);

  async function runConfirm() {
    setPending(true);
    setFailure(null);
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
    <section className="fhp-restore" aria-labelledby={titleId}>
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
          className={`fhp-alert ${isStale(failure) ? "fhp-alert--stale" : ""}`}
          role="alert"
        >
          <h4>{isStale(failure) ? "Preview is stale" : "Restore failed"}</h4>
          <p>
            {isStale(failure)
              ? "The workspace changed after this preview. Nothing was restored. Preview again to review the current state."
              : failure.message}
          </p>
          {isStale(failure) && <p>{failure.message}</p>}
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
          <p>Preview again before restoring; nothing was applied.</p>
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
