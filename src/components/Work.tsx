import { useEffect, useState } from "react";
import type { Task, WorkResult } from "../../shared/types";
import { api } from "../api";
import { useDraft } from "../drafts";
import { writeLocation } from "../navigation";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import "./task-workflows.css";

const taskBriefKey = (id: string) => `task-workflows:task:${id}:brief`;
const taskOutcomeKey = (id: string) => `task-workflows:task:${id}:outcome`;

export function Work({
  initialTask,
  onTaskChange,
}: {
  initialTask: Task | null;
  onTaskChange: (task: Task) => void;
}) {
  const [tasks, setTasks] = useState<Task[]>([]),
    [task, setTask] = useState<Task | null>(initialTask),
    [result, setResult] = useState<WorkResult | null>(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const initialTaskId = initialTask?.id ?? null;
  useEffect(() => {
    let live = true;
    api
      .tasks()
      .then((nextTasks) => {
        if (!live) return;
        setTasks(nextTasks);
        if (!initialTaskId) {
          setTask(null);
          return;
        }
        const current = nextTasks.find((item) => item.id === initialTaskId);
        if (current) setTask(current);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [initialTaskId]);
  const taskId = task?.id ?? null;
  const [brief, setBrief, clearBrief] = useDraft(
    taskId ? taskBriefKey(taskId) : null,
    task?.brief ?? "",
  );
  const [outcome, setOutcome, clearOutcome] = useDraft(
    taskId ? taskOutcomeKey(taskId) : null,
    task?.outcome ?? "",
  );
  const briefDirty = !!task && brief !== task.brief;
  const outcomeDirty =
    !!task && task.status !== "done" && outcome !== task.outcome;
  const dirty = briefDirty || outcomeDirty;

  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  function choose(id: string) {
    const next = tasks.find((item) => item.id === id) ?? null;
    setTask(next);
    setResult(null);
    setError("");
    setMessage("");
    if (next) onTaskChange(next);
  }
  async function saveBrief() {
    if (!task) return;
    if (!brief.trim()) {
      setError("A brief is required before Ready.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const updated = await api.updateTask(task, { brief });
      setTask(updated);
      onTaskChange(updated);
      clearBrief();
      setMessage("Brief saved to the task.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    if (!task) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      let current = task;
      if (brief !== task.brief) {
        current = await api.updateTask(task, { brief });
        setTask(current);
        onTaskChange(current);
        clearBrief();
      }
      setResult(await api.simulate(current));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function complete() {
    if (!task) return;
    if (!outcome.trim()) {
      setError("An outcome is required before Done.");
      return;
    }
    if (!["ready", "doing"].includes(task.status)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      let current = task;
      if (brief !== task.brief) {
        current = await api.updateTask(current, { brief });
        setTask(current);
        onTaskChange(current);
        clearBrief();
      }
      if (current.status === "ready") {
        current = await api.updateTask(current, { status: "doing" });
        setTask(current);
        onTaskChange(current);
      }
      const completed = await api.updateTask(current, {
        status: "done",
        outcome,
      });
      setTask(completed);
      onTaskChange(completed);
      clearBrief();
      clearOutcome();
      setMessage("Task completed and moved to Done.");
      setTasks(await api.tasks());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function returnToBoard() {
    writeLocation({ surface: "Kanban" });
    window.dispatchEvent(new Event("popstate"));
  }
  const prepared = tasks.filter((item) =>
    ["ready", "doing"].includes(item.status),
  );
  const options =
    task && !prepared.some((item) => item.id === task.id)
      ? [task, ...prepared]
      : prepared;

  return (
    <div className="task-surface work-layout">
      <section className="work-brief">
        <Badge variant="outline" className="task-badge warning">
          △ Simulation only
        </Badge>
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
        {message && (
          <div role="status" className="notice success">
            {message}
          </div>
        )}
        <label>
          Prepared task
          <select
            className="task-select"
            value={task?.id ?? ""}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">Select a Ready / In progress task</option>
            {options.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
                {item.status === "done" ? " · Done" : ""}
              </option>
            ))}
          </select>
        </label>
        {task && (
          <>
            <div className="task-provenance">
              FROM KANBAN · {task.id.slice(0, 8)}
              <h3>{task.title}</h3>
              {task.status === "done" ? (
                <Badge variant="secondary" className="task-badge done">
                  Done
                </Badge>
              ) : (
                <Badge variant="outline" className="task-badge">
                  {task.status === "doing" ? "In progress" : "Ready"}
                </Badge>
              )}
            </div>
            <label>
              Work brief
              <Textarea
                value={brief}
                onChange={(e) => {
                  setBrief(e.target.value);
                  setResult(null);
                }}
              />
            </label>
            <p className="muted">
              A changed brief is saved to the originating task before simulation
              or completion.
            </p>
            {briefDirty && (
              <p className="draft-note" role="status">
                Unsaved brief draft — it stays in this tab while it remains
                open.
              </p>
            )}
            <div className="button-row">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !briefDirty || !brief.trim()}
                onClick={() => void saveBrief()}
              >
                Save brief
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={
                  busy ||
                  !task ||
                  !brief.trim() ||
                  !["ready", "doing"].includes(task.status)
                }
                onClick={() => void run()}
              >
                {busy ? "Preparing…" : "Run simulated Work"}
              </Button>
            </div>
            {task.status !== "done" ? (
              <div className="work-completion">
                <div>
                  <h3>Record the outcome</h3>
                  <p className="muted">
                    Simulation never marks a task Done. Enter what you verified
                    yourself, then complete the task in place.
                  </p>
                </div>
                <label>
                  Verified outcome <small>Required before Done</small>
                  <Textarea
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value)}
                  />
                </label>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={busy || !["ready", "doing"].includes(task.status)}
                  onClick={() => void complete()}
                >
                  Complete task
                </Button>
              </div>
            ) : (
              <div className="work-completion work-completed">
                <div>
                  <h3>Task completed</h3>
                  <p className="muted">
                    Your recorded outcome is saved on the task.
                  </p>
                </div>
                {task.outcome && <p className="outcome">✓ {task.outcome}</p>}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={returnToBoard}
                >
                  Back to Kanban
                </Button>
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="work-return"
              onClick={returnToBoard}
            >
              ← Back to Kanban
            </Button>
          </>
        )}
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
              This simulation never marks a task Done. Record your verified
              outcome on the left when you are ready.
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
