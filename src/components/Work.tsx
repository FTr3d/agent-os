import { useEffect, useState } from "react";
import type { Task, WorkResult } from "../../shared/types";
import { api } from "../api";
export function Work({
  initialTask,
  onTaskChange,
}: {
  initialTask: Task | null;
  onTaskChange: (task: Task) => void;
}) {
  const [tasks, setTasks] = useState<Task[]>([]),
    [task, setTask] = useState<Task | null>(initialTask),
    [brief, setBrief] = useState(initialTask?.brief ?? ""),
    [result, setResult] = useState<WorkResult | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      .tasks()
      .then((t) => {
        setTasks(t);
        if (initialTask) {
          const current = t.find((x) => x.id === initialTask.id);
          if (current) {
            setTask(current);
            setBrief(current.brief);
          }
        }
      })
      .catch((e) => setError(e.message));
  }, [initialTask]);
  function choose(id: string) {
    if (
      task &&
      brief !== task.brief &&
      !window.confirm("Discard unsaved brief?")
    )
      return;
    const next = tasks.find((t) => t.id === id) ?? null;
    setTask(next);
    setBrief(next?.brief ?? "");
    setResult(null);
    setError("");
  }
  async function run() {
    if (!task) return;
    setBusy(true);
    setError("");
    try {
      let current = task;
      if (brief !== task.brief) {
        current = await api.updateTask(task, { brief });
        setTask(current);
        onTaskChange(current);
      }
      setResult(await api.simulate(current));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="work-layout">
      <section className="work-brief">
        <span className="badge warning">△ Simulation only</span>
        <h2>Keep the intent in view.</h2>
        <p className="muted">
          No model or runtime is connected. This demo returns a deterministic
          review checklist and changes no files.
        </p>
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        <label>
          Prepared task
          <select
            value={task?.id ?? ""}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">Select a Ready / In progress task</option>
            {tasks
              .filter((t) => ["ready", "doing"].includes(t.status))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
          </select>
        </label>
        {task && (
          <>
            <div className="task-provenance">
              FROM KANBAN · {task.id.slice(0, 8)}
              <h3>{task.title}</h3>
            </div>
            <label>
              Work brief
              <textarea
                value={brief}
                onChange={(e) => {
                  setBrief(e.target.value);
                  setResult(null);
                }}
              />
            </label>
            <p className="muted">
              A changed brief is saved to the originating task before
              simulation.
            </p>
          </>
        )}
        <button
          className="primary"
          disabled={
            busy ||
            !task ||
            !brief.trim() ||
            !["ready", "doing"].includes(task.status)
          }
          onClick={() => void run()}
        >
          {busy ? "Preparing…" : "Run simulated Work"}
        </button>
      </section>
      <section className="work-output">
        <div className="pane-heading">
          <strong>Output</strong>
          <span className="micro">NOT AGENT EXECUTION</span>
        </div>
        {result ? (
          <>
            <div className="notice warning">
              △ Simulated output · manually verify before recording an outcome
            </div>
            <pre>{result.output}</pre>
            <p className="muted">
              Return to Kanban to enter your verified outcome. This simulation
              never marks a task Done.
            </p>
          </>
        ) : (
          <div className="editor-empty">
            <span className="empty-glyph">⌘</span>
            <h2>Context in. A clear next step out.</h2>
            <p>
              Select a prepared task and run the simulation to see its title and
              brief carried through.
            </p>
            <small>
              Future Hermes integration belongs behind the WorkAdapter
              interface.
            </small>
          </div>
        )}
      </section>
    </div>
  );
}
