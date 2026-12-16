import { Fragment } from "react";
import type { View, ViewVersion } from "../../../shared/types";
import {
  diffViewFields,
  formatViewHours,
  formatViewValue,
} from "../../../shared/calendar/view-rules";
import "./calendar.css";

/**
 * Version history for one saved view (calendar plan Task 4). Presentational:
 * the parent owns the versions fetch, the restore call and the busy state.
 *
 * A failed fetch is a distinct state with its own retry (review fix 7): the
 * panel must not keep claiming "Loading versions…" beside an error.
 *
 * Snapshots are immutable — this panel only reads. Every version older than
 * the view's current one shows the per-field diff a restore would apply
 * (from the current values to the selected snapshot's) and its Restore
 * button; the store turns that restore into the NEXT version with the
 * restored values, so panels never need a write path of their own.
 */

export function VersionHistory({
  view,
  versions,
  busy,
  error,
  onRestore,
  onRetry,
  onClose,
}: {
  view: View;
  /** null while the fetch is pending or after a failure is set. */
  versions: ViewVersion[] | null;
  busy?: boolean;
  /** Failed-fetch message; when set, the panel shows it instead of loading. */
  error?: string | null;
  onRestore: (version: ViewVersion) => void;
  /** Refetch after a failure. */
  onRetry: () => void;
  onClose: () => void;
}) {
  const rows = versions ? [...versions].reverse() : null;
  return (
    <div className="view-history" data-testid="version-history">
      <div className="view-history-head">
        <h3>Version history</h3>
        <p className="muted view-history-meta">
          {view.name} ·{" "}
          {rows ? `${rows.length} version${rows.length === 1 ? "" : "s"}` : "…"}
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close version history"
        >
          Back to builder
        </button>
      </div>
      {error ? (
        <div
          className="notice error"
          role="alert"
          data-testid="view-versions-error"
        >
          <span>{error}</span>
          <button type="button" disabled={busy} onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : rows === null ? (
        <p className="muted" data-testid="view-versions-loading">
          Loading versions…
        </p>
      ) : (
        <ol className="view-history-list">
          {rows.map((version) => {
            const current = version.version === view.version;
            // The live row always equals the newest snapshot: from = current
            // values, to = the snapshot a restore would bring back.
            const changes = diffViewFields(view, version);
            return (
              <li
                key={version.version}
                className={"view-history-row" + (current ? " current" : "")}
                data-testid={`view-version-${version.version}`}
              >
                <div className="view-history-rowhead">
                  <strong>v{version.version}</strong>
                  <span>
                    {version.name} · {version.layout} ·{" "}
                    {formatViewHours(version.config.hours)} ·{" "}
                    {formatViewValue(version.config.calendars)} ·{" "}
                    {version.created_at.slice(0, 10)}
                  </span>
                  {current ? (
                    <span className="view-history-badge">Current</span>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Restore version ${version.version}`}
                      disabled={busy}
                      title="Restore this version as a new version"
                      onClick={() => onRestore(version)}
                    >
                      Restore
                    </button>
                  )}
                </div>
                {!current && (
                  <div className="view-history-diff">
                    {changes.length === 0 ? (
                      <p className="muted">No field differences.</p>
                    ) : (
                      changes.map((change) => (
                        <Fragment key={change.field}>
                          <span className="view-diff-field">
                            {change.field}
                          </span>
                          <span className="view-diff">
                            {change.from} → {change.to}
                          </span>
                        </Fragment>
                      ))
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
