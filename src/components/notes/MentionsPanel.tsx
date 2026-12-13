import { useEffect, useId, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { BacklinkHit, BacklinksResult } from "../../../shared/types";
import { api } from "../../api";

/**
 * Linked and unlinked mentions for the note the page shows, as a rail panel.
 *
 * Classification belongs to the server: `buildBacklinkIndex` (shared/links.ts)
 * receives every note and decides which occurrences are links, which are
 * plain-text mentions, and which are neither (code, unresolved links, link
 * source). This panel renders the response's `linked` and `unlinked` arrays
 * verbatim — it never scans a note body, matches the note's name, or
 * re-classifies a hit on the client. The group counts are the array lengths,
 * so what the rail shows is exactly what the endpoint answered.
 */
export type MentionsPanelProps = {
  /** Workspace-relative note path; null hides the panel entirely. */
  path: string | null;
  /** Opens a hit's source note through the workspace's openPath flow. */
  onOpenNote: (path: string) => void;
};

type MentionsState =
  | { status: "idle"; result: null; error: "" }
  | { status: "loading"; result: null; error: "" }
  | { status: "ready"; result: BacklinksResult; error: "" }
  | { status: "error"; result: null; error: string };

const IDLE: MentionsState = { status: "idle", result: null, error: "" };

type GroupKind = "linked" | "unlinked";

const GROUPS: {
  kind: GroupKind;
  title: string;
  /** What an empty group honestly means — no row was hidden to say it. */
  empty: string;
}[] = [
  {
    kind: "linked",
    title: "Linked mentions",
    empty: "No note links here yet",
  },
  {
    kind: "unlinked",
    title: "Unlinked mentions",
    empty: "No plain-text mentions yet",
  },
];

export function MentionsPanel({ path, onOpenNote }: MentionsPanelProps) {
  const supported = typeof api.getBacklinks === "function";
  const [state, setState] = useState<MentionsState>(IDLE);
  const [attempt, setAttempt] = useState(0);
  const baseId = useId();

  useEffect(() => {
    if (!supported || !path) {
      setState(IDLE);
      return;
    }
    let live = true;
    setState({ status: "loading", result: null, error: "" });
    void (async () => {
      try {
        const result = await api.getBacklinks(path);
        if (live) setState({ status: "ready", result, error: "" });
      } catch (reason) {
        if (live) {
          setState({
            status: "error",
            result: null,
            error:
              reason instanceof Error && reason.message
                ? reason.message
                : "Request failed.",
          });
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [path, supported, attempt]);

  if (!supported || !path) return null;

  const hitsFor = (kind: GroupKind): BacklinkHit[] =>
    state.result === null
      ? []
      : kind === "linked"
        ? state.result.linked
        : state.result.unlinked;

  return (
    <section className="mentions-panel" aria-label="Mentions">
      <h3 className="mentions-title">Mentions</h3>
      {state.status === "loading" ? (
        <p className="mentions-status" role="status">
          Loading mentions…
        </p>
      ) : state.status === "error" ? (
        <div className="mentions-error-block">
          <p className="mentions-error" role="alert">
            Mentions could not be loaded: {state.error}
          </p>
          <button
            type="button"
            className="mentions-retry"
            onClick={() => setAttempt((count) => count + 1)}
          >
            Retry mentions
          </button>
        </div>
      ) : state.status === "ready" ? (
        GROUPS.map((group) => (
          <MentionsGroup
            key={group.kind}
            id={`${baseId}-${group.kind}`}
            kind={group.kind}
            title={group.title}
            empty={group.empty}
            hits={hitsFor(group.kind)}
            onOpenNote={onOpenNote}
          />
        ))
      ) : null}
    </section>
  );
}

function MentionsGroup({
  id,
  kind,
  title,
  empty,
  hits,
  onOpenNote,
}: {
  id: string;
  kind: GroupKind;
  title: string;
  empty: string;
  hits: BacklinkHit[];
  onOpenNote: (path: string) => void;
}) {
  const [open, setOpen] = useState(true);

  return (
    <div className="mentions-group" data-testid={`mentions-${kind}`}>
      <button
        type="button"
        className="mentions-group-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? (
          <ChevronDown size={12} aria-hidden="true" />
        ) : (
          <ChevronRight size={12} aria-hidden="true" />
        )}
        <span className="mentions-group-title">{title}</span>
        <span
          className="mentions-count"
          data-testid={`mentions-${kind}-count`}
        >
          {hits.length}
        </span>
      </button>
      {open && (
        <div id={id} className="mentions-rows">
          {hits.length === 0 ? (
            <p className="mentions-empty">{empty}</p>
          ) : (
            hits.map((hit) => (
              <button
                key={`${hit.source}:${hit.line}`}
                type="button"
                className="mentions-hit"
                data-testid="mentions-hit"
                aria-label={`Open ${hit.source}, line ${hit.line}`}
                title={hit.context}
                onClick={() => onOpenNote(hit.source)}
              >
                <span className="mentions-source">
                  {hit.source} · {hit.line}
                </span>
                <span className="mentions-context">{hit.context}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default MentionsPanel;
