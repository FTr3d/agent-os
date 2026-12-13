import type { Task, TaskStatus } from "../../../shared/types";
import { Badge } from "../ui/badge";

/**
 * The Kanban surface's read-only List view (calendar plan Task 2). The same
 * task model the board edits, laid out by schedule: dated tasks first in
 * due order, undated tasks last, ties broken by title. Rows render status,
 * title and the due date text — no events, no board actions; the board stays
 * the only way to create, edit and move tasks.
 */

const STATUS_LABELS: Record<TaskStatus, string> = {
  inbox: "Inbox",
  ready: "Ready",
  doing: "In progress",
  done: "Done",
};

/**
 * Sort key: the task's due instant (`null` = undated). All-day dues
 * (`YYYY-MM-DD`) parse as UTC midnight, so they order by their calendar date;
 * an unparsable token counts as undated rather than crashing the list.
 */
function dueInstant(task: Task): number | null {
  if (!task.dueAt) return null;
  const instant = Date.parse(task.dueAt);
  return Number.isFinite(instant) ? instant : null;
}

function compareTitles(a: Task, b: Task): number {
  return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
}

/**
 * Dated tasks ascending by due instant, then undated tasks, title breaking
 * ties and ordering the undated block. Pure — returns a new array.
 */
export function sortTasksForList(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const aDue = dueInstant(a);
    const bDue = dueInstant(b);
    if (aDue === null && bDue === null) return compareTitles(a, b);
    if (aDue === null) return 1;
    if (bDue === null) return -1;
    if (aDue !== bDue) return aDue - bDue;
    return compareTitles(a, b);
  });
}

/**
 * The due-date text. Tokens are shown verbatim (the server validates their
 * shapes at the single write path): an all-day due is `YYYY-MM-DD`, a timed
 * due is cut to `YYYY-MM-DD HH:MM` without reinterpreting its offset.
 */
function dueText(task: Task): string {
  if (!task.dueAt) return "No due date";
  if (task.dueAllDay) return `Due ${task.dueAt}`;
  const date = task.dueAt.slice(0, 10);
  const time = task.dueAt.slice(11, 16);
  return `Due ${date} ${time}`;
}

/** The list's empty state, pointing creation back at the board. */
function TaskListEmpty() {
  return (
    <div className="task-list-empty">
      <p className="eyebrow">NOTHING SCHEDULED</p>
      <p className="muted">No tasks yet. Capture the next one on the board.</p>
    </div>
  );
}

export function TaskList({ tasks }: { tasks: Task[] }) {
  const sorted = sortTasksForList(tasks);
  if (sorted.length === 0) return <TaskListEmpty />;
  return (
    <ul className="task-list-rows" aria-label="Tasks by due date">
      {sorted.map((task) => (
        <li className="task-list-row" key={task.id}>
          <Badge variant="outline" className="task-list-chip">
            <span className={"status-dot " + task.status} aria-hidden="true" />
            {STATUS_LABELS[task.status]}
          </Badge>
          <span className="task-list-title">{task.title}</span>
          <span
            className={
              task.dueAt ? "task-list-due" : "task-list-due muted"
            }
          >
            {dueText(task)}
          </span>
        </li>
      ))}
    </ul>
  );
}
