import { useEffect, useMemo, useState } from "react";
import type { WorkspaceFile } from "../../shared/types";
import { api } from "../api";
import { fuzzyScore } from "../lib/fuzzy";
import { useShellCommands, type ShellCommand } from "../navigation";

export type PaletteMode = "commands" | "notes";

export type PaletteItem =
  | { kind: "note"; path: string }
  | { kind: "command"; command: ShellCommand };

/**
 * Session-scoped recents (never persisted): the most recently picked notes and
 * commands lead their lists when no filter is typed.
 */
let recentNotePaths: string[] = [];
let recentCommandIds: string[] = [];

export function resetPaletteSession(): void {
  recentNotePaths = [];
  recentCommandIds = [];
}

function remember(item: PaletteItem): void {
  if (item.kind === "note") {
    recentNotePaths = [
      item.path,
      ...recentNotePaths.filter((path) => path !== item.path),
    ].slice(0, 10);
  } else {
    recentCommandIds = [
      item.command.id,
      ...recentCommandIds.filter((id) => id !== item.command.id),
    ].slice(0, 10);
  }
}

/**
 * App-wide open shortcuts: Ctrl/Cmd+K for commands, Ctrl/Cmd+O for the note
 * quick switcher. The shell installs this; the palette itself owns Esc,
 * arrows and Enter while open.
 */
export function installPaletteShortcuts(
  open: (mode: PaletteMode) => void,
): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (
      !(event.ctrlKey || event.metaKey) ||
      event.altKey ||
      event.shiftKey ||
      event.key.length !== 1
    ) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "k") {
      event.preventDefault();
      open("commands");
    } else if (key === "o") {
      event.preventDefault();
      open("notes");
    }
  };
  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}

const RESULT_LIMIT = 50;

type Candidate = {
  item: PaletteItem;
  label: string;
  key: string;
  hint?: string;
};

function rank(candidates: Candidate[], filter: string, recents: string[]) {
  const rows = candidates
    .map((candidate) => {
      const score = fuzzyScore(filter, candidate.label);
      const recent = recents.indexOf(candidate.key);
      return { candidate, score, recent };
    })
    .filter((row): row is { candidate: Candidate; score: number; recent: number } =>
      row.score !== null,
    );
  rows.sort(
    (a, b) =>
      b.score - a.score ||
      (a.recent < 0 ? Number.POSITIVE_INFINITY : a.recent) -
        (b.recent < 0 ? Number.POSITIVE_INFINITY : b.recent) ||
      a.candidate.label.localeCompare(b.candidate.label),
  );
  return rows.slice(0, RESULT_LIMIT).map((row) => row.candidate);
}

function isMarkdownNote(file: WorkspaceFile): boolean {
  return (
    file.kind === "text" &&
    (/\.md$/i.test(file.path) ||
      /\.markdown$/i.test(file.path) ||
      file.mediaType === "text/markdown")
  );
}

/**
 * One overlay, two modes: "commands" lists the registered shell commands,
 * "notes" is the quick switcher over the canonical workspace file listing.
 * A leading ">" in the input switches the listing to actions (the registered
 * commands), matching the quick-open convention.
 */
