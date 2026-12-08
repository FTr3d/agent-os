import { useEffect, useRef, useState } from "react";
import type { Task, TaskStatus } from "../../shared/types";
import { api } from "../api";
import { DraftStore, useDraft } from "../drafts";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { Input } from "./ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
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

export function TaskBoard({
  openWork,
  initialTaskId,
  onSelectionChange,
}: {
  openWork: (task: Task) => void;
  initialTaskId?: string;
  onSelectionChange?: (entityId?: string) => void;
}) {
  const [tasks, setTasks] = useState<Task[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [form, setForm] = useState<string | null>(
      () => initialTaskId ?? DraftStore.get(FORM_KEY) ?? null,
    );
  const previousInitial = useRef(initialTaskId);
  const explicitCreate = useRef(false);
  const pendingCancel = useRef<Array<[string, number]>>([]);
  const cancelReturnFocus = useRef<HTMLElement | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  async function refresh() {
    setTasks(await api.tasks());
  }
  useEffect(() => {
    refresh()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (initialTaskId) {
      setForm(initialTaskId);
      explicitCreate.current = false;
    } else if (explicitCreate.current) {
      // New task cleared the parent selection on purpose; keep the create
      // form instead of treating it as an external selection-clear.
    } else if (previousInitial.current) {
      setForm(null);
      DraftStore.clear(FORM_KEY);
    }
    previousInitial.current = initialTaskId;
  }, [initialTaskId]);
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
  const [title, setTitle] = useDraft(
    titleKey,
    createMode ? "" : (editTask?.title ?? ""),
  );
  const [brief, setBrief] = useDraft(
    briefKey,
    createMode ? "" : (editTask?.brief ?? ""),
  );
  const [statusDraft, setStatusDraft] = useDraft(
    editTask ? taskStatusKey(editTask.id) : null,
    editTask?.status ?? "inbox",
  );
  const status = columns.includes(statusDraft as TaskStatus)
    ? (statusDraft as TaskStatus)
    : (editTask?.status ?? "inbox");
  const [outcome, setOutcome] = useDraft(
    editTask ? taskOutcomeKey(editTask.id) : null,
    editTask?.outcome ?? "",
  );

  function startCreate() {
    explicitCreate.current = true;
    setForm("create");
    DraftStore.setMeta(FORM_KEY, "create");
    setError("");
    onSelectionChange?.(undefined);
  }
  function select(task: Task) {
    explicitCreate.current = false;
    setForm(task.id);
    DraftStore.setMeta(FORM_KEY, task.id);
    onSelectionChange?.(task.id);
  }
  function formHasUnsavedText() {
    if (createMode) return !!title.trim() || !!brief.trim();
    if (!editTask) return false;
    return (
      title !== editTask.title ||
      brief !== (editTask.brief ?? "") ||
      status !== editTask.status ||
      outcome !== (editTask.outcome ?? "")
    );
  }
  function closeForm(clearDrafts = true) {
    if (clearDrafts) {
      if (createMode) {
        DraftStore.clear(NEW_TITLE);
        DraftStore.clear(NEW_BRIEF);
      } else if (editTask) {
        DraftStore.clear(taskTitleKey(editTask.id));
        DraftStore.clear(taskBriefKey(editTask.id));
        DraftStore.clear(taskStatusKey(editTask.id));
        DraftStore.clear(taskOutcomeKey(editTask.id));
      }
    }
    explicitCreate.current = false;
    setForm(null);
    DraftStore.clear(FORM_KEY);
    onSelectionChange?.(undefined);
  }
  function requestCancel() {
    if (!formHasUnsavedText()) {
      if (createMode) {
        DraftStore.clear(NEW_TITLE);
        DraftStore.clear(NEW_BRIEF);
      }
      explicitCreate.current = false;
      setForm(null);
      DraftStore.clear(FORM_KEY);
      onSelectionChange?.(undefined);
      return;
    }
    cancelReturnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    pendingCancel.current = [
      titleKey ? [titleKey, DraftStore.getVersion(titleKey)] : null,
      briefKey ? [briefKey, DraftStore.getVersion(briefKey)] : null,
      editTask
        ? [taskStatusKey(editTask.id), DraftStore.getVersion(taskStatusKey(editTask.id))]
        : null,
      editTask
        ? [taskOutcomeKey(editTask.id), DraftStore.getVersion(taskOutcomeKey(editTask.id))]
        : null,
    ].filter((entry): entry is [string, number] => !!entry);
    setCancelOpen(true);
  }
  function confirmCancel() {
    const changed = pendingCancel.current.some(
      ([key, version]: [string, number]) =>
        DraftStore.getVersion(key) !== version,
    );
    setCancelOpen(false);
    // A newer write arrived while the confirmation was open: retain it
    // instead of clearing text the user never agreed to discard.
    closeForm(!changed);
  }
  async function save() {
    const submittedTitle = title;
    const submittedBrief = brief;
    const submittedStatus = status;
    const submittedOutcome = outcome;
    const titleSubmitKey = titleKey;
    const briefSubmitKey = briefKey;
    const statusSubmitKey = editTask ? taskStatusKey(editTask.id) : null;
    const outcomeSubmitKey = editTask ? taskOutcomeKey(editTask.id) : null;
    const versions = {
      title: titleSubmitKey ? DraftStore.getVersion(titleSubmitKey) : 0,
      brief: briefSubmitKey ? DraftStore.getVersion(briefSubmitKey) : 0,
      status: statusSubmitKey ? DraftStore.getVersion(statusSubmitKey) : 0,
      outcome: outcomeSubmitKey ? DraftStore.getVersion(outcomeSubmitKey) : 0,
    };
    await action(async () => {
      let saved: Task;
      if (createMode) {
        if (!submittedTitle.trim()) {
          setError("A task title is required.");
          return;
        }
        saved = await api.createTask(submittedTitle, submittedBrief);
      } else if (editTask) {
        saved = await api.updateTask(editTask, {
          title: submittedTitle,
          brief: submittedBrief,
          status: submittedStatus,
          outcome: submittedOutcome,
        });
      } else {
        return;
      }
      const titleKept = titleSubmitKey
        ? !DraftStore.accept(
            titleSubmitKey,
            submittedTitle,
            saved.title,
            versions.title,
          )
        : false;
      const briefKept = briefSubmitKey
        ? !DraftStore.accept(
            briefSubmitKey,
            submittedBrief,
            saved.brief ?? "",
            versions.brief,
          )
        : false;
      const statusKept = statusSubmitKey
        ? !DraftStore.accept(
            statusSubmitKey,
            submittedStatus,
            saved.status,
            versions.status,
          )
        : false;
      const outcomeKept = outcomeSubmitKey
        ? !DraftStore.accept(
            outcomeSubmitKey,
            submittedOutcome,
            saved.outcome ?? "",
            versions.outcome,
          )
        : false;
      if (titleKept || briefKept || statusKept || outcomeKept) {
        setError("Saved; newer edits are kept unsaved.");
        return;
      }
      closeForm();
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
          onKeyDown={(e) => {
            const target = e.target as HTMLElement;
            if (
              e.key === "Enter" &&
              target.closest(
                '[data-slot="select-content"], [data-slot="select-trigger"]',
              )
            ) {
              e.preventDefault();
            }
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
              <div className="task-field">
                <span className="task-field-label">Status</span>
                <Select
                  value={status}
                  onValueChange={(value) => setStatusDraft(value)}
                >
                  <SelectTrigger
                    type="button"
                    aria-label="Status"
                    className="task-select-trigger"
                    disabled={busy}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {columns.map((s) => (
                      <SelectItem key={s} value={s}>
                        {names[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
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
              onClick={requestCancel}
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
      <ConfirmDialog
        open={cancelOpen}
        returnFocusTo={cancelReturnFocus.current}
        title="Discard unsaved task changes?"
        description="Your edits stay in this tab if you keep editing. Discarding clears this task form's unsaved title, brief, status and outcome changes."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setCancelOpen(false)}
        onConfirm={confirmCancel}
      />
    </section>
  );
}
