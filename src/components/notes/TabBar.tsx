import { useEffect, useRef, useState } from "react";
import type { Pane, PaneSplitDir } from "./paneState";

/**
 * Per-pane tab bar (Task 16): one tab per pane holding its open note, click
 * to focus the pane, a close control per tab (the pane closes; the last pane
 * is never closed — `closePane` refuses it), a `+` at the row's end creating
 * an auto-named note in this tab, and a context menu on the bar offering
 * Split right / Split down.
 *
 * The close control lives INSIDE the tab body — a native button nested in a
 * `div[role=tab]` (a button may not contain interactive content, so the tab
 * itself is no longer a button) — and is not rendered until the tab is
 * hovered or holds focus (`:hover` / `:focus-within` semantics), so keyboard
 * users tab into the tab, then into the close control. Its click stops
 * propagation, so closing a tab never also activates it.
 *
 * The bar only appears once the workspace is split — a single pane renders
 * exactly the untabbed editor chrome, so there is no visible change until
 * the first split (the split menu is reachable from the editor pane's own
 * context menu in that state) — and on every open document, split or not
 * (`renderPaneLayout` decides).
 *
 * `SplitMenu` is the shared popup so the single-pane case and every tab bar
 * offer exactly the same menu.
 */

/** Pane chrome (tabs, split menu, pane layout) — token-only styles. */
export const paneChromeStyles = `
  .pane-tab-bar {
    display: flex;
    align-items: center;
    gap: 2px;
    min-height: 30px;
    padding: 4px 6px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    overflow: hidden;
  }
  .pane-tab {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    max-width: 180px;
    padding: 3px 8px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.4;
    cursor: pointer;
    white-space: nowrap;
  }
  .pane-tab:hover {
    background: var(--hover);
    color: var(--text);
  }
  .pane-tab:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }
  .pane-tab--active {
    background: var(--selected);
    border-color: var(--border);
    color: var(--text);
  }
  .pane-tab-label {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pane-tab-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    width: 18px;
    height: 18px;
    margin-left: 2px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    line-height: 1;
    cursor: pointer;
  }
  .pane-tab-close:hover {
    background: var(--hover);
    color: var(--text);
  }
  /* The row's "+": after the last tab, never inside one — it does not wrap
     and it never pushes a tab off-screen (tabs shrink, then the bar clips
     exactly as before; the + itself is unshrinkable). */
  .pane-tab-new {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    width: 22px;
    height: 22px;
    margin-left: 2px;
    padding: 0;
    border: 1px solid var(--border-soft);
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
  }
  .pane-tab-new:hover,
  .pane-tab-new:focus-visible {
    background: var(--hover);
    color: var(--text);
    outline: none;
  }
  .pane-split-menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
  }
  .pane-split-menu {
    position: fixed;
    z-index: 41;
    display: grid;
    min-width: 130px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--raised);
  }
  .pane-split-menu button {
    padding: 6px 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text);
    font-size: 12px;
    line-height: 1.4;
    text-align: left;
    cursor: pointer;
  }
  .pane-split-menu button:hover,
  .pane-split-menu button:focus-visible {
    background: var(--hover);
    outline: none;
  }
  /* Leaves keep the editor pane's column flow: the tab row and the document
     chrome hold their own height, and the editor/preview body stretches over
     the rest — an open note fills the leaf below the tab row. Leaves inside a
     split scroll on their own (no visible chrome change until split). */
  .pane-leaf {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }
  .pane-split {
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }
  .pane-split[data-dir="right"] {
    flex-direction: row;
  }
  .pane-split[data-dir="down"] {
    flex-direction: column;
  }
  .pane-split > .pane-leaf,
  .pane-split > .pane-split {
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
  }
  .pane-split > .pane-leaf {
    overflow: auto;
  }
  .pane-split[data-dir="right"] > * + * {
    border-left: 1px solid var(--border);
  }
  .pane-split[data-dir="down"] > * + * {
    border-top: 1px solid var(--border);
  }
  .pane-secondary-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 14px;
    border-bottom: 1px solid var(--border);
  }
  .pane-secondary-head h3 {
    margin: 0;
    font-size: 13px;
    overflow-wrap: anywhere;
  }
  .pane-secondary-body {
    padding: 14px;
    min-width: 0;
  }
`;

function paneBasename(path: string | null): string {
  if (!path) return "Empty";
  return path.split("/").pop() ?? path;
}

export type SplitMenuProps = {
  /** Viewport coordinates for the menu's top-left corner. */
  x: number;
  y: number;
  onSplit: (dir: PaneSplitDir) => void;
  onClose: () => void;
};

