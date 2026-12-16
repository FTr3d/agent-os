import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../client/api";
import type { SessionSummary } from "../../../shared/types";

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
 * The Sessions feed, now a tab of the notes rail rather than the panel's own
 * view. Mounting IS the switch, so the request starts once on mount and only
 * the explicit Retry refetches. Rows are deliberately not links: agents are
 * not wired, so there is no destination and no button role.
 */
export function SessionsList() {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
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

  const load = useCallback(() => {
    // Only the latest request may commit state; late responses from an
    // earlier fetch (or from an unmounted list) are ignored.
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

  // The "started" flag flips BEFORE the request so a failure cannot cause a
  // second automatic attempt — only the Retry button refetches.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    load();
  }, [load]);

  if (loading) {
    return (
      <p className="rail-note" role="status">
        Reading sessions…
      </p>
    );
  }
  if (error) {
    return (
      <div className="rail-error">
        <p className="rail-note">Could not read sessions.</p>
        <button type="button" onClick={load}>
          Retry
        </button>
      </div>
    );
  }
  if (!sessions || sessions.length === 0) {
    return (
      <p className="rail-note">No agent sessions yet — connect an agent.</p>
    );
  }
  return (
    <ul className="sessions-list">
      {sessions.map((session) => {
        const time = formatSessionTime(
          session.lastActivityAt ?? session.startedAt,
        );
        const count = session.messageCount ?? 0;
        return (
          <li key={session.id} className="sessions-row">
            <span className="sessions-title">
              {session.title || session.externalId}
            </span>
            <span className="sessions-meta">
              {session.source}
              {time ? ` · ${time}` : ""} · {count}{" "}
              {count === 1 ? "message" : "messages"}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
