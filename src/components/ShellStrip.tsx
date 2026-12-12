import {
  Columns3,
  FileText,
  FolderKanban,
  MessageSquare,
} from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";

import { isDemo } from "../api";
import { SURFACES, type Surface } from "../navigation";
import { usePrefersReducedMotion } from "./ui/surface-transition";

export type { Surface } from "../navigation";

const surfaceIcons = {
  Notes: FileText,
  Projects: FolderKanban,
  Kanban: Columns3,
  Chat: MessageSquare,
} as const;

/**
 * The 58px icon strip. Four pages as icon-only launches: each icon opens or
 * focuses that surface's home page as a tab (`openOrFocus` — pressing the
 * same icon twice focuses the page it already opened), the page becomes the
 * visible content, and the icon marked with the active pill is the ACTIVE
 * TAB's surface. The workspace utilities trigger at the bottom (the existing
 * WorkspaceMenu, opened through a button labelled "Utilities") and the
 * connection dot. The active indicator is a motion layout animation shared
 * by every destination; reduced motion collapses it to an instant swap.
 */
export function ShellStrip({
  active,
  onNavigate,
  menu,
}: {
  active: Surface;
  onNavigate: (s: Surface) => void;
  /** Shell utilities trigger, rendered at the bottom of the strip. */
  menu?: ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  // Build mode is not connection state: nothing connects to an agent yet, so
  // the dot stays amber regardless of how the app was built.
  const connected = false;
  const connectionLabel = isDemo
    ? "Demo workspace · no agent connection."
    : "Local workspace · no agent connection.";
  return (
    <aside className="shell-strip">
      <nav aria-label="Main navigation">
        {SURFACES.map((surface) => {
          const Icon = surfaceIcons[surface];
          return (
            <button
              key={surface}
              type="button"
              className={
                active === surface ? "strip-item active" : "strip-item"
              }
              aria-label={surface}
              title={surface}
              aria-current={active === surface ? "page" : undefined}
              onClick={() => onNavigate(surface)}
            >
              {active === surface && (
                <motion.span
                  layoutId="nav-active-pill"
                  className="strip-active"
                  aria-hidden="true"
                  transition={
                    reduced
                      ? { duration: 0 }
                      : { duration: 0.24, ease: [0.16, 1, 0.3, 1] }
                  }
                />
              )}
              <span className="strip-symbol" aria-hidden="true">
                <Icon />
              </span>
            </button>
          );
        })}
      </nav>
      <div className="strip-bottom">
        {menu}
        <span
          className={connected ? "status-dot" : "status-dot warning"}
          role="img"
          aria-label={connectionLabel}
          title={connectionLabel}
        />
      </div>
    </aside>
  );
}