/** The shared Split right / Split down context menu. */
export function SplitMenu({ x, y, onSplit, onClose }: SplitMenuProps) {
  const firstRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <>
      <style>{paneChromeStyles}</style>
      <div
        className="pane-split-menu-backdrop"
        onMouseDown={onClose}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
      />
      <div
        className="pane-split-menu"
        role="menu"
        aria-label="Split pane"
        style={{ left: `${x}px`, top: `${y}px` }}
      >
        <button
          ref={firstRef}
          type="button"
          role="menuitem"
          onClick={() => {
            onSplit("right");
            onClose();
          }}
        >
          Split right
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onSplit("down");
            onClose();
          }}
        >
          Split down
        </button>
      </div>
    </>
  );
}

/**
 * One tab: the note's name, click to focus the pane, and a hover/focus-only
 * close control inside the tab body. The tab is a `div[role=tab]` because a
 * native button may not contain the nested close button.
 */
function PaneTab({
  pane,
  active,
  onActivate,
  onClose,
}: {
  pane: Pick<Pane, "id" | "path">;
  active: boolean;
  onActivate: () => void;
  onClose: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const tabRef = useRef<HTMLDivElement | null>(null);
  // `:focus-within`, tracked natively: focus moves into/out of the tab (or
  // its close control) reveal/hide the control, exactly like the CSS
  // pseudo-class would, but without depending on synthetic event plumbing.
  useEffect(() => {
    const tab = tabRef.current;
    if (!tab) return;
    const focusIn = () => setFocusWithin(true);
    const focusOut = (event: FocusEvent) => {
      if (!tab.contains(event.relatedTarget as Node | null)) {
        setFocusWithin(false);
      }
    };
    // Browsers fire both pairs (focus+focusin, blur+focusout) in sequence;
    // listening to both is idempotent and keeps either path authoritative.
    tab.addEventListener("focus", focusIn);
    tab.addEventListener("focusin", focusIn);
    tab.addEventListener("blur", focusOut);
    tab.addEventListener("focusout", focusOut);
    return () => {
      tab.removeEventListener("focus", focusIn);
      tab.removeEventListener("focusin", focusIn);
      tab.removeEventListener("blur", focusOut);
      tab.removeEventListener("focusout", focusOut);
    };
  }, []);
  const label = paneBasename(pane.path);
  return (
    <div
      ref={tabRef}
      role="tab"
      tabIndex={0}
      aria-selected={active}
      /* The name is pinned to the label so the nested close control's own
         name ("Close <path>") can never leak into the tab's. */
      aria-label={label}
      className={"pane-tab" + (active ? " pane-tab--active" : "")}
      title={pane.path ?? "Empty pane"}
      onClick={onActivate}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onActivate();
        }
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <span className="pane-tab-label">{label}</span>
      {hovered || focusWithin ? (
        <button
          type="button"
          className="pane-tab-close"
          aria-label={pane.path ? `Close ${pane.path}` : "Close empty pane"}
          title="Close pane"
          onClick={(event) => {
            // Closing never also activates the tab.
            event.stopPropagation();
            onClose();
          }}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

export type TabBarProps = {
  /** The pane whose tabs these are. */
  pane: Pick<Pane, "id" | "path">;
  /** True when this pane is the focused one. */
  active: boolean;
  /** Clicking the tab focuses the pane. */
  onActivate: () => void;
  /** The tab's close button closes the pane. */
  onClose: () => void;
  /** The context menu splits this pane in the chosen direction. */
  onSplit: (dir: PaneSplitDir) => void;
  /** The row's `+` creates an auto-named note that lands in this tab. */
  onNewNote: () => void;
};

export default function TabBar({
  pane,
  active,
  onActivate,
  onClose,
  onSplit,
  onNewNote,
}: TabBarProps) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div
      className="pane-tab-bar"
      role="tablist"
      aria-label="Note tabs"
      onContextMenu={(event) => {
        // The tab owns its split menu: never let the event bubble into the
        // pane's own context-menu handler (which would open a second menu).
        event.preventDefault();
        event.stopPropagation();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <style>{paneChromeStyles}</style>
      <PaneTab pane={pane} active={active} onActivate={onActivate} onClose={onClose} />
      {/* The "+" sits after the last tab, not inside one. */}
      <button
        type="button"
        className="pane-tab-new"
        aria-label="New tab"
        title="New tab"
        onClick={onNewNote}
      >
        +
      </button>
      {menu && (
        <SplitMenu
          x={menu.x}
          y={menu.y}
          onSplit={onSplit}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
