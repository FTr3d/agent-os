/**
 * Note open history — the back/forward stack behind `Ctrl/Cmd+[` / `Ctrl/Cmd+]`.
 *
 * The stack records note view changes the Notes surface performs (tree opens,
 * resolved link clicks, backlinks, search hits, external openNote requests,
 * daily note, create-on-link landings). A click on an unresolved path records
 * nothing: it opens the create flow and never navigates. History moves
 * themselves (`noteNavBack` / `noteNavForward`) are handed back as
 * `fromNavHistory` opens so re-opening a target never records a new entry.
 *
 * Pure and DOM-free apart from the two small DOM helpers at the bottom, so the
 * stack semantics and the key bindings are unit-testable without a component.
 */

export type NoteNavHistory = {
  entries: readonly string[];
  /** Index of the current entry; -1 when the stack is empty. */
  index: number;
};

export const NOTE_NAV_HISTORY_LIMIT = 100;

export function emptyNoteNavHistory(): NoteNavHistory {
  return { entries: [], index: -1 };
}

/**
 * Record a note view change. Re-opening the entry already current is a no-op;
 * any open after a Back truncates the forward tail (browser semantics); the
 * stack is bounded by dropping the oldest entries.
 */
export function recordNoteOpen(
  history: NoteNavHistory,
  path: string,
): NoteNavHistory {
  if (!path) return history;
  if (history.entries[history.index] === path) return history;
  const entries = [...history.entries.slice(0, history.index + 1), path];
  const dropped = Math.max(0, entries.length - NOTE_NAV_HISTORY_LIMIT);
  return {
    entries: entries.slice(dropped),
    index: entries.length - dropped - 1,
  };
}

export function noteNavBack(
  history: NoteNavHistory,
): { history: NoteNavHistory; path: string } | null {
  if (history.index <= 0 || history.index >= history.entries.length) {
    return null;
  }
  const index = history.index - 1;
  return {
    history: { entries: history.entries, index },
    path: history.entries[index],
  };
}

export function noteNavForward(
  history: NoteNavHistory,
): { history: NoteNavHistory; path: string } | null {
  if (history.index < 0 || history.index + 1 >= history.entries.length) {
    return null;
  }
  const index = history.index + 1;
  return {
    history: { entries: history.entries, index },
    path: history.entries[index],
  };
}

export type NoteNavKey = "back" | "forward";

/**
 * `Ctrl/Cmd+[` is Back and `Ctrl/Cmd+]` is Forward. Alt or Shift chords are
 * left to the browser/other owners, as are the bare keys.
 */
export function noteNavDirection(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): NoteNavKey | null {
  if (event.altKey || event.shiftKey) return null;
  if (!event.ctrlKey && !event.metaKey) return null;
  if (event.key === "[") return "back";
  if (event.key === "]") return "forward";
  return null;
}

/**
 * Window-level keybinding owner, in the CAPTURE phase: the Notes navigation
 * chord must be consumed before any editor keymap sees it (CodeMirror's
 * default keymap claims `Mod-[` / `Mod-]` as outdent/indent), so an event
 * originating from `.cm-content` navigates without editing. `enabled` gates
 * the binding (the Notes surface may be mounted but hidden behind another
 * surface); the returned function removes the listener.
 */
export function installNoteNavKeys(options: {
  onBack: () => void;
  onForward: () => void;
  enabled?: () => boolean;
}): () => void {
  const handler = (event: KeyboardEvent) => {
    const direction = noteNavDirection(event);
    if (!direction) return;
    if (options.enabled && !options.enabled()) return;
    event.preventDefault();
    event.stopPropagation();
    (direction === "back" ? options.onBack : options.onForward)();
  };
  window.addEventListener("keydown", handler, true);
  return () => window.removeEventListener("keydown", handler, true);
}
