import { SURFACES, type Surface } from "./navigation";

/**
 * One window-level keydown registry for the shell. The rail is icons only, so
 * the keyboard is how the app stays fast:
 *
 * - `g` then `1`-`3` navigates to the surfaces in SURFACES order, inside a
 *   1200ms window. Any other key, a bare modifier, or the timeout cancels the
 *   chord.
 * - `?` toggles the shortcut sheet.
 * - `j`/`k` move focus to the next/previous focusable row in the current list
 *   (role-based: `[role="row"], li, article, [data-row]`), wrapping at the
 *   ends.
 * - `Escape` closes the sheet.
 *
 * Everything is suppressed while focus sits in an input, textarea, select or
 * contenteditable, and ctrl/meta/alt combos are ignored entirely so browser
 * and OS shortcuts keep working. ⌘1-⌘9 are deliberately never bound — those
 * belong to browser tabs. While a dialog owns focus, only Escape passes
 * through; chords must not drive surfaces from behind an overlay.
 */

/** How long a pending `g` chord stays armed, in milliseconds. */
export const CHORD_WINDOW_MS = 1200;

const ROW_SELECTOR = '[role="row"], li, article, [data-row]';
/** Containers that own a set of rows; j/k traversal never leaves one. */
const LIST_SELECTOR =
  '[role="list"], [role="tree"], [role="table"], [role="listbox"], [data-list], ul, ol, tbody';
const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");
const MODIFIER_KEYS = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "CapsLock",
  "NumLock",
  "ScrollLock",
]);

/** Handlers are read at event time, so App can pass a stable ref object and
 * keep closures over fresh React state without reinstalling the listener. */
export type KeyboardHandlers = {
  navigate: (surface: Surface) => void;
  /** Toggle the shortcut sheet (`?`). */
  openSheet: () => void;
  /** Close the shortcut sheet (`Escape`). */
  closeSheet: () => void;
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

/** First focusable element of a row: the row itself or its first control. */
function focusableIn(row: HTMLElement): HTMLElement | null {
  if (row.matches(FOCUSABLE_SELECTOR)) return row;
  return row.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
}

// jsdom cannot report visibility, so reachability is approximated by the
// hidden/inert markers the shell actually uses; in a real browser focus() on
// an invisible element is a no-op, refining this for free.
function rowsUnder(scope: ParentNode): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>(ROW_SELECTOR)).filter(
    (row) =>
      !row.closest("[inert], [hidden], [role='dialog']") &&
      focusableIn(row) !== null,
  );
}

/** Nearest ancestor that owns a set of rows: a list container if one wraps
 * the row, otherwise the closest element holding more than this row. */
function listScopeFor(row: HTMLElement | null): ParentNode {
  let node = row?.parentElement ?? null;
  while (node && node !== document.body) {
    if (node.matches(LIST_SELECTOR)) return node;
    if (node.querySelectorAll(ROW_SELECTOR).length > 1) return node;
    node = node.parentElement;
  }
  return document;
}

export function installKeyboard(handlers: KeyboardHandlers): () => void {
  let chordArmed = false;
  let chordTimer: number | undefined;

  const cancelChord = () => {
    chordArmed = false;
    if (chordTimer !== undefined) {
      window.clearTimeout(chordTimer);
      chordTimer = undefined;
    }
  };

  function moveListFocus(direction: 1 | -1) {
    const active = document.activeElement;
    const currentRow =
      active instanceof HTMLElement
        ? active.closest<HTMLElement>(ROW_SELECTOR)
        : null;
    // Traversal stays inside the list owning the focused row: wrapping must
    // not jump from the end of one list into a different one. With no focused
    // row, the first/last reachable row on the page wins.
    const rows = rowsUnder(listScopeFor(currentRow));
    if (rows.length === 0) return;
    const index = currentRow ? rows.indexOf(currentRow) : -1;
    const next =
      index === -1
        ? direction === 1
          ? 0
          : rows.length - 1
        : (index + direction + rows.length) % rows.length;
    const target = focusableIn(rows[next]);
    if (!target) return;
    target.focus();
    rows[next].scrollIntoView?.({ block: "nearest" });
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target;
    const typing = isTypingTarget(target);
    const withModifier = event.ctrlKey || event.metaKey || event.altKey;
    const inDialog =
      target instanceof HTMLElement && !!target.closest("[role='dialog']");

    // A suppressed event or a bare modifier cancels a pending chord without
    // executing anything: typing "g 2" into a note must not navigate on `2`,
    // and an OS chord struck mid-chord must not leave it armed.
    if (
      chordArmed &&
      (typing || withModifier || MODIFIER_KEYS.has(event.key))
    ) {
      cancelChord();
    }

    if (typing || withModifier) return;
    // Inside a dialog only Escape passes through — except that `?` keeps
    // working while the shortcut sheet itself is the open dialog, so it can
    // close what it opened.
    const sheetDialog = inDialog && !!target.closest("[data-shortcut-sheet]");
    if (
      inDialog &&
      event.key !== "Escape" &&
      !(sheetDialog && event.key === "?")
    ) {
      return;
    }

    if (event.key === "Escape") {
      cancelChord();
      handlers.closeSheet();
      return;
    }

    if (chordArmed) {
      cancelChord();
      // Digits 1..N select SURFACES in order; anything else only cancels.
      if (/^[1-9]$/.test(event.key)) {
        const index = Number(event.key) - 1;
        if (index < SURFACES.length) handlers.navigate(SURFACES[index]);
      }
      return;
    }

    if (event.key === "g") {
      chordArmed = true;
      chordTimer = window.setTimeout(cancelChord, CHORD_WINDOW_MS);
      return;
    }
    if (MODIFIER_KEYS.has(event.key)) return;
    if (event.key === "?") {
      handlers.openSheet();
      return;
    }
    if (event.key === "j") {
      moveListFocus(1);
      return;
    }
    if (event.key === "k") moveListFocus(-1);
  };

  window.addEventListener("keydown", onKeyDown);
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    cancelChord();
  };
}