export function CommandPalette({
  open,
  mode,
  onClose,
  onPick,
}: {
  open: boolean;
  mode: PaletteMode;
  onClose: () => void;
  onPick: (item: PaletteItem) => void;
}) {
  const [query, setQuery] = useState("");
  const [notes, setNotes] = useState<WorkspaceFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [active, setActive] = useState(0);
  const commands = useShellCommands();

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
  }, [open, mode]);

  useEffect(() => {
    if (!open || mode !== "notes") return;
    let live = true;
    setLoading(true);
    setLoadError("");
    (async () => {
      try {
        // The quick switcher targets the canonical Markdown workspace, the
        // same one the openNote flow opens into.
        const workspace = await api.workspace();
        const listing = await api.files(workspace.id);
        if (!live) return;
        setNotes(listing.filter(isMarkdownNote));
      } catch (error) {
        if (live) {
          setLoadError((error as Error).message || "Could not load notes.");
        }
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [open, mode]);

  const actionsOnly = query.startsWith(">");
  const filter = (actionsOnly ? query.slice(1) : query).trim();
  const showCommands = mode === "commands" || actionsOnly;

  const items = useMemo(() => {
    if (showCommands) {
      return rank(
        commands.map((command) => ({
          item: { kind: "command", command } as PaletteItem,
          label: command.title,
          key: command.id,
          hint: command.hint,
        })),
        filter,
        recentCommandIds,
      );
    }
    return rank(
      notes.map((note) => ({
        item: { kind: "note", path: note.path } as PaletteItem,
        label: note.path,
        key: note.path,
      })),
      filter,
      recentNotePaths,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open re-ranks on reopen so recents are picked up
  }, [showCommands, filter, commands, notes, open]);

  useEffect(() => {
    setActive(0);
  }, [items]);

  const activeIndex = items.length === 0 ? -1 : Math.min(active, items.length - 1);

  function pick(item: PaletteItem) {
    remember(item);
    onPick(item);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (items.length > 0) setActive((current) => (current + 1) % items.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length > 0) {
        setActive((current) => (current - 1 + items.length) % items.length);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const top = items[activeIndex] ?? items[0];
      if (top) pick(top.item);
    }
  }

  if (!open) return null;

  const dialogLabel = mode === "commands" ? "Command palette" : "Note switcher";
  const status = loading
    ? "Loading notes…"
    : loadError
      ? loadError
      : items.length === 0
        ? "No matches"
        : "";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
        background: "rgba(0, 0, 0, 0.45)",
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={dialogLabel}
        onKeyDown={onKeyDown}
        style={{
          marginTop: "12vh",
          width: "min(560px, 92vw)",
          background: "var(--raised)",
          border: "1px solid var(--border)",
          borderRadius: 12,
          boxShadow: "0 12px 40px rgba(0, 0, 0, 0.45)",
          overflow: "hidden",
        }}
      >
        <input
          autoFocus
          aria-label="Palette search"
          value={query}
          placeholder={
            showCommands ? "Search commands…" : "Search notes… (type > for actions)"
          }
          onChange={(event) => setQuery(event.target.value)}
          aria-activedescendant={
            activeIndex >= 0 ? `palette-option-${activeIndex}` : undefined
          }
          style={{
            width: "100%",
            boxSizing: "border-box",
            padding: "12px 14px",
            fontSize: 14,
            color: "var(--text)",
            background: "var(--surface)",
            border: "none",
            borderBottom: "1px solid var(--border)",
          }}
        />
        <ul
          role="listbox"
          aria-label={showCommands ? "Commands" : "Notes"}
          style={{
            listStyle: "none",
            margin: 0,
            padding: 4,
            maxHeight: 320,
            overflowY: "auto",
          }}
        >
          {items.map((candidate, index) => {
            const item = candidate.item;
            return (
              <li
                key={candidate.key}
                id={`palette-option-${index}`}
                role="option"
                aria-label={candidate.label}
                aria-selected={index === activeIndex}
                onClick={() => pick(item)}
                onMouseEnter={() => setActive(index)}
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: 8,
                  padding: "8px 12px",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: 13,
                  color: "var(--text)",
                  background:
                    index === activeIndex ? "var(--selected)" : "transparent",
                }}
              >
                <span
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {candidate.label}
                </span>
                {candidate.hint && (
                  <span style={{ color: "var(--muted)", fontSize: 12 }}>
                    {candidate.hint}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {status && (
          <p
            role="status"
            style={{
              margin: 0,
              padding: "8px 14px",
              fontSize: 12,
              color: "var(--muted)",
            }}
          >
            {status}
          </p>
        )}
        {!status && (
          <p
            style={{
              margin: 0,
              padding: "8px 14px",
              fontSize: 12,
              color: "var(--muted)",
              borderTop: "1px solid var(--border)",
            }}
          >
            ↑↓ navigate · Enter open · Esc close
          </p>
        )}
      </div>
    </div>
  );
}
