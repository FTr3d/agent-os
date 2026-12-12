import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

/**
 * The empty tab state (task 5 of the 2026-12-11 tab-navigation plan). With
 * no page open the content area offers a chooser instead of bare emptiness:
 * its trigger sits inside the usual blank page (the dimmed "Untitled"
 * title stays — this is still a page, not a card) and opens a shadcn
 * `dropdown-menu` whose three entries cover where a first page can come
 * from — `New page` creates a note through the strip's immediate-create
 * path, `Open page` hands the panel to the notes list and focuses its file
 * filter, and the terminal entry is shown as disabled with the reason
 * spelled out ("not yet") so the honest state is readable, not guessed.
 *
 * Registry note: dropdown-menu is the audited primitive for this row shape
 * (docs/ui-component-audit.md) — Radix owns keyboard reachability (arrow
 * keys, typeahead, focus return) and Escape closes without choosing.
 */

export type NewPageChooserProps = {
  /** Open a new note page through the existing immediate-create path. */
  onNewPage: () => void;
  /** Show the notes list in the panel and focus the file filter. */
  onOpenPage: () => void;
};

export default function NewPageChooser({
  onNewPage,
  onOpenPage,
}: NewPageChooserProps) {
  return (
    <div className="page-chooser">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="page-chooser-trigger"
            aria-haspopup="menu"
          >
            Choose a page
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" aria-label="Choose a page">
          <DropdownMenuItem onSelect={onNewPage}>New page</DropdownMenuItem>
          <DropdownMenuItem onSelect={onOpenPage}>Open page</DropdownMenuItem>
          {/* Deferred per the spec's page-reference kinds: the terminal page
              kind exists only as a model seam, so the entry renders disabled
              with its reason — reachable in source, inert in the menu. */}
          <DropdownMenuItem disabled>
            Terminal
            <span className="page-chooser-deferred">not yet</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
