import { useEffect, useRef } from "react";

import type { ShellUtility } from "@/app/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Shared host for registered utility UI. The owning surface stays unmounted
 * while another surface is active, so the shell provides this stable outlet.
 */
export function UtilityDialog({
  utility,
  onClose,
  returnFocusTo,
  restoreFocus = true,
}: {
  utility: ShellUtility | null;
  onClose: () => void;
  returnFocusTo?: HTMLElement | null;
  restoreFocus?: boolean;
}) {
  const wasOpen = useRef(false);
  useEffect(() => {
    if (utility) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    if (!restoreFocus) return;
    if (!returnFocusTo || !document.contains(returnFocusTo)) return;
    const timer = window.setTimeout(() => returnFocusTo.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [utility, returnFocusTo, restoreFocus]);

  return (
    <Dialog
      open={!!utility}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="utility-dialog"
        onCloseAutoFocus={(event) => {
          if (!restoreFocus) event.preventDefault();
        }}
      >
        {utility && (
          <>
            <DialogHeader>
              <DialogTitle>{utility.label}</DialogTitle>
              <DialogDescription>
                {utility.description ?? "Workspace utility."}
              </DialogDescription>
            </DialogHeader>
            <div className="utility-panel">{utility.render?.(onClose)}</div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
