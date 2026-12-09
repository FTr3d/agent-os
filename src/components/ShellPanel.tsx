import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "../api";
import type { SessionSummary } from "../../shared/types";
import { usePrefersReducedMotion } from "./ui/surface-transition";
import { registerNotesRailHost } from "../navigation";

export type PanelView = "Files" | "Sessions";

/** How long the panel's opacity (and the shell's grid track) animate, in ms. */
export const PANEL_TRANSITION_MS = 160;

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
 * and the collapse chevron; the body renders the active view. Files is the
 * default and renders nothing yet — its tree is deferred — while Sessions
 * lazily loads `api.sessions()` on the FIRST switch to that view (never on
 * mount, and re-switching away and back does not refetch; only Retry does).
 * Rows are deliberately not links: agents are not wired, so there is no
 * destination and no button role. Filter UI is explicitly out of scope here
 * (agents branch).
 *
 * Collapse (Task 4): the shell owns the pinned open/closed state and passes
 * it down. A collapsed panel is NOT unmounted — it is made `inert` at zero
 * width with opacity 0, so the Sessions data, scroll and expansion survive
 * and expanding never refetches. Below 1100px the shell may additionally
 * show the panel as a transient overlay ("peeking") without changing the
 * stored preference; hovering the panel keeps that overlay alive.
 *
 * The switch buttons carry distinct accessible names ("Files panel" /
 * "Sessions panel") so they never collide with the Notes workspace's own
 * "Files" view toggle in name-based queries.
 */
export function ShellPanel({
  open = true,
  peeking = false,
  onToggle = () => {},
  onPeekEnter,
  onPeekLeave,
}: {
  /** Pinned (persisted) panel state. Defaults to open for standalone use. */
  open?: boolean;
  /** Transient <1100px overlay; shown regardless of `open`. */
  peeking?: boolean;
  onToggle?: () => void;
  /** Hovering the peeked panel cancels the pending peek hide. */
  onPeekEnter?: () => void;
  /** Leaving the peeked panel schedules the 300ms peek hide. */
  onPeekLeave?: () => void;
}) {
  const [view, setView] = useState<PanelView>("Files");
  const reduced = usePrefersReducedMotion();
  const shown = open || peeking;

  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const requestIdRef = useRef(0);
  const startedRef = useRef(false);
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
        setSessions(rows);
        setLoading(false);
      })
      .catch(() => {
        if (!mountedRef.current || requestId !== requestIdRef.current) return;
        setLoading(false);
        setError(true);
      });
  }, []);

  // Lazy: the initial fetch starts at most once — the "started" flag flips
  // BEFORE the request so a failure cannot cause a second automatic attempt
  // on the next switch to Sessions. Only the explicit Retry button refetches.
  useEffect(() => {
    if (view === "Sessions" && !startedRef.current && !loading) {
      startedRef.current = true;
      loadSessions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, loadSessions]);

  return (
    <aside
      id="shell-panel"
      className={"shell-panel" + (peeking ? " panel-peeking" : "")}
      data-open={open ? "true" : "false"}
      aria-label="Workspace panel"
      data-collapsed={shown ? undefined : "true"}
      inert={shown ? undefined : true}
      style={{
        opacity: shown ? 1 : 0,
        transition: reduced
          ? "none"
          : `opacity ${PANEL_TRANSITION_MS}ms var(--ease-out)`,
      }}
      onMouseEnter={peeking ? onPeekEnter : undefined}
      onMouseLeave={peeking ? onPeekLeave : undefined}
    >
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
          aria-label={open ? "Collapse panel" : "Expand panel"}
          title={open ? "Collapse panel" : "Expand panel"}
          aria-expanded={open}
          aria-controls="shell-panel"
          onClick={onToggle}
        >
          {open ? (
            <ChevronLeft aria-hidden="true" />
          ) : (
            <ChevronRight aria-hidden="true" />
          )}
        </button>
      </header>
      <div
        className={view === "Files" ? "panel-body notes-rail" : "panel-body"}
        data-testid="panel-body"
        data-panel-view={view}
        /* The Notes surface portals its own file tree into this host, so the
           panel never renders a second tree (registerNotesRailHost contract). */
        ref={view === "Files" ? registerNotesRailHost : undefined}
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
 * The Sessions feed: one row per session, hairline-separated. Styling is
 * inline (this task owns no CSS), token-based where a token exists; the
 * few one-off half-steps (9px row block, small button padding) are deliberate.
 */
function SessionsBody({ sessions, loading, error, onRetry }: SessionsBodyProps) {
  if (loading) {
    return (
      <p
        style={{
          margin: 0,
          padding: "var(--space-3)",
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
          padding: "var(--space-3)",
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
            padding: "2px var(--space-2)",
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
          padding: "var(--space-3)",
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
              padding: "var(--space-2) var(--space-3)",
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
