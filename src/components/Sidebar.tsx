import {
  Bot,
  CalendarDays,
  Columns3,
  FileText,
  FolderKanban,
  Inbox,
  ListChecks,
  LogOut,
  MessageSquare,
  Moon,
  Play,
  Sun,
} from "lucide-react";

import { isDemo } from "../api";
import type { ShellUtility, Surface } from "../navigation";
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

const connectionIcons = [CalendarDays, ListChecks];

export function Sidebar({
  active,
  onNavigate,
  light,
  toggleTheme,
  authRequired = false,
  authenticated = false,
  onSignOut,
  onOpenUtility,
  utilities = [],
}: {
  active: Surface;
  onNavigate: (s: Surface) => void;
  light: boolean;
  toggleTheme: () => void;
  authRequired?: boolean;
  authenticated?: boolean;
  onSignOut?: () => void;
  onOpenUtility: (utility: ShellUtility, returnFocus?: HTMLElement) => void;
  utilities?: readonly ShellUtility[];
}) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark">
          a<span>o</span>
        </span>
        <div>
          Agent OS<small>PERSONAL WORKSPACE</small>
        </div>
      </div>
      <div className="workspace-label">
        <span className="workspace-dot" />{" "}
        {isDemo ? "Sample workspace" : "Local workspace"}{" "}
        <span className="local-badge">{isDemo ? "DEMO" : "DEV"}</span>
      </div>
      <nav aria-label="Main navigation">
        <p className="nav-section">WORKSPACE</p>
        {(
          [
            "Today",
            "Notes",
            "Review",
            "Projects",
            "Kanban",
            "Work",
          ] as Surface[]
        ).map((surface) => {
          const Icon = surfaceIcons[surface];
          return (
            <Button
              key={surface}
              type="button"
              variant="ghost"
              size="sm"
              aria-current={active === surface ? "page" : undefined}
              className={cn(
                "nav-item h-auto w-full justify-start gap-3 px-3 py-2 text-[13px] max-[760px]:w-auto max-[760px]:justify-center max-[760px]:text-[11px]",
                active === surface && "active",
              )}
              onClick={() => onNavigate(surface)}
            >
              <span className="nav-symbol" aria-hidden="true">
                <Icon />
              </span>
              {surface}
            </Button>
          );
        })}
        <p className="nav-section secondary-label">AGENTS</p>
        {(["Chat", "Agents"] as Surface[]).map((surface) => {
          const Icon = surfaceIcons[surface];
          return (
            <Button
              key={surface}
              type="button"
              variant="ghost"
              size="sm"
              aria-current={active === surface ? "page" : undefined}
              className={cn(
                "nav-item h-auto w-full justify-start gap-3 px-3 py-2 text-[13px] max-[760px]:w-auto max-[760px]:justify-center max-[760px]:text-[11px]",
                active === surface && "active",
              )}
              onClick={() => onNavigate(surface)}
            >
              <span className="nav-symbol" aria-hidden="true">
                <Icon />
              </span>
              {surface}
            </Button>
          );
        })}
        <p className="nav-section secondary-label">CONNECTIONS</p>
        {["Calendar", "Jobs"].map((label, index) => {
          const Icon = connectionIcons[index];
          return (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="nav-item h-auto w-full justify-start gap-3 px-3 py-2 text-[13px] max-[760px]:hidden"
              key={label}
              disabled
              title="Coming soon — integration not connected"
            >
              <span className="nav-symbol" aria-hidden="true">
                <Icon />
              </span>
              {label}
              <small>Soon</small>
            </Button>
          );
        })}
      </nav>
      <div className="sidebar-bottom">
        <div className="connection">
          <span className="status-dot warning" />
          Hermes disconnected
        </div>
        <p>No remote execution connected.</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="theme-button h-auto justify-start gap-2 px-3 text-[11px]"
          onClick={toggleTheme}
        >
          {light ? (
            <Moon aria-hidden="true" size={14} />
          ) : (
            <Sun aria-hidden="true" size={14} />
          )}
          {light ? "Dark appearance" : "Light appearance"}
        </Button>
        {utilities.length > 0 && (
          <div className="utility-slot" aria-label="Workspace utilities">
            {utilities.map((utility) => (
              <Button
                key={utility.id}
                type="button"
                variant="ghost"
                size="sm"
                className="utility-button h-auto justify-start gap-2 px-3 text-[11px]"
                disabled={
                  utility.status === "planned" ||
                  (!utility.render && !utility.run)
                }
                onClick={(event) => {
                  if (utility.render) {
                    onOpenUtility(utility, event.currentTarget);
                  } else {
                    utility.run?.();
                  }
                }}
                title={utility.description}
              >
                {utility.label}
                {utility.status === "planned" ||
                (!utility.render && !utility.run) ? (
                  <small>Soon</small>
                ) : null}
              </Button>
            ))}
          </div>
        )}
        {authRequired && authenticated && onSignOut && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="signout-button h-auto justify-start gap-2 px-3 text-[11px]"
            onClick={onSignOut}
          >
            <LogOut aria-hidden="true" size={14} />
            Sign out
          </Button>
        )}
        <div className="identity">
          <span>LO</span>
          <div>
            {isDemo ? "Demo visitor" : "Local operator"}
            <small>
              {isDemo
                ? "Browser only · not authenticated"
                : authRequired
                  ? authenticated
                    ? "Single-user · signed session"
                    : "Single-user · sign-in required"
                  : "No authentication · loopback only"}
            </small>
          </div>
        </div>
      </div>
    </aside>
  );
}
