import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { fuzzyScore } from "../lib/fuzzy";
import {
  SURFACES,
  useShellCommands,
  useShellUtilities,
  type ShellCommand,
  type ShellUtility,
  type Surface,
} from "../navigation";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";

/**
 * ⌘K command palette. One input, three groups in a fixed order — Navigate
 * (surfaces + utilities), Notes (paths from the canonical entries listing,
 * matched with the ported fuzzy scorer), Actions (registered shell commands).
 * An empty query shows Navigate + Actions; typing filters across every group.
 *
 * The palette never writes: action rows run the commands registered in
 * navigation.ts, and the destructive ones open the shell's ConfirmDialog
 * before anything happens. Every colour is a token reference.
 */

const RESULT_LIMIT = 50;

type PaletteRow = {
  key: string;
  label: string;
  hint?: string;
  destructive?: boolean;
  run: () => void;
};

type Group = { id: "navigate" | "notes" | "actions"; label: string };

const GROUP_LABELS: Record<Group["id"], string> = {
  navigate: "Navigate",
  notes: "Notes",
  actions: "Actions",
};

function rank(rows: PaletteRow[], filter: string): PaletteRow[] {
  return rows
    .map((row) => ({ row, score: fuzzyScore(filter, row.label) }))
    .filter(
      (entry): entry is { row: PaletteRow; score: number } =>
        entry.score !== null,
    )
    .sort(
      (a, b) =>
        b.score - a.score || a.row.label.localeCompare(b.row.label),
    )
    .slice(0, RESULT_LIMIT)
    .map((entry) => entry.row);
}

type NotesStatus = "idle" | "loading" | "ready" | "error";

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  onOpenNote,
  onOpenUtility,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (surface: Surface) => void;
  onOpenNote: (path: string) => void;
  onOpenUtility: (utility: ShellUtility) => void;
}) {
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<{ path: string; kind: string }[]>([]);
  const [notesStatus, setNotesStatus] = useState<NotesStatus>("idle");
  const [loadError, setLoadError] = useState("");
  const [active, setActive] = useState(0);
  const commands = useShellCommands();
  const utilities = useShellUtilities();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);

  // Opening drops any previous listing and filter synchronously (before
  // paint) so stale rows can never render or be picked while unsettled.
  if (open !== wasOpen.current) {
    wasOpen.current = open;
    if (open) {
      setQuery("");
      setActive(0);
      setEntries([]);
      setNotesStatus("loading");
      setLoadError("");
    }
  }

  // The canonical entries listing backs the Notes group. Read-only and loaded
  // once per open; the group itself only shows once a filter is typed.
  useEffect(() => {
    if (!open) return;
    let live = true;
    (async () => {
      try {
        const listing = await api.entries();
        if (!live) return;
        setEntries(listing);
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
  }, [open]);

  const filter = query.trim();
  const notesVisible = filter.length > 0;

  const groups = useMemo(() => {
    const navigateRows: PaletteRow[] = [
      ...SURFACES.map((surface, index) => ({
        key: `surface:${surface}`,
        label: surface,
        hint: `g ${index + 1}`,
        run: () => onNavigate(surface),
      })),
      ...utilities.map((utility) => ({
        key: `utility:${utility.id}`,
        label: utility.label,
        run: () => onOpenUtility(utility),
      })),
    ];
    const noteRows: PaletteRow[] = entries
      .filter((entry) => entry.kind === "file")
      .map((entry) => ({
        key: `note:${entry.path}`,
        label: entry.path,
        run: () => onOpenNote(entry.path),
      }));
    const actionRows: PaletteRow[] = commands.map((command: ShellCommand) => ({
      key: `command:${command.id}`,
      label: command.title,
      hint: command.hint,
      destructive: command.destructive,
      run: () => void command.run(),
    }));
    return [
      { id: "navigate" as const, rows: rank(navigateRows, filter) },
      { id: "notes" as const, rows: notesVisible ? rank(noteRows, filter) : [] },
      { id: "actions" as const, rows: rank(actionRows, filter) },
    ];
    // `open` re-ranks on reopen so a fresh listing is always what renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, notesVisible, commands, utilities, entries, onNavigate, onOpenNote, onOpenUtility, open]);

  const flat = useMemo(
    () =>
      groups.flatMap((group) =>
        group.rows.map((row) => ({ ...row, groupId: group.id })),
      ),
    [groups],
  );

  useEffect(() => {
    setActive(0);
  }, [flat]);

  const activeIndex =
    flat.length === 0 ? -1 : Math.min(Math.max(active, 0), flat.length - 1);

  useEffect(() => {
    if (activeIndex < 0) return;
    listRef.current
      ?.querySelector<HTMLElement>(`#palette-option-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (flat.length > 0) setActive((current) => (current + 1) % flat.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (flat.length > 0) {
        setActive((current) => (current - 1 + flat.length) % flat.length);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const row = flat[activeIndex] ?? flat[0];
      if (row) {
        onClose();
        row.run();
      }
    }
  }

  const emptySentence =
    notesStatus === "loading" && notesVisible
      ? "Loading notes…"
      : notesStatus === "error" && notesVisible
        ? loadError
        : flat.length === 0
          ? "No matches. Try a shorter query."
          : "";

  let rowIndex = -1;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        aria-label="Command palette"
        showCloseButton={false}
        className="command-palette top-[15vh] translate-y-0 gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(event) => {
          // The trigger is whatever had focus when ⌘K fired; focus lands on
          // the input meanwhile and returns there on close.
          returnFocusRef.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = returnFocusRef.current;
          returnFocusRef.current = null;
          if (target && document.contains(target)) target.focus();
        }}
        onKeyDown={onKeyDown}
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <input
          ref={inputRef}
          aria-label="Palette search"
          value={query}
          placeholder="Search surfaces, notes and actions…"
          onChange={(event) => setQuery(event.target.value)}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-listbox"
          aria-activedescendant={
            activeIndex >= 0 ? `palette-option-${activeIndex}` : undefined
          }
          className="palette-input"
        />
        <div
          ref={listRef}
          id="palette-listbox"
          role="listbox"
          aria-label="Palette results"
          className="palette-results"
        >
          {groups.map((group) =>
            group.rows.length === 0 ? null : (
              <section key={group.id} aria-label={GROUP_LABELS[group.id]}>
                <p className="palette-group-label">{GROUP_LABELS[group.id]}</p>
                <ul role="presentation" className="palette-group">
                  {group.rows.map((row) => {
                    rowIndex += 1;
                    const index = rowIndex;
                    return (
                      <li
                        key={row.key}
                        id={`palette-option-${index}`}
                        role="option"
                        aria-selected={index === activeIndex}
                        aria-label={row.label}
                        onClick={() => {
                          onClose();
                          row.run();
                        }}
                        onMouseEnter={() => setActive(index)}
                        className={
                          "palette-row" +
                          (row.destructive ? " destructive" : "") +
                          (index === activeIndex ? " active" : "")
                        }
                      >
                        <span className="palette-row-label">{row.label}</span>
                        {row.hint && (
                          <span className="palette-row-hint">{row.hint}</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ),
          )}
          {emptySentence && <p className="palette-empty">{emptySentence}</p>}
        </div>
        <p className="palette-footer">↑↓ move · Enter run · Esc close</p>
      </DialogContent>
    </Dialog>
  );
}
