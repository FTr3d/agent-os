import {
  Bot,
  Columns3,
  FileText,
  FolderKanban,
  Inbox,
  LogOut,
  MessageSquare,
  Moon,
  PanelLeft,
  Play,
  Sun,
} from "lucide-react";

import { isDemo } from "../api";
import { registerNotesRailHost, type Surface } from "../navigation";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";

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

const surfaces = Object.keys(surfaceIcons) as Surface[];

/**
 * The shell's icon rail: one icon per surface, labelled by tooltip. The file
 * explorer sits beside it (Explorer below) so the tree is shared by every
 * surface; workspace utilities live in the topbar menu.
 */
export function Sidebar({
  active,
  onNavigate,
  light,
  toggleTheme,
  authRequired = false,
  authenticated = false,
  onSignOut,
  explorerOpen,
  onToggleExplorer,
}: {
  active: Surface;
  onNavigate: (s: Surface) => void;
  light: boolean;
  toggleTheme: () => void;
  authRequired?: boolean;
  authenticated?: boolean;
  onSignOut?: () => void;
  explorerOpen: boolean;
  onToggleExplorer: () => void;
}) {
  return (
    <aside className="sidebar">
      <span className="rail-brand" aria-hidden="true">
        a<span>o</span>
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="rail-item rail-item--toggle"
        aria-label={explorerOpen ? "Hide file sidebar" : "Show file sidebar"}
        aria-pressed={explorerOpen}
        title={explorerOpen ? "Hide file sidebar" : "Show file sidebar"}
        onClick={onToggleExplorer}
      >
        <span className="nav-symbol" aria-hidden="true">
          <PanelLeft />
        </span>
      </Button>
      <nav aria-label="Main navigation">
        {surfaces.map((surface) => {
          const Icon = surfaceIcons[surface];
          return (
            <Button
              key={surface}
              type="button"
              variant="ghost"
              size="sm"
              aria-label={surface}
              title={surface}
              aria-current={active === surface ? "page" : undefined}
              className={cn("rail-item", active === surface && "active")}
              onClick={() => onNavigate(surface)}
            >
              <span className="nav-symbol" aria-hidden="true">
                <Icon />
              </span>
            </Button>
          );
        })}
      </nav>
      <div className="rail-bottom">
        <span
          className="rail-status"
          title={
            isDemo
              ? "Demo workspace — browser storage"
              : "Hermes disconnected — no remote execution"
          }
        >
          <span className="status-dot warning" aria-hidden="true" />
          <span className="sr-only">Hermes disconnected</span>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="rail-item"
          aria-label={light ? "Dark appearance" : "Light appearance"}
          title={light ? "Dark appearance" : "Light appearance"}
          onClick={toggleTheme}
        >
          <span className="nav-symbol" aria-hidden="true">
            {light ? <Moon /> : <Sun />}
          </span>
        </Button>
        {authRequired && authenticated && onSignOut && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="rail-item"
            aria-label="Sign out"
            title="Sign out"
            onClick={onSignOut}
          >
            <span className="nav-symbol" aria-hidden="true">
              <LogOut />
            </span>
          </Button>
        )}
      </div>
    </aside>
  );
}

/**
 * The file explorer column. Notes portals its tree in here (navigation.ts
 * rail host), so one tree state serves every surface and survives switching.
 */
export function Explorer({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}) {
  return (
    // Stays in the grid when closed (a zero-width column) so the canvas never
    // shifts a column; `inert` keeps its contents out of focus and the a11y tree.
    <div className="explorer" data-open={open} inert={!open}>
      <button
        type="button"
        className="explorer-collapse"
        aria-label="Hide file sidebar"
        title="Hide file sidebar"
        onClick={onToggle}
      >
        «
      </button>
      <div className="notes-rail x-workspace" ref={registerNotesRailHost} />
    </div>
  );
}
