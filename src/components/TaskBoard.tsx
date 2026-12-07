import { useEffect, useState } from "react";
import type { Task, TaskStatus } from "../../shared/types";
import { api } from "../api";
import { DraftStore, useDraft } from "../drafts";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import "./task-workflows.css";

const columns: TaskStatus[] = ["inbox", "ready", "doing", "done"];
const names: Record<TaskStatus, string> = {
  inbox: "Inbox",
  ready: "Ready",
  doing: "In progress",
  done: "Done",
};
const FORM_KEY = "task-workflows:kanban:form";
const NEW_TITLE = "task-workflows:kanban:new:title";
const NEW_BRIEF = "task-workflows:kanban:new:brief";
const taskTitleKey = (id: string) => `task-workflows:task:${id}:title`;
const taskBriefKey = (id: string) => `task-workflows:task:${id}:brief`;
const taskStatusKey = (id: string) => `task-workflows:task:${id}:status`;
const taskOutcomeKey = (id: string) => `task-workflows:task:${id}:outcome`;

export function TaskBoard({ openWork }: { openWork: (task: Task) => void }) {
  const [tasks, setTasks] = useState<Task[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [form, setForm] = useState<string | null>(
      () => DraftStore.get(FORM_KEY) ?? null,
    );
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
  const createMode = form === "create";
  const editTask =
    form && form !== "create"
      ? (tasks.find((task) => task.id === form) ?? null)
      : null;
  const titleKey = createMode
    ? NEW_TITLE
    : editTask
      ? taskTitleKey(editTask.id)
      : null;
  const briefKey = createMode
    ? NEW_BRIEF
    : editTask
      ? taskBriefKey(editTask.id)
      : null;
  const [title, setTitle, clearTitle] = useDraft(
    titleKey,
    createMode ? "" : (editTask?.title ?? ""),
  );
  const [brief, setBrief, clearBrief] = useDraft(
    briefKey,
    createMode ? "" : (editTask?.brief ?? ""),
  );
  const [statusDraft, setStatusDraft, clearStatus] = useDraft(
    editTask ? taskStatusKey(editTask.id) : null,
    editTask?.status ?? "inbox",
  );
  const status = columns.includes(statusDraft as TaskStatus)
    ? (statusDraft as TaskStatus)
    : (editTask?.status ?? "inbox");
  const [outcome, setOutcome, clearOutcome] = useDraft(
    editTask ? taskOutcomeKey(editTask.id) : null,
    editTask?.outcome ?? "",
  );
  const baseTitle = createMode ? "" : (editTask?.title ?? "");
  const baseBrief = createMode ? "" : (editTask?.brief ?? "");
  const baseStatus = editTask?.status ?? "inbox";
  const baseOutcome = editTask?.outcome ?? "";
  const dirty =
    (createMode && (title !== "" || brief !== "")) ||
    (!!editTask &&
      (title !== baseTitle ||
        brief !== baseBrief ||
        status !== baseStatus ||
        outcome !== baseOutcome));

  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  function startCreate() {
    setForm("create");
    DraftStore.set(FORM_KEY, "create");
  }
  function select(task: Task) {
    setForm(task.id);
    DraftStore.set(FORM_KEY, task.id);
  }
  function closeForm() {
    if (createMode) {
      clearTitle();
      clearBrief();
    } else if (editTask) {
      clearTitle();
      clearBrief();
      clearStatus();
      clearOutcome();
    }
    setForm(null);
    DraftStore.clear(FORM_KEY);
  }
  async function save() {
    await action(async () => {
      if (createMode) {
        if (!title.trim()) {
          setError("A task title is required.");
          return;
        }
        await api.createTask(title, brief);
        clearTitle();
        clearBrief();
      } else if (editTask) {
        await api.updateTask(editTask, {
          title,
          brief,
          status,
          outcome,
        });
        clearTitle();
        clearBrief();
        clearStatus();
        clearOutcome();
      } else {
        return;
      }
      setForm(null);
      DraftStore.clear(FORM_KEY);
    });
  }

  return (
    <section className="task-surface kanban-surface">
      <div className="section-toolbar">
        <Badge variant="outline">Local fixture board</Badge>
        <span className="muted">Not synced with Hermes</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => action(refresh)}
          disabled={busy}
        >
          Refresh board
        </Button>
        <Button type="button" size="sm" disabled={busy} onClick={startCreate}>
          New task
        </Button>
      </div>
      {error && (
        <div role="alert" className="notice error">
          {error}
        </div>
      )}
      {(createMode || editTask) && (
        <form
          className="task-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div>
            <p className="eyebrow">
              {createMode ? "CAPTURE AN INTENTION" : "TASK DETAILS"}
            </p>
            <h2>{createMode ? "New task" : "Prepare & move"}</h2>
          </div>
          <label>
            Task title
            <Input
              value={title}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Brief <small>Required before Ready</small>
            <Textarea
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
            />
          </label>
          {editTask && (
            <>
              <label>
                Status
                <select
                  className="task-select"
                  value={status}
                  onChange={(e) => setStatusDraft(e.target.value)}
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
                <Textarea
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
            <Button type="submit" size="sm" disabled={busy}>
              {createMode ? "Create task" : "Save task"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={closeForm}
            >
              Cancel
            </Button>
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
                      <Button
                        type="button"
                        variant="ghost"
                        className="task-title h-auto w-full justify-start whitespace-normal px-0 py-2 text-left"
                        disabled={busy}
                        onClick={() => select(task)}
                      >
                        {task.title}
                      </Button>
                      <p>
                        {task.brief ||
                          "Add a clear brief before moving to Ready."}
                      </p>
                      {task.status === "done" && (
                        <div className="outcome">✓ {task.outcome}</div>
                      )}
                      <div className="task-actions">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={busy}
                          onClick={() => select(task)}
                        >
                          Edit / move
                        </Button>
                        {["ready", "doing"].includes(task.status) && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="link-button"
                            onClick={() => openWork(task)}
                          >
                            Open Work ↗
                          </Button>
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
