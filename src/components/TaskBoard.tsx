import { useEffect, useState } from "react";
import type { Task, TaskStatus } from "../../shared/types";
import { api } from "../api";
const columns: TaskStatus[] = ["inbox", "ready", "doing", "done"];
const names: Record<TaskStatus, string> = {
  inbox: "Inbox",
  ready: "Ready",
  doing: "In progress",
  done: "Done",
};
export function TaskBoard({ openWork }: { openWork: (task: Task) => void }) {
  const [tasks, setTasks] = useState<Task[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [create, setCreate] = useState(false),
    [title, setTitle] = useState(""),
    [brief, setBrief] = useState(""),
    [edit, setEdit] = useState<Task | null>(null),
    [status, setStatus] = useState<TaskStatus>("inbox"),
    [outcome, setOutcome] = useState("");
  async function refresh() {
    setTasks(await api.tasks());
  }
  useEffect(() => {
    refresh()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function select(task: Task) {
    setCreate(false);
    setEdit(task);
    setTitle(task.title);
    setBrief(task.brief);
    setStatus(task.status);
    setOutcome(task.outcome);
  }
  return (
    <section>
      <div className="section-toolbar">
        <div className="badge neutral">Local fixture board</div>
        <span className="muted">Not synced with Hermes</span>
        <button onClick={() => action(refresh)} disabled={busy}>
          Refresh board
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            setCreate(true);
            setEdit(null);
            setTitle("");
            setBrief("");
          }}
        >
          New task
        </button>
      </div>
      {error && (
        <div role="alert" className="notice error">
          {error}
        </div>
      )}
      {(create || edit) && (
        <form
          className="task-form"
          onSubmit={(e) => {
            e.preventDefault();
            void action(async () => {
              if (create) await api.createTask(title, brief);
              else
                await api.updateTask(edit!, { title, brief, status, outcome });
              setCreate(false);
              setEdit(null);
            });
          }}
        >
          <div>
            <p className="eyebrow">
              {create ? "CAPTURE AN INTENTION" : "TASK DETAILS"}
            </p>
            <h2>{create ? "New task" : "Prepare & move"}</h2>
          </div>
          <label>
            Task title
            <input
              value={title}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Brief <small>Required before Ready</small>
            <textarea
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
            />
          </label>
          {edit && (
            <>
              <label>
                Status
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TaskStatus)}
                >
                  {columns.map((s) => (
                    <option key={s} value={s}>
                      {names[s]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Outcome <small>Required before Done</small>
                <textarea
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                />
              </label>
              <p className="muted">
                Inbox → Ready → In progress → Done. Done requires your own
                completion evidence.
              </p>
            </>
          )}
          <div className="button-row">
            <button className="primary" disabled={busy}>
              {create ? "Create task" : "Save task"}
            </button>
            <button
              type="button"
              onClick={() => {
                setCreate(false);
                setEdit(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {loading ? (
        <p className="muted">Loading board…</p>
      ) : (
        <div className="kanban">
          {columns.map((s) => (
            <section className="kanban-column" key={s}>
              <header>
                <span className={"status-dot " + s} />
                <h2>{names[s]}</h2>
                <span className="count">
                  {tasks.filter((t) => t.status === s).length}
                </span>
              </header>
              <div className="column-body">
                {tasks
                  .filter((t) => t.status === s)
                  .map((task) => (
                    <article className="task-card" key={task.id}>
                      <span className="task-id">
                        LOCAL · {task.id.slice(0, 6)}
                      </span>
                      <button
                        className="task-title"
                        disabled={busy}
                        onClick={() => select(task)}
                      >
                        {task.title}
                      </button>
                      <p>
                        {task.brief ||
                          "Add a clear brief before moving to Ready."}
                      </p>
                      {task.status === "done" && (
                        <div className="outcome">✓ {task.outcome}</div>
                      )}
                      <div className="task-actions">
                        <button disabled={busy} onClick={() => select(task)}>
                          Edit / move
                        </button>
                        {["ready", "doing"].includes(task.status) && (
                          <button
                            className="link-button"
                            onClick={() => openWork(task)}
                          >
                            Open Work ↗
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                {!tasks.some((t) => t.status === s) && (
                  <p className="column-empty">
                    {s === "inbox"
                      ? "Capture what comes next."
                      : s === "ready"
                        ? "A clear brief opens the way."
                        : s === "doing"
                          ? "One thing at a time."
                          : "Outcomes, not just checkmarks."}
                  </p>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
