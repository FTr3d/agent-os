import { useState } from "react";
import { ChevronLeft } from "lucide-react";

export type PanelView = "Files" | "Sessions";

/**
 * The 260px panel scaffold. Task 1 ships only the header (Files | Sessions
 * switch + collapse chevron) and an empty body region; later tasks fill the
 * two views (2, 3) and wire the collapse behaviour (4). The chevron is a
 * placeholder: enabled and labelled, but it collapses nothing yet.
 *
 * The switch buttons carry distinct accessible names ("Files panel" /
 * "Sessions panel") so they never collide with the Notes workspace's own
 * "Files" view toggle in name-based queries.
 */
export function ShellPanel() {
  const [view, setView] = useState<PanelView>("Files");
  return (
    <aside className="shell-panel" aria-label="Workspace panel">
      <header className="panel-header">
        <div className="segmented panel-switch" role="group" aria-label="Panel view">
          <button
            type="button"
            className={view === "Files" ? "selected" : ""}
            aria-pressed={view === "Files"}
            aria-label="Files panel"
            onClick={() => setView("Files")}
          >
            Files
          </button>
          <button
            type="button"
            className={view === "Sessions" ? "selected" : ""}
            aria-pressed={view === "Sessions"}
            aria-label="Sessions panel"
            onClick={() => setView("Sessions")}
          >
            Sessions
          </button>
        </div>
        <button
          type="button"
          className="panel-collapse"
          aria-label="Collapse panel"
          title="Collapse panel"
        >
          <ChevronLeft aria-hidden="true" />
        </button>
      </header>
      <div
        className="panel-body"
        data-testid="panel-body"
        data-panel-view={view}
      >
        <p className="panel-empty">
          {view === "Files"
            ? "Files appear here."
            : "Sessions appear here."}
        </p>
      </div>
    </aside>
  );
}
