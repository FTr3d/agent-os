import { useEffect, useRef, useState } from "react";
import type { Pane, PaneSplitDir } from "./paneState";

/**
 * Per-pane tab bar (Task 16): one tab per pane holding its open note, click
 * to focus the pane, a close button per tab (the pane closes; the last pane
 * is never closed — `closePane` refuses it), and a context menu on the bar
 * offering Split right / Split down.
 *
 * The bar only appears once the workspace is split — a single pane renders
 * exactly the untabbed editor chrome, so there is no visible change until
 * the first split (the split menu is reachable from the editor pane's own
 * context menu in that state).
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
};

export default function TabBar({
  pane,
  active,
  onActivate,
  onClose,
  onSplit,
}: TabBarProps) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const label = paneBasename(pane.path);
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
      <button
        type="button"
        role="tab"
        aria-selected={active}
        className={"pane-tab" + (active ? " pane-tab--active" : "")}
        title={pane.path ?? "Empty pane"}
        onClick={onActivate}
      >
        <span className="pane-tab-label">{label}</span>
      </button>
      <button
        type="button"
        className="pane-tab-close"
        aria-label={`Close ${label}`}
        title="Close pane"
        onClick={onClose}
      >
        ×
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
