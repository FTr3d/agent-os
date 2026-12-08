import * as React from "react";
import type {
  RestorePreview as RestorePreviewDto,
  Snapshot,
  Workspace,
  WorkspaceFileContents,
} from "../../shared/types";
import { api } from "../api";
import { Button } from "@/components/ui/button";
import { RestorePreview, formatRestoreDate, previewFailure } from "./RestorePreview";
import "./file-history-panels.css";

export type HistoryClient = {
  snapshots(workspaceId: string, path?: string): Promise<Snapshot[]>;
  workspaces?(): Promise<Workspace[]>;
  createSnapshot?(
    workspaceId: string,
    input: { cause: string; label?: string | null; actor?: string },
  ): Promise<Snapshot>;
  file(workspaceId: string, path: string): Promise<WorkspaceFileContents>;
  snapshotFile(
    workspaceId: string,
    snapshotId: string,
    path: string,
  ): Promise<WorkspaceFileContents>;
  restorePreview(
    workspaceId: string,
    snapshotId: string,
    path?: string,
  ): Promise<RestorePreviewDto>;
  applyRestore(
    workspaceId: string,
    token: string,
    confirmWorkspace?: boolean,
  ): Promise<Snapshot>;
};

export type FileHistoryProps = {
  workspaceId: string;
  /** Limit history and restore scope to one file or folder path. */
  path?: string;
  /**
   * Receives the new checkpoint created by a successful restore plus the
   * exact path and draft version that existed when confirmation was accepted.
   */
  onRestored?: (
    snapshot: Snapshot,
    info: { path?: string; draftAtConfirm: string | null },
  ) => void | Promise<void>;
  /** Called when a failed apply may have changed files (never a clean refusal). */
  onRestoreUncertain?: (path?: string) => void;
  /** Reads the live draft version for the scoped path at confirm time. */
  draftVersion?: () => string | null;
  /** Display name for the typed whole-workspace confirmation. */
  workspaceName?: string;
  /** Injectable typed client; defaults to the HTTP/demo `api` adapter. */
  client?: HistoryClient;
};

type DiffKind = "context" | "add" | "remove";
type DiffLine = { kind: DiffKind; text: string };
type LineDiff = {
  lines: DiffLine[];
  added: number;
  removed: number;
  truncated: boolean;
};

type FileDetail =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "error"; message: string }
  | {
      state: "ready";
      current: WorkspaceFileContents | null;
      snapshotFile: WorkspaceFileContents | null;
      binary: boolean;
      diff: LineDiff | null;
    };

const CAUSE_LABELS: Record<string, string> = {
  fixture: "Fixture checkpoint",
  manual: "Named snapshot",
  restore: "Restored from history",
  "file:write": "File write",
  "file:create": "File created",
  "file:delete": "File deleted",
  "file:rename": "File renamed",
  "file:restore": "File restored",
  "clone:ready": "Repository clone",
};

export function formatHistoryCause(cause: string): string {
  const known = CAUSE_LABELS[cause];
  if (known) return known;
  const words = cause.replace(/[:_-]+/g, " ").trim();
  if (!words) return "Checkpoint";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/**
 * Bounded line diff. Small files get an exact LCS diff; very large files are
 * reported as truncated instead of blocking the panel on a quadratic scan.
 */
export function lineDiff(before: string, after: string): LineDiff {
  const a = before.replace(/\r\n/g, "\n").split("\n");
  const b = after.replace(/\r\n/g, "\n").split("\n");
  if (a.length > 1500 || b.length > 1500)
    return { lines: [], added: 0, removed: 0, truncated: true };

  const width = b.length + 1;
  const dp = new Int32Array((a.length + 1) * width);
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i * width + j] =
        a[i - 1] === b[j - 1]
          ? dp[(i - 1) * width + j - 1] + 1
          : Math.max(dp[(i - 1) * width + j], dp[i * width + j - 1]);

  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let i = a.length;
  let j = b.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      lines.push({ kind: "context", text: a[i - 1] });
      i--;
      j--;
    } else if (
      j > 0 &&
      (i === 0 || dp[i * width + j - 1] >= dp[(i - 1) * width + j])
    ) {
      lines.push({ kind: "add", text: b[j - 1] });
      added++;
      j--;
    } else {
      lines.push({ kind: "remove", text: a[i - 1] });
      removed++;
      i--;
    }
  }
  lines.reverse();
  return { lines, added, removed, truncated: false };
}

