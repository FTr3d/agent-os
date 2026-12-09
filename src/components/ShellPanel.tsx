import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { api } from "../api";
import type { SessionSummary } from "../../shared/types";

export type PanelView = "Files" | "Sessions";

/**
 * Format a session timestamp as a short date ("Dec 9"). Sessions without a
 * timestamp fall back to the source name alone on the second line.
 */
function formatSessionTime(timestamp: string | null): string | null {
  if (!timestamp) return null;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * The 260px panel scaffold. The header carries the Files | Sessions switch
 * (+ collapse chevron, still a placeholder until task 4); the body renders
 * the active view. Files is the default and renders nothing yet — its tree
 * is deferred — while Sessions lazily loads `api.sessions()` on the FIRST
 * switch to that view (never on mount, and re-switching away and back does
 * not refetch; only Retry does). Rows are deliberately not links: agents
 * are not wired, so there is no destination and no button role. Filter UI
 * is explicitly out of scope here (agents branch).
 *
 * The switch buttons carry distinct accessible names ("Files panel" /
 * "Sessions panel") so they never collide with the Notes workspace's own
 * "Files" view toggle in name-based queries.
 */
export function ShellPanel() {
  const [view, setView] = useState<PanelView>("Files");

  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const loadedRef = useRef(false);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadSessions = useCallback(() => {
    // Only the latest request may commit state; late responses from an
    // earlier fetch (or from an unmounted panel) are ignored.
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(false);
    api
      .sessions()
      .then((rows) => {
        if (!mountedRef.current || requestId !== requestIdRef.current) return;
        loadedRef.current = true;
        setSessions(rows);
        setLoading(false);
      })
      .catch(() => {
        if (!mountedRef.current || requestId !== requestIdRef.current) return;
        setLoading(false);
        setError(true);
      });
  }, []);

  // Lazy: the first switch to Sessions triggers the single fetch. The effect
  // only depends on `view`, so a failed load stays in the error state until
  // Retry is pressed instead of looping.
  useEffect(() => {
    if (view === "Sessions" && !loadedRef.current && !loading) {
      loadSessions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, loadSessions]);

  return (
    <aside className="shell-panel" aria-label="Workspace panel">
      <header className="panel-header">
        <div className="segmented panel-switch" role="group" aria-label="Panel view">
          <button
            type="button"
            className={view === "Files" ? "selected" : ""}
            aria-pressed={view === "Files"}
            aria-label="Files panel"
            onClick={() => setView("Files")}
          >
            Files
          </button>
          <button
            type="button"
            className={view === "Sessions" ? "selected" : ""}
            aria-pressed={view === "Sessions"}
            aria-label="Sessions panel"
            onClick={() => setView("Sessions")}
          >
            Sessions
          </button>
        </div>
        <button
          type="button"
          className="panel-collapse"
          aria-label="Collapse panel"
          title="Collapse panel"
        >
          <ChevronLeft aria-hidden="true" />
        </button>
      </header>
      <div
        className="panel-body"
        data-testid="panel-body"
        data-panel-view={view}
      >
        {view === "Sessions" ? (
          <SessionsBody
            sessions={sessions}
            loading={loading}
            error={error}
            onRetry={loadSessions}
          />
        ) : null}
      </div>
    </aside>
  );
}

type SessionsBodyProps = {
  sessions: SessionSummary[] | null;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
};

/**
 * The Sessions feed: one row per session, hairline-separated. All styling is
 * inline (this task owns no CSS) and token-based — no hard-coded values.
 */
function SessionsBody({ sessions, loading, error, onRetry }: SessionsBodyProps) {
  if (loading) {
    return (
      <p
        style={{
          margin: 0,
          padding: "12px 12px",
          color: "var(--muted)",
          fontSize: "calc(var(--text-base) - 2px)",
          textAlign: "left",
        }}
      >
        Reading sessions…
      </p>
    );
  }
  if (error) {
    return (
      <div
        style={{
          padding: "12px 12px",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: "var(--space-2)",
        }}
      >
        <p
          style={{
            margin: 0,
            color: "var(--muted)",
            fontSize: "calc(var(--text-base) - 2px)",
          }}
        >
          Could not read sessions.
        </p>
        <button
          type="button"
          onClick={onRetry}
          style={{
            minHeight: "var(--space-5)",
            padding: "2px 10px",
            fontSize: "var(--text-xs)",
          }}
        >
          Retry
        </button>
      </div>
    );
  }
  if (!sessions || sessions.length === 0) {
    return (
      <p
        style={{
          margin: 0,
          padding: "12px 12px",
          color: "var(--muted)",
          fontSize: "calc(var(--text-base) - 2px)",
          textAlign: "left",
        }}
      >
        No agent sessions yet — connect an agent.
      </p>
    );
  }
  return (
    <ul
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
      }}
    >
      {sessions.map((session, index) => {
        const time = formatSessionTime(session.lastActivityAt ?? session.startedAt);
        const count = session.messageCount ?? 0;
        return (
          <li
            key={session.id}
            style={{
              padding: "9px 12px",
              borderBottom:
                index < sessions.length - 1
                  ? "1px solid var(--border-soft)"
                  : "none",
            }}
          >
            <div style={{ fontSize: "var(--text-sm)", color: "var(--text)" }}>
              {session.title || session.externalId}
            </div>
            <div
              style={{
                fontSize: "calc(var(--text-base) - 2px)",
                color: "var(--muted)",
              }}
            >
              {session.source}
              {time ? ` · ${time}` : ""} · {count}{" "}
              {count === 1 ? "message" : "messages"}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
