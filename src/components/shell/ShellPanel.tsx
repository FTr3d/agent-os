import { ChevronLeft, ChevronRight } from "lucide-react";
import { usePrefersReducedMotion } from "../ui/surface-transition";
import {
  registerNotesRailHost,
  registerNotesTabsHost,
} from "../../app/navigation";

/** How long the panel's opacity (and the shell's grid track) animate, in ms. */
export const PANEL_TRANSITION_MS = 160;

/**
 * The 260px panel scaffold. It is a host, not a view: the Notes surface
 * portals its file rail into `registerNotesRailHost`, and its view tabs
 * (Notes | Archive | Sessions) into the header slot `registerNotesTabsHost`,
 * so the panel never owns a second list or a second switch. The header keeps
 * the tabs beside the collapse control.
 *
 * Collapse: the shell owns the pinned open/closed state and passes it down. A
 * collapsed panel is NOT unmounted — it is made `inert` at zero width with
 * opacity 0, so the rail's data, scroll and expansion survive and expanding
 * never refetches. Below 1100px the shell may additionally show the panel as a
 * transient overlay ("peeking") without changing the stored preference;
 * hovering the panel keeps that overlay alive.
 */
export function ShellPanel({
  open = true,
  peeking = false,
  onToggle = () => {},
  onPeekEnter,
  onPeekLeave,
}: {
  /** Pinned (persisted) panel state. Defaults to open for standalone use. */
  open?: boolean;
  /** Transient <1100px overlay; shown regardless of `open`. */
  peeking?: boolean;
  onToggle?: () => void;
  /** Hovering the peeked panel cancels the pending peek hide. */
  onPeekEnter?: () => void;
  /** Leaving the peeked panel schedules the 300ms peek hide. */
  onPeekLeave?: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  const shown = open || peeking;

  return (
    <aside
      id="shell-panel"
      className={"shell-panel" + (peeking ? " panel-peeking" : "")}
      data-open={open ? "true" : "false"}
      aria-label="Workspace panel"
      data-collapsed={shown ? undefined : "true"}
      inert={shown ? undefined : true}
      style={{
        opacity: shown ? 1 : 0,
        transition: reduced
          ? "none"
          : `opacity ${PANEL_TRANSITION_MS}ms var(--ease-out)`,
      }}
      onMouseEnter={peeking ? onPeekEnter : undefined}
      onMouseLeave={peeking ? onPeekLeave : undefined}
    >
      <header className="panel-header">
        {/* The Notes surface portals its tab row AND its glyph actions here
            (one header row: tabs left, search + create right). The button
            after them keeps the exact aria contract the collapse tests
            depend on. */}
        <div className="panel-tabs" ref={registerNotesTabsHost} />
        <button
          type="button"
          className="panel-collapse"
          aria-label={open ? "Collapse panel" : "Expand panel"}
          title={open ? "Collapse panel" : "Expand panel"}
          aria-expanded={open}
          aria-controls="shell-panel"
          onClick={onToggle}
        >
          {open ? (
            <ChevronLeft aria-hidden="true" />
          ) : (
            <ChevronRight aria-hidden="true" />
          )}
        </button>
      </header>
      <div
        className="panel-body notes-rail"
        data-testid="panel-body"
        /* The Notes surface portals its own rail into this host, so the panel
           never renders a second tree (registerNotesRailHost contract). */
        ref={registerNotesRailHost}
      />
    </aside>
  );
}

/** Kept for callers that imported the old view type. */
export type PanelView = "Files";
