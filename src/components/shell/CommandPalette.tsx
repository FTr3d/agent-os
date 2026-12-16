import { useEffect, useMemo, useRef, useState } from "react";
import type { WorkspaceFile } from "../../../shared/types";
import { api } from "../../client/api";
import { fuzzyScore } from "../../lib/fuzzy";
import { useShellCommands, type ShellCommand } from "../../app/navigation";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";

export type PaletteMode = "commands" | "notes";

export type PaletteItem =
  { kind: "note"; path: string } | { kind: "command"; command: ShellCommand };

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
 * One DOM check for "a modal owns interaction": App-owned dialogs are known
 * to the shell, but surfaces open their own confirmations (Notes trash,
 * Kanban confirmations) the palette never hears about, so the DOM is the only
 * complete source of "something modal is up". The palette's own open dialog
 * carries `data-command-palette` and is excluded, so the open palette is not
 * treated as a blocker for its own shortcuts.
 */
function modalOwnsInteraction(): boolean {
  return Array.from(
    document.querySelectorAll(
      '[role="alertdialog"], dialog[open], [aria-modal="true"]',
    ),
  ).some((element) => !element.closest("[data-command-palette]"));
}

/**
 * App-wide open shortcuts: Ctrl/Cmd+K for commands, Ctrl/Cmd+O for the note
 * quick switcher. `isEnabled` is consulted BEFORE preventDefault so a closed
 * shell gate never swallows the browser's own handling of those keys. While
 * any modal owns interaction the chords stay inert (and un-prevented) so a
 * surface confirmation is never stacked with the palette. The palette itself
 * owns Esc, arrows and Enter while open.
 */
export function installPaletteShortcuts(
  open: (mode: PaletteMode) => void,
  isEnabled: () => boolean = () => true,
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
    const mode = key === "k" ? "commands" : key === "o" ? "notes" : null;
    if (!mode) return;
    if (!isEnabled()) return;
    if (modalOwnsInteraction()) return;
    event.preventDefault();
    open(mode);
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
    .filter(
      (row): row is { candidate: Candidate; score: number; recent: number } =>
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

type NotesStatus = "idle" | "loading" | "ready" | "error";

/**
 * One overlay, two modes: "commands" lists the registered shell commands,
 * "notes" is the quick switcher over the canonical workspace file listing.
 * A leading ">" in the input switches the listing to actions (the registered
 * commands), matching the quick-open convention.
 *
 * The overlay is the shared radix dialog primitive (focus containment and
 * focus return included); every surface color is a token reference, so the
 * palette never hard-codes a color of its own.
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
  const [notesStatus, setNotesStatus] = useState<NotesStatus>("idle");
  const [loadError, setLoadError] = useState("");
  const [active, setActive] = useState(0);
  const commands = useShellCommands();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);

  // Opening drops any previous listing synchronously (before paint) so stale
  // rows can never render or be picked while a refresh is unsettled.
  if (open !== wasOpen.current) {
    wasOpen.current = open;
    if (open) {
      setQuery("");
      setActive(0);
      setNotes([]);
      setNotesStatus("loading");
      setLoadError("");
    }
  }

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
  }, [open, mode]);

  useEffect(() => {
    if (!open || mode !== "notes") return;
    let live = true;
    setNotes([]);
    setNotesStatus("loading");
    setLoadError("");
    (async () => {
      try {
        // The quick switcher targets the canonical Markdown workspace, the
        // same one the openNote flow opens into.
        const workspace = await api.workspace();
        const listing = await api.files(workspace.id);
        if (!live) return;
        setNotes(listing.filter(isMarkdownNote));
        setNotesStatus("ready");
      } catch (error) {
        if (!live) return;
        setLoadError((error as Error).message || "Could not load notes.");
        setNotesStatus("error");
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
    // open re-ranks on reopen so recents are picked up
  }, [showCommands, filter, commands, notes, open]);

  useEffect(() => {
    setActive(0);
  }, [items]);

  // Focus returns to the invoking control on close (the ConfirmDialog
  // pattern: capture at open, restore on a settled tick).
  useEffect(() => {
    if (open) return;
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (!target || !document.contains(target)) return;
    const timer = window.setTimeout(() => target.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const activeIndex =
    items.length === 0 ? -1 : Math.min(Math.max(active, 0), items.length - 1);

  useEffect(() => {
    if (activeIndex < 0) return;
    const node = listRef.current?.querySelector<HTMLElement>(
      `#palette-option-${activeIndex}`,
    );
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  // Note rows stay unpickable until the listing request behind them settled.
  function pick(item: PaletteItem) {
    if (item.kind === "note" && notesStatus !== "ready") return;
    remember(item);
    onPick(item);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (items.length > 0)
        setActive((current) => (current + 1) % items.length);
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

  const dialogLabel = mode === "commands" ? "Command palette" : "Note switcher";
  const status = statusText(notesStatus, loadError, showCommands, items.length);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        data-command-palette="true"
        aria-label={dialogLabel}
        showCloseButton={false}
        className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(event) => {
          returnFocusRef.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onKeyDown={onKeyDown}
      >
        <DialogTitle className="sr-only">{dialogLabel}</DialogTitle>
        <input
          ref={inputRef}
          aria-label="Palette search"
          value={query}
          placeholder={
            showCommands
              ? "Search commands…"
              : "Search notes… (type > for actions)"
          }
          onChange={(event) => setQuery(event.target.value)}
          aria-activedescendant={
            activeIndex >= 0 ? `palette-option-${activeIndex}` : undefined
          }
          className="w-full box-border border-b border-border bg-transparent px-4 py-3 text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        <ul
          ref={listRef}
          role="listbox"
          aria-label={showCommands ? "Commands" : "Notes"}
          className="m-0 max-h-80 list-none overflow-y-auto p-1"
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
                className="flex cursor-pointer items-baseline gap-2 rounded-md px-3 py-2 text-sm text-foreground"
                style={
                  index === activeIndex
                    ? { background: "var(--selected)" }
                    : undefined
                }
              >
                <span className="overflow-hidden text-ellipsis whitespace-nowrap">
                  {candidate.label}
                </span>
                {candidate.hint && (
                  <span className="text-xs text-muted-foreground">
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
            className="m-0 border-t border-border px-4 py-2 text-xs text-muted-foreground"
          >
            {status}
          </p>
        )}
        {!status && (
          <p className="m-0 border-t border-border px-4 py-2 text-xs text-muted-foreground">
            ↑↓ navigate · Enter open · Esc close
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function statusText(
  notesStatus: NotesStatus,
  loadError: string,
  showCommands: boolean,
  count: number,
): string {
  if (!showCommands && notesStatus === "loading") return "Loading notes…";
  if (!showCommands && notesStatus === "error") return loadError;
  return count === 0 ? "No matches" : "";
}
