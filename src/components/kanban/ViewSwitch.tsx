import { KANBAN_VIEWS, type KanbanView } from "../../app/navigation";

/**
 * The Kanban surface's three-way view switch (Board / Calendar / List). A
 * plain segmented control in the surface header: the selected view carries
 * `aria-pressed`, like the notes rail's tabs and the note-mode group. The
 * value lives in the shared URL — `onChange` hands the token back so the
 * shell can write it into the workspace location.
 */

const VIEW_LABELS: Record<KanbanView, string> = {
  board: "Board",
  calendar: "Calendar",
  list: "List",
};

export function ViewSwitch({
  value,
  onChange,
}: {
  value: KanbanView;
  onChange: (view: KanbanView) => void;
}) {
  return (
    <div className="kanban-view-switch" role="group" aria-label="Kanban view">
      {KANBAN_VIEWS.map((view) => (
        <button
          key={view}
          type="button"
          className={view === value ? "selected" : ""}
          aria-pressed={view === value}
          onClick={() => onChange(view)}
        >
          {VIEW_LABELS[view]}
        </button>
      ))}
    </div>
  );
}
