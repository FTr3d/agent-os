import {
  Bot,
  Columns3,
  FileText,
  FolderKanban,
  Inbox,
  MessageSquare,
  Play,
  Sun,
} from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";

import { isDemo } from "../api";
import { SURFACES, type Surface } from "../navigation";
import { usePrefersReducedMotion } from "./ui/surface-transition";

export type { Surface } from "../navigation";

const surfaceIcons = {
  Today: Sun,
  Notes: FileText,
  Review: Inbox,
  Projects: FolderKanban,
  Kanban: Columns3,
  Work: Play,
  Chat: MessageSquare,
  Agents: Bot,
} as const;

/**
 * The 58px icon strip. Six surfaces as icon-only buttons (accessible name =
 * the surface name), the workspace utilities trigger at the bottom (the
 * existing WorkspaceMenu, opened through a button labelled "Utilities") and
 * the connection dot. The active indicator is a motion layout animation
 * shared by every destination; reduced motion collapses it to an instant
 * swap.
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
        {/* Visible on every surface so a sample-data build is never mistaken for
            the real workspace. Removed with demo mode in Task 14. */}
        {isDemo && (
          <span
            title="Demo · browser-only sample data"
            style={{
              fontSize: "11px",
              letterSpacing: "0.08em",
              fontWeight: 600,
              color: "var(--amber)",
              background: "var(--amber-soft)",
              borderRadius: "4px",
              padding: "2px 6px",
              marginBottom: "4px",
            }}
          >
            DEMO
          </span>
        )}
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
