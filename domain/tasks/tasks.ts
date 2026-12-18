import { randomUUID } from "node:crypto";
import type { Task, TaskStatus, WorkResult } from "../../shared/types.js";
import {
  normalizeTaskRow,
  makeDueRules,
  type Raise,
} from "../../shared/calendar/due-date.js";
import { ApiError, required, Store } from "../core/store.js";
import type { Deadlines } from "../calendar/deadlines.js";
export interface WorkAdapter {
  run(task: Task): Promise<WorkResult>;
}

const raise: Raise = (status, message) => {
  throw new ApiError(status, message);
};
const dueRules = makeDueRules(raise);
export class SimulatedWorkAdapter implements WorkAdapter {
  async run(task: Task): Promise<WorkResult> {
    return {
      taskId: task.id,
      title: task.title,
      brief: task.brief,
      simulated: true,
      output: `SIMULATION — no agent ran and no files were changed.\n\nTask: ${task.title}\nBrief: ${task.brief}\n\nSuggested manual review:\n1. Inspect the relevant notes in X.\n2. Run the documented checks.\n3. Record your own verified outcome on the task.`,
    };
  }
}
export class Tasks {
  constructor(
    private store: Store,
    private adapter: WorkAdapter = new SimulatedWorkAdapter(),
    /**
     * Generated deadline rows (calendar plan Task 10). When wired, every
     * due write — and every ordinary update of a dated task, so a rename
     * follows the row — upserts the task's one derived row in the system
     * Deadlines calendar. The task service stays the only writer of
     * `dueAt`; the row is a projection of it, never a second schedule.
     */
    private deadlines?: Deadlines,
  ) {}
  /**
   * Stored rows normalize on the way out (review fix 6): a pre-calendar row
   * lacking the two fields reads back as `dueAt: null, dueAllDay: false`
   * instead of leaking `undefined` through the public Task shape. Any later
   * write of the row persists the defaults, preserving every other field.
   */
  async list(): Promise<Task[]> {
    const tasks = await this.store.json<Task[]>("tasks", []);
    return tasks.map(normalizeTaskRow);
  }
  async create(body: Record<string, unknown>) {
    const task: Task = {
      id: randomUUID(),
      title: required(body.title, "title"),
      brief: typeof body.brief === "string" ? body.brief : "",
      status: "inbox",
      outcome: "",
      revision: 1,
      dueAt: null,
      dueAllDay: false,
    };
    await this.store.putJson("tasks", [...(await this.list()), task]);
    return task;
  }
  async update(id: string, body: Record<string, unknown>) {
    const tasks = await this.list(),
      task = tasks.find((t) => t.id === id);
    if (!task) throw new ApiError(404, "Task not found");
    if (body.revision !== task.revision)
      throw new ApiError(409, "Task changed. Refresh before retrying.");
    const status = (body.status ?? task.status) as TaskStatus;
    const allowed: Record<TaskStatus, TaskStatus[]> = {
      inbox: ["inbox", "ready"],
      ready: ["ready", "inbox", "doing"],
      doing: ["doing", "ready", "done"],
      done: ["done", "ready"],
    };
    if (!allowed[task.status].includes(status))
      throw new ApiError(400, "Invalid task transition");
    const next = {
      ...task,
      title:
        body.title === undefined ? task.title : required(body.title, "title"),
      brief: typeof body.brief === "string" ? body.brief : task.brief,
      outcome: typeof body.outcome === "string" ? body.outcome : task.outcome,
      status,
      revision: task.revision + 1,
    };
    if (status !== "inbox" && !next.brief.trim())
      throw new ApiError(400, "A brief is required before Ready");
    if (status === "done" && !next.outcome.trim())
      throw new ApiError(400, "An outcome is required before Done");
    await this.store.putJson(
      "tasks",
      tasks.map((t) => (t.id === id ? next : t)),
    );
    // Task 10: the dated task's generated row follows the task (a rename
    // updates the row's title in place; an undated task has no row here —
    // only setDue can give it one).
    if (this.deadlines && next.dueAt !== null)
      await this.deadlines.syncTask(next);
    return next;
  }
  async simulate(id: string, revision: unknown) {
    const task = (await this.list()).find((t) => t.id === id);
    if (!task) throw new ApiError(404, "Task not found");
    if (task.revision !== revision) throw new ApiError(409, "Task changed");
    if (!["ready", "doing"].includes(task.status))
      throw new ApiError(400, "Move the task to Ready first");
    return this.adapter.run(task);
  }
  /**
   * The one write path for a task's due date (spec: the deadline row edits
   * through here and nowhere else; the board's PATCH route never moves it).
   * The revision gate matches update(). `dueAt: null` clears the date and the
   * shape with it; otherwise `dueAllDay` must match the dueAt shape — a real
   * `YYYY-MM-DD` date, or an ISO datetime with an explicit offset. With the
   * deadlines service wired (app wiring, Task 10) the same write upserts the
   * task's one generated row — set due and it is created/moved, clear due
   * and it is removed.
   */
  async setDue(
    id: string,
    dueAt: unknown,
    dueAllDay: unknown,
    revision: unknown,
  ) {
    const tasks = await this.list(),
      task = tasks.find((t) => t.id === id);
    if (!task) throw new ApiError(404, "Task not found");
    if (task.revision !== revision)
      throw new ApiError(409, "Task changed. Refresh before retrying.");
    let next: Task;
    if (dueAt === null || dueAt === undefined || dueAt === "") {
      next = {
        ...task,
        dueAt: null,
        dueAllDay: false,
        revision: task.revision + 1,
      };
    } else {
      if (dueAllDay !== true && dueAllDay !== false)
        throw new ApiError(400, "dueAllDay must be a boolean");
      if (typeof dueAt !== "string")
        throw new ApiError(
          400,
          "dueAt must be YYYY-MM-DD or an ISO datetime with an offset",
        );
      const allDay = dueAllDay as boolean;
      dueRules.assertDue(dueAt, allDay);
      next = { ...task, dueAt, dueAllDay: allDay, revision: task.revision + 1 };
    }
    await this.store.putJson(
      "tasks",
      tasks.map((t) => (t.id === id ? next : t)),
    );
    // Task 10: the row is derived — a set due creates or moves it, a clear
    // removes it (syncTask owns the null branch).
    if (this.deadlines) await this.deadlines.syncTask(next);
    return next;
  }
}
