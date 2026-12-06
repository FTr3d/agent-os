import { randomUUID } from "node:crypto";
import type { Task, TaskStatus, WorkResult } from "../shared/types.js";
import { ApiError, required, Store } from "./store.js";
export interface WorkAdapter {
  run(task: Task): Promise<WorkResult>;
}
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
  ) {}
  list() {
    return this.store.json<Task[]>("tasks", []);
  }
  async create(body: Record<string, unknown>) {
    const task: Task = {
      id: randomUUID(),
      title: required(body.title, "title"),
      brief: typeof body.brief === "string" ? body.brief : "",
      status: "inbox",
      outcome: "",
      revision: 1,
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
}