function statusOf(error: unknown): number | undefined {
  if (error && typeof error === "object") {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return undefined;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return "Something went wrong.";
}

function DiffView({ path, diff }: { path: string; diff: LineDiff }) {
  if (diff.truncated)
    return (
      <p className="fhp-copy">
        This file is too large to show a line-by-line diff. Restore still keeps
        exact bytes.
      </p>
    );
  if (diff.added === 0 && diff.removed === 0)
    return <p className="fhp-copy">No text changes in this snapshot.</p>;

  return (
    <div className="fhp-diff-wrap">
      <p className="fhp-diff-summary">
        +{diff.added} added · −{diff.removed} removed
      </p>
      <pre
        className="fhp-diff"
        aria-label={`Changes to ${path}`}
        tabIndex={0}
      >
        {diff.lines.map((line, index) => (
          <span
            key={`${line.kind}:${index}:${line.text}`}
            className={`fhp-diff-line fhp-diff-line--${line.kind}`}
          >
            {line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}
            {line.text || " "}
            {"\n"}
          </span>
        ))}
      </pre>
    </div>
  );
}

/**
 * Snapshot timeline and scoped restore review. The panel only reads history
 * and asks for a preview; applying requires the explicit gate in RestorePreview.
 */
export function FileHistory({
  workspaceId,
  path,
  onRestored,
  onRestoreUncertain,
  draftVersion,
  workspaceName,
  client = api,
}: FileHistoryProps) {
  const titleId = React.useId();
  const [snapshots, setSnapshots] = React.useState<Snapshot[] | null>(null);
  const [listError, setListError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<FileDetail>({ state: "idle" });
  const [detailNonce, setDetailNonce] = React.useState(0);
  const [preview, setPreview] = React.useState<RestorePreviewDto | null>(null);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [label, setLabel] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState("");
  const [resolvedWorkspaceName, setResolvedWorkspaceName] = React.useState<
    string | null
  >(null);
  const canCreate = typeof client.createSnapshot === "function";
  const selectedIdRef = React.useRef<string | null>(selectedId);
  selectedIdRef.current = selectedId;
  const previewSeq = React.useRef(0);

  React.useEffect(() => {
    // A selection change invalidates every in-flight preview request.
    previewSeq.current += 1;
    setPreview(null);
    setPreviewError(null);
  }, [selectedId, path, workspaceId]);

  React.useEffect(() => {
    if (workspaceName?.trim() || typeof client.workspaces !== "function")
      return;
    let cancelled = false;
    client
      .workspaces()
      .then((list) => {
        if (cancelled) return;
        const match = list.find((item) => item.id === workspaceId);
        if (match?.name.trim()) setResolvedWorkspaceName(match.name);
      })
      .catch(() => {
        // The typed confirmation falls back to the stable workspace id.
      });
    return () => {
      cancelled = true;
    };
  }, [client, workspaceId, workspaceName]);

  const load = React.useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      const next = await client.snapshots(workspaceId, path);
      setSnapshots(next);
      setSelectedId((previous) =>
        previous && next.some((item) => item.id === previous)
          ? previous
          : (next[0]?.id ?? null),
      );
    } catch (error) {
      setSnapshots(null);
      setListError(messageOf(error));
    } finally {
      setLoading(false);
    }
  }, [client, path, workspaceId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const selected =
    snapshots?.find((snapshot) => snapshot.id === selectedId) ?? null;

  React.useEffect(() => {
    setDetail({ state: "idle" });
    setPreview(null);
    setPreviewError(null);
    if (!selected || path === undefined) return;

    let cancelled = false;
    setDetail({ state: "loading" });
    Promise.allSettled([
      client.file(workspaceId, path),
      client.snapshotFile(workspaceId, selected.id, path),
    ]).then(([currentResult, snapshotResult]) => {
      if (cancelled) return;
      const current =
        currentResult.status === "fulfilled" ? currentResult.value : null;
      const snapshotFile =
        snapshotResult.status === "fulfilled" ? snapshotResult.value : null;
      const currentMissing =
        currentResult.status === "rejected" &&
        statusOf(currentResult.reason) === 404;
      const snapshotMissing =
        snapshotResult.status === "rejected" &&
        statusOf(snapshotResult.reason) === 404;
      // Only 404 means absence. A 403/409/503 read is a failure and must not
      // be rendered as an all-added diff or a missing snapshot path.
      const currentFailure =
        currentResult.status === "rejected" && !currentMissing
          ? currentResult.reason
          : null;
      const snapshotFailure =
        snapshotResult.status === "rejected" && !snapshotMissing
          ? snapshotResult.reason
          : null;

      if (currentFailure || snapshotFailure) {
        const parts: string[] = [];
        if (currentFailure) {
          parts.push(
            `Could not read the current file: ${messageOf(currentFailure)}`,
          );
        }
        if (snapshotFailure) {
          parts.push(
            `Could not read this snapshot's file: ${messageOf(snapshotFailure)}`,
          );
        }
        setDetail({ state: "error", message: parts.join(" ") });
        return;
      }

      if (!current && !snapshotFile) {
        setDetail({
          state: "error",
          message:
            "This path is not present in the current workspace or the selected snapshot.",
        });
        return;
      }

      const binary =
        current?.file.kind === "binary" ||
        snapshotFile?.file.kind === "binary";
      const diff =
        binary || !snapshotFile
          ? null
          : lineDiff(
              current ? decode(current.bytes) : "",
              decode(snapshotFile.bytes),
            );
      setDetail({
        state: "ready",
        current,
        snapshotFile,
        binary,
        diff,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [client, detailNonce, path, selected, workspaceId]);

  async function fetchPreview(): Promise<RestorePreviewDto | null> {
    const target = selected;
    if (!target) throw new Error("Select a snapshot first.");
    const sequence = ++previewSeq.current;
    const next = await client.restorePreview(workspaceId, target.id, path);
    // An S1 response must never become the preview for S2 (or another path).
    if (
      previewSeq.current !== sequence ||
      selectedIdRef.current !== target.id
    ) {
      return null;
    }
    setPreview(next);
    return next;
  }

  async function openPreview() {
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      await fetchPreview();
    } catch (error) {
      setPreviewError(messageOf(error));
    } finally {
      setPreviewLoading(false);
    }
  }

  /** Throws so RestorePreview can keep its stale/expired refusal visible. */
  async function repreview() {
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const next = await fetchPreview();
      if (!next) {
        throw new Error(
          "Snapshot selection changed before the preview completed. Preview again for the selected snapshot.",
        );
      }
    } finally {
      setPreviewLoading(false);
    }
  }

  async function createNamedSnapshot(event: React.FormEvent) {
    event.preventDefault();
    const name = label.trim();
    if (!name || !client.createSnapshot) return;
    setSaving(true);
    setSaveError(null);
    setNotice("");
    try {
      const created = await client.createSnapshot(workspaceId, {
        cause: "manual",
        label: name,
      });
      setSnapshots((previous) => [created, ...(previous ?? [])]);
      setSelectedId(created.id);
      setLabel("");
      setNotice(`Saved snapshot “${created.label ?? name}”.`);
    } catch (error) {
      setSaveError(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="fhp" aria-labelledby={titleId}>
      <header className="fhp-head">
        <div>
          <h2 id={titleId} className="fhp-title">
            File history
          </h2>
          <p className="fhp-copy">
            {path ? (
              <>
                Snapshots containing <code>{path}</code>.
              </>
            ) : (
              "Read-only checkpoints for this workspace. Restoring keeps intervening history."
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void load()}
          disabled={loading}
        >
          Refresh history
        </Button>
      </header>

      {notice && (
        <p className="fhp-notice" role="status">
          {notice}
        </p>
      )}

      {canCreate && (
        <form className="fhp-create" onSubmit={(event) => void createNamedSnapshot(event)}>
          <label htmlFor={titleId + "-label"}>Snapshot label</label>
          <div className="fhp-create-row">
            <input
              id={titleId + "-label"}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="e.g. Before cleanup"
              maxLength={120}
              disabled={saving}
            />
            <Button
              type="submit"
              variant="outline"
              disabled={saving || !label.trim()}
            >
              {saving ? "Saving…" : "Save named snapshot"}
            </Button>
          </div>
          {saveError && (
            <p className="fhp-field-error" role="alert">
              Could not save snapshot: {saveError}
            </p>
          )}
        </form>
      )}

      {loading && (
        <p className="fhp-copy" role="status">
          Loading history…
        </p>
      )}

      {!loading && listError && (
        <div className="fhp-alert" role="alert">
          <h3>History unavailable</h3>
          <p>{listError}</p>
          <Button type="button" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      )}

      {!loading && !listError && snapshots && snapshots.length === 0 && (
        <div className="fhp-empty">
          <h3>No history yet.</h3>
          <p className="fhp-copy">
            This workspace has no snapshots yet. Save a named snapshot before
            changes you may want to undo.
          </p>
        </div>
      )}

      {!loading && !listError && snapshots && snapshots.length > 0 && (
        <div className="fhp-body">
          <ol className="fhp-timeline" aria-label="Snapshots">
            {snapshots.map((snapshot) => {
              const active = snapshot.id === selectedId;
              return (
                <li key={snapshot.id}>
                  <button
                    type="button"
                    className="fhp-snapshot"
                    aria-current={active ? "true" : undefined}
                    onClick={() => setSelectedId(snapshot.id)}
                  >
                    <span className="fhp-snapshot-label">
                      {snapshot.label ?? formatHistoryCause(snapshot.cause)}
                    </span>
                    <span className="fhp-snapshot-meta">
                      <span>{formatHistoryCause(snapshot.cause)}</span>
                      <time dateTime={snapshot.createdAt}>
                        {formatRestoreDate(snapshot.createdAt)}
                      </time>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="fhp-detail" aria-live="polite">
            {!selected && (
              <p className="fhp-copy">Select a snapshot to review it.</p>
            )}
            {selected && (
              <>
                <header className="fhp-detail-head">
                  <div>
                    <h3>{selected.label ?? formatHistoryCause(selected.cause)}</h3>
                    <p className="fhp-copy">
                      {formatHistoryCause(selected.cause)} ·{" "}
                      {formatRestoreDate(selected.createdAt)} · checkpoint{" "}
                      <code>{selected.id}</code>
                    </p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => void openPreview()}
                    disabled={previewLoading}
                  >
                    {previewLoading ? "Preparing preview…" : "Preview restore"}
                  </Button>
                </header>

                {previewError && (
                  <div className="fhp-alert" role="alert">
                    <h4>Could not prepare restore preview</h4>
                    <p>{previewError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void openPreview()}
                    >
                      Try preview again
                    </Button>
                  </div>
                )}

                {path === undefined ? (
                  <p className="fhp-copy">
                    This snapshot covers the whole workspace. Preview restore to
                    review every added, changed and removed path before
                    anything is applied.
                  </p>
                ) : detail.state === "loading" ? (
                  <p className="fhp-copy" role="status">
                    Loading snapshot details…
                  </p>
                ) : detail.state === "error" ? (
                  <div className="fhp-alert" role="alert">
                    <p>{detail.message}</p>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setDetailNonce((value: number) => value + 1)}
                    >
                      Retry file details
                    </Button>
                  </div>
                ) : detail.state === "ready" ? (
                  <>
                    <p className="fhp-copy">
                      {detail.current
                        ? `${formatBytes(detail.current.file.size)} now`
                        : "Absent now"}{" "}
                      →{" "}
                      {detail.snapshotFile
                        ? `${formatBytes(detail.snapshotFile.file.size)} in this snapshot`
                        : "absent in this snapshot"}
                      .
                    </p>
                    {detail.binary ? (
                      <p className="fhp-binary">
                        Binary file — this snapshot stores exact bytes, so no
                        text diff is shown.
                      </p>
                    ) : !detail.snapshotFile ? (
                      <p className="fhp-copy">
                        This path is not present in the selected snapshot.
                      </p>
                    ) : (
                      detail.diff && (
                        <DiffView path={path} diff={detail.diff} />
                      )
                    )}
                  </>
                ) : null}

                {preview && (
                  <RestorePreview
                    preview={preview}
                    workspaceName={
                      workspaceName?.trim() ||
                      resolvedWorkspaceName ||
                      workspaceId
                    }
                    onCancel={() => setPreview(null)}
                    onRepreview={() => repreview()}
                    onConfirm={async () => {
                      const draftAtConfirm = draftVersion?.() ?? null;
                      try {
                        const restored = await client.applyRestore(
                          workspaceId,
                          preview.token,
                          preview.path === null,
                        );
                        await onRestored?.(restored, {
                          path,
                          draftAtConfirm,
                        });
                        setPreview(null);
                        await load();
                        setNotice(
                          "Restored from snapshot. A new checkpoint records the restore.",
                        );
                      } catch (error) {
                        // A post-write/checkpoint failure may already have
                        // changed bytes: let the editor reconcile without
                        // discarding drafts, then show the truthful failure.
                        if (previewFailure(error).kind === "uncertain") {
                          onRestoreUncertain?.(path);
                        }
                        throw error;
                      }
                    }}
                  />
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
