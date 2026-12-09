import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import type { BacklinkHit, BacklinksResult } from "../../../shared/types";
import { api } from "../../api";

/**
 * Backlinks rail for the FOCUSED pane's note: "Linked mentions" (link syntax
 * that resolves to this note) and "Unlinked mentions" (plain-text occurrences
 * of its name), each hit showing its one-line context with the match
 * highlighted. Clicking a hit opens the source note through the workspace's
 * openNote flow — which routes into the focused pane.
 *
 * The rail follows the focused pane: the Notes surface passes the focused
 * pane's path, and switching focus swaps the path (and re-fetches). A null
 * path (no note focused) hides the rail.
 */
type BacklinksPaneProps = {
  /** Workspace-relative note path of the focused pane, or null for none. */
  path: string | null;
  /** Opens a hit's source note (the workspace's `openNote` flow). */
  onOpenNote: (path: string) => void;
};

const NOTE_EXTENSION = /\.(md|markdown)$/i;
const WORD_CHAR = /[\p{L}\p{N}_]/u;

/** Bare note name — no folders, no extension — the unlinked-mention matcher. */
function noteBasename(path: string): string {
  const clean = path.replace(NOTE_EXTENSION, "");
  const at = clean.lastIndexOf("/");
  return at === -1 ? clean : clean.slice(at + 1);
}

type HighlightPart = { text: string; match: boolean };

/**
 * Split a hit's context around whole-word occurrences of the note's name (the
 * same word-boundary rule the unlinked matcher applies) so the mention can be
 * highlighted. The context is plain source text and is never parsed as
 * Markdown here — highlighting is display-only over the server's excerpt.
 */
function highlightParts(context: string, name: string): HighlightPart[] {
  if (!name) return [{ text: context, match: false }];
  const parts: HighlightPart[] = [];
  const haystack = context.toLowerCase();
  const needle = name.toLowerCase();
  let cursor = 0;
  let at = haystack.indexOf(needle);
  while (at !== -1) {
    const end = at + needle.length;
    const bounded =
      (at === 0 || !WORD_CHAR.test(context[at - 1])) &&
      (end >= context.length || !WORD_CHAR.test(context[end]));
    if (bounded) {
      if (at > cursor)
        parts.push({ text: context.slice(cursor, at), match: false });
      parts.push({ text: context.slice(at, end), match: true });
      cursor = end;
    }
    at = haystack.indexOf(needle, bounded ? end : at + 1);
  }
  if (cursor < context.length)
    parts.push({ text: context.slice(cursor), match: false });
  return parts;
}

const styles = `
  .backlinks-rail {
    border-left: 1px solid var(--border);
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 14px;
    overflow-y: auto;
    font-size: 11px;
  }
  @media (min-width: 761px) {
    /* The file tree moved to the shell sidebar; the canvas holds the editor
       and (when open) the backlinks rail. */
    .x-workspace:has(.backlinks-rail) {
      grid-template-columns: minmax(0, 1fr) 260px;
    }
  }
  @media (max-width: 760px) {
    .backlinks-rail {
      display: none;
    }
  }
  .backlinks-heading {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
  }
  .backlinks-rail-icon {
    display: inline-flex;
    align-items: center;
    color: var(--link);
  }
  .backlinks-count {
    min-width: 15px;
    margin-left: 3px;
    padding: 0 4px;
    border-radius: 8px;
    background: var(--link-soft);
    color: var(--link);
    font-size: 9px;
    line-height: 15px;
    text-align: center;
  }
  .backlinks-message,
  .backlinks-empty {
    color: var(--muted);
    margin: 8px 0;
  }
  .backlinks-sections h3 {
    margin: 12px 0 6px;
    font-size: 10px;
    font-weight: 550;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .backlinks-hit {
    display: block;
    width: 100%;
    text-align: left;
    background: transparent;
    border: 0;
    border-radius: 4px;
    padding: 7px 8px;
    margin-bottom: 4px;
    cursor: pointer;
  }
  .backlinks-hit:hover {
    background: var(--hover);
  }
  .backlinks-source {
    display: block;
    font-size: 9px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .backlinks-context {
    display: block;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .backlinks-highlight {
    padding: 0 1px;
    border-radius: 2px;
    background: var(--link-soft);
    color: var(--text);
  }
`;

export default function BacklinksPane({
  path,
  onOpenNote,
}: BacklinksPaneProps) {
  const [result, setResult] = useState<BacklinksResult | null>(null);
  const [error, setError] = useState("");
  // A client without the backlinks endpoint has no backlinks to show; the
  // rail stays hidden instead of failing against a surface that cannot answer.
  const supported = typeof api.getBacklinks === "function";

  useEffect(() => {
    if (!supported || !path) {
      setResult(null);
      setError("");
      return;
    }
    let live = true;
    setResult(null);
    setError("");
    void (async () => {
      try {
        const next = await api.getBacklinks(path);
        if (live) setResult(next);
      } catch (reason) {
        if (live)
          setError(
            reason instanceof Error ? reason.message : "Request failed.",
          );
      }
    })();
    return () => {
      live = false;
    };
  }, [path, supported]);

  if (!supported || !path) return null;

  const linked = result?.linked ?? [];
  const unlinked = result?.unlinked ?? [];
  const count = linked.length + unlinked.length;
  const name = noteBasename(path);

  const renderHit = (hit: BacklinkHit) => (
    <button
      key={`${hit.source}:${hit.line}`}
      type="button"
      className="backlinks-hit"
      aria-label={`Open ${hit.source}, line ${hit.line}`}
      onClick={() => onOpenNote(hit.source)}
    >
      <span className="backlinks-source">
        {hit.source}:{hit.line}
      </span>
      <span className="backlinks-context">
        {highlightParts(hit.context, name).map((part, index) =>
          part.match ? (
            <mark key={index} className="backlinks-highlight">
              {part.text}
            </mark>
          ) : (
            <span key={index}>{part.text}</span>
          ),
        )}
      </span>
    </button>
  );

  return (
    <aside className="backlinks-rail" aria-label="Backlinks">
      <style>{styles}</style>
      <div className="backlinks-heading">
        <span className="backlinks-rail-icon" aria-hidden="true">
          <Link2 size={13} />
          <span
            className="backlinks-count"
            data-testid="backlinks-count"
            title={`${count} mention${count === 1 ? "" : "s"}`}
          >
            {count}
          </span>
        </span>
        <strong>Backlinks</strong>
      </div>
      {error ? (
        <p className="backlinks-message">
          Backlinks could not be loaded: {error}
        </p>
      ) : result === null ? (
        <p className="backlinks-message">Loading mentions…</p>
      ) : count === 0 ? (
        <p className="backlinks-empty">No mentions yet</p>
      ) : (
        <div className="backlinks-sections">
          {linked.length > 0 && (
            <section>
              <h3>Linked mentions</h3>
              {linked.map(renderHit)}
            </section>
          )}
          {unlinked.length > 0 && (
            <section>
              <h3>Unlinked mentions</h3>
              {unlinked.map(renderHit)}
            </section>
          )}
        </div>
      )}
    </aside>
  );
}
