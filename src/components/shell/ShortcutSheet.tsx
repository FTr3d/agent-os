import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

/**
 * Documentation, not wiring: ⌘K and ⌘B are listed because later tasks wire
 * the palette and the panel toggle — the sheet always shows the full map.
 */
const GROUPS = [
  {
    label: "Navigate",
    items: [
      { keys: "g 1-3", description: "Go to a surface" },
      { keys: "⌘K", description: "Command palette" },
      { keys: "⌘B", description: "Toggle the panel" },
    ],
  },
  {
    label: "Lists",
    items: [
      { keys: "j", description: "Next row" },
      { keys: "k", description: "Previous row" },
      { keys: "?", description: "This sheet" },
      { keys: "Esc", description: "Close" },
    ],
  },
] as const;

export function ShortcutSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="shortcut-sheet"
        showCloseButton={false}
        data-shortcut-sheet
      >
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            The rail is icons only; these keys keep every surface one press
            away.
          </DialogDescription>
        </DialogHeader>
        <div className="shortcut-groups">
          {GROUPS.map((group) => (
            <section
              key={group.label}
              className="shortcut-group"
              aria-label={group.label}
            >
              <h2 className="shortcut-group-label">{group.label}</h2>
              <dl className="shortcut-list">
                {group.items.map((item) => (
                  <div key={item.keys} className="shortcut-row">
                    <dt>
                      <kbd className="shortcut-key">{item.keys}</kbd>
                    </dt>
                    <dd>{item.description}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
