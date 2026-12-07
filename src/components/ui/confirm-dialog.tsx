import * as React from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Element to restore focus to when the dialog closes. */
  returnFocusTo?: HTMLElement | null;
  /** Disable focus return when the opener is becoming inert (auth loss). */
  restoreFocus?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Accessible replacement for window.confirm. Radix keeps focus inside the
 * dialog and restores it to the element that opened the dialog on close.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  returnFocusTo,
  restoreFocus = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const fallbackFocus = React.useRef<HTMLElement | null>(null);
  const wasOpen = React.useRef(false);
  React.useEffect(() => {
    if (open) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    if (!restoreFocus) return;
    const target = returnFocusTo ?? fallbackFocus.current;
    if (!target || !document.contains(target)) return;
    const timer = window.setTimeout(() => target.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open, returnFocusTo, restoreFocus]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent
        role="alertdialog"
        showCloseButton={false}
        className="confirm-dialog"
        onOpenAutoFocus={() => {
          if (typeof document === "undefined") return;
          fallbackFocus.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
        }}
        onCloseAutoFocus={(event) => {
          if (!restoreFocus) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
