import { useEffect, useRef, useState, type ReactNode } from "react";
import { Menu, Moon, Sun } from "lucide-react";

import { isDemo } from "@/client/api";
import type { ShellUtility } from "@/app/navigation";
import { SessionsList } from "../chat/SessionsList";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function WorkspaceMenu({
  light,
  toggleTheme,
  authRequired,
  authenticated,
  onSignOut,
  onOpenUtility,
  available,
  utilities,
  triggerLabel = "Workspace menu",
  triggerClassName = "menu-trigger hidden max-[760px]:inline-flex",
  triggerIcon,
}: {
  light: boolean;
  toggleTheme: () => void;
  authRequired: boolean;
  authenticated: boolean;
  onSignOut: () => void;
  onOpenUtility: (utility: ShellUtility, returnFocus?: HTMLElement) => void;
  available: boolean;
  utilities: readonly ShellUtility[];
  /** Accessible name/title of the trigger; the strip uses "Utilities". */
  triggerLabel?: string;
  triggerClassName?: string;
  triggerIcon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!available) {
      setOpen(false);
      // A panel opened from the menu must not survive auth loss either; the
      // shared utility dialog closes itself under the same condition.
      setAgentsOpen(false);
    }
  }, [available]);

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={triggerClassName}
            aria-label={triggerLabel}
            title={triggerLabel}
            ref={triggerRef}
          >
            {triggerIcon ?? <Menu aria-hidden="true" />}
          </Button>
        </DialogTrigger>
        <DialogContent
          showCloseButton={false}
          className="workspace-menu w-[260px] max-w-[260px] p-3"
          onCloseAutoFocus={(event) => {
            if (!available) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>Workspace menu</DialogTitle>
            <DialogDescription>
              Appearance, session and workspace utilities.
            </DialogDescription>
          </DialogHeader>

          <section className="menu-section" aria-labelledby="menu-appearance">
            <p className="micro" id="menu-appearance">
              APPEARANCE
            </p>
            <Button
              type="button"
              variant="ghost"
              className="h-8 justify-start px-2 text-[12.5px] font-normal"
              onClick={toggleTheme}
            >
              {light ? (
                <Moon aria-hidden="true" size={14} />
              ) : (
                <Sun aria-hidden="true" size={14} />
              )}
              {light ? "Dark appearance" : "Light appearance"}
            </Button>
          </section>

          <section className="menu-section" aria-labelledby="menu-session">
            <p className="micro" id="menu-session">
              SESSION
            </p>
            {authRequired && authenticated ? (
              <Button
                type="button"
                variant="ghost"
                className="h-8 justify-start px-2 text-[12.5px] font-normal"
                onClick={onSignOut}
              >
                Sign out
              </Button>
            ) : (
              <p className="menu-note">
                {authRequired
                  ? "Sign in to continue on this host."
                  : isDemo
                    ? "Demo visitor · no account session."
                    : "No authentication · loopback only."}
              </p>
            )}
          </section>

          <section className="menu-section" aria-labelledby="menu-utilities">
            <p className="micro" id="menu-utilities">
              UTILITIES
            </p>
            <Button
              type="button"
              variant="ghost"
              className="utility-button h-8 justify-start px-2 text-[12.5px] font-normal"
              onClick={() => {
                setOpen(false);
                setAgentsOpen(true);
              }}
            >
              Agents
            </Button>
            {utilities.length === 0 ? (
              <p className="menu-note">
                Permissions, history and repository tools appear here when their
                surface is available.
              </p>
            ) : (
              <div className="utility-list">
                {utilities.map((utility) => (
                  <Button
                    key={utility.id}
                    type="button"
                    variant="ghost"
                    className="utility-button h-8 justify-start px-2 text-[12.5px] font-normal"
                    disabled={
                      utility.status === "planned" ||
                      (!utility.render && !utility.run)
                    }
                    onClick={() => {
                      setOpen(false);
                      if (utility.render) {
                        onOpenUtility(
                          utility,
                          triggerRef.current ??
                            document.querySelector<HTMLElement>(
                              ".menu-trigger",
                            ) ??
                            undefined,
                        );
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
          </section>

          <section className="menu-section" aria-labelledby="menu-capabilities">
            <p className="micro" id="menu-capabilities">
              CAPABILITIES
            </p>
            <p className="menu-note">
              <span className="status-dot warning" /> Hermes disconnected · no
              remote execution.
            </p>
            <p className="menu-note">
              {isDemo
                ? "Sample data in this browser only · not the filesystem."
                : "Local files · fixture tasks · single user."}
            </p>
          </section>

          <DialogFooter>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                className="h-8 justify-start px-2 text-[12.5px] font-normal"
              >
                Close
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Agents: sources and the shared session feed. The dialog is minimal
          on purpose — the agent roster and editor retired with the tab. */}
      <Dialog
        open={agentsOpen}
        onOpenChange={(next) => {
          if (!next) setAgentsOpen(false);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="workspace-menu w-[260px] max-w-[260px] p-3"
        >
          <DialogHeader>
            <DialogTitle>Agents</DialogTitle>
            <DialogDescription>
              Where agents run, and what they have been doing.
            </DialogDescription>
          </DialogHeader>
          <section className="menu-section" aria-labelledby="agents-sources">
            <p className="micro" id="agents-sources">
              SOURCES
            </p>
            <p className="menu-note">
              <span className="status-dot warning" /> Hermes cloud ·
              disconnected · no remote execution.
            </p>
            <p className="menu-note">
              <span className="status-dot warning" /> Hermes local ·
              disconnected · no remote execution.
            </p>
            <p className="menu-note">
              <span className="status-dot warning" /> Codex CLI · disconnected ·
              no remote execution.
            </p>
          </section>
          <section className="menu-section" aria-labelledby="agents-sessions">
            <p className="micro" id="agents-sessions">
              SESSIONS
            </p>
            <SessionsList />
          </section>
          <DialogFooter>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                className="h-8 justify-start px-2 text-[12.5px] font-normal"
              >
                Close
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
