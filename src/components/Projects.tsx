import { useEffect, useRef, useState } from "react";
import { FileText, X } from "lucide-react";
import type { Entry, Project, ProjectStatus, Task } from "../../shared/types";
import { api } from "../api";
import { DraftStore, useDraft } from "../drafts";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import "./task-workflows.css";

const order: ProjectStatus[] = ["planned", "active", "paused", "completed"];
const names: Record<ProjectStatus, string> = {
  planned: "Planned",
  active: "Active",
  paused: "Paused",
  completed: "Completed",
};
const STALE_DAYS = 14;

const FORM_KEY = "task-workflows:project:form";
const SELECTED_KEY = "task-workflows:project:selected";
const NEW_TITLE = "task-workflows:project:new:title";
const NEW_OUTCOME = "task-workflows:project:new:outcome";
const NEW_STATUS = "task-workflows:project:new:status";
const editKey = (id: string, field: "title" | "outcome") =>
  `task-workflows:project:${id}:${field}`;
const taskBriefKey = (id: string) => `task-workflows:task:${id}:brief`;
const taskOutcomeKey = (id: string) => `task-workflows:task:${id}:outcome`;

function daysSince(iso: string) {
  return Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400000));
}
function edited(iso: string) {
  const days = daysSince(iso);
  return days === 0 ? "today" : days === 1 ? "yesterday" : `${days}d ago`;
}
function slug(title: string) {
  return (
    title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "project"
  );
}
function readInitialForm(): "create" | "edit" | null {
  const stored = DraftStore.get(FORM_KEY);
  if (stored === "create") return "create";
  if (stored?.startsWith("edit:")) return "edit";
  return null;
}
function readInitialSelection(): string | null {
  const stored = DraftStore.get(FORM_KEY);
  if (stored?.startsWith("edit:")) return stored.slice("edit:".length) || null;
  return DraftStore.get(SELECTED_KEY) ?? null;
}

export function Projects({
  openWork,
  openNote,
}: {
  openWork: (task: Task) => void;
  openNote: (path: string) => void;
}) {
  const [projects, setProjects] = useState<Project[]>([]),
    [tasks, setTasks] = useState<Task[]>([]),
    [notes, setNotes] = useState<Entry[]>([]),
    [selectedId, setSelectedId] = useState<string | null>(readInitialSelection),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState<"all" | ProjectStatus>("all"),
    [showArchived, setShowArchived] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [undo, setUndo] = useState<Project | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [formMode, setFormMode] = useState<"create" | "edit" | null>(
      readInitialForm,
    ),
    [taskTitle, setTaskTitle] = useState(""),
    [completing, setCompleting] = useState<string | null>(null),
    [briefing, setBriefing] = useState<string | null>(null),
    [linkTaskId, setLinkTaskId] = useState(""),
    [linkNotePath, setLinkNotePath] = useState(""),
    [noteForm, setNoteForm] = useState(false),
    [notePath, setNotePath] = useState(""),
    [pendingDelete, setPendingDelete] = useState<Project | null>(null);
  const deleteReturnFocus = useRef<HTMLElement | null>(null);

  async function refresh() {
    const [p, t, e] = await Promise.all([
      api.projects(),
      api.tasks(),
      api.entries(),
    ]);
    setProjects(p);
    setTasks(t);
    setNotes(e.filter((entry) => entry.kind === "file"));
  }
  useEffect(() => {
    refresh()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    setUndo(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const visible = projects
    .filter(
      (p) =>
        (showArchived || !p.archivedAt) &&
        (filter === "all" || p.status === filter) &&
        (p.title + " " + p.outcome).toLowerCase().includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(!!a.archivedAt) - Number(!!b.archivedAt) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  const selected =
    visible.find((p) => p.id === selectedId) ?? visible[0] ?? null;
  const linkedTasks = selected
    ? selected.taskIds
        .map((id) => tasks.find((task) => task.id === id))
        .filter((task): task is Task => !!task)
    : [];
  const done = linkedTasks.filter((task) => task.status === "done").length;
  const allLinkedDone = linkedTasks.length > 0 && done === linkedTasks.length;
  const inboxOnly =
    linkedTasks.length > 0 &&
    linkedTasks.every((task) => task.status === "inbox");
  const nextTask = linkedTasks.find((task) =>
    ["ready", "doing"].includes(task.status),
  );
  const stale =
    !!selected &&
    selected.status === "active" &&
    !selected.archivedAt &&
    daysSince(selected.updatedAt) >= STALE_DAYS;
  const linkableTasks = selected
    ? tasks.filter((task) => !selected.taskIds.includes(task.id))
    : [];
  const linkableNotes = selected
    ? notes.filter((note) => !selected.notePaths.includes(note.path))
    : [];
  const archivedCount = projects.filter((p) => p.archivedAt).length;
  const createMode = formMode === "create";
  const editMode = formMode === "edit" && !!selected;

  const titleKey = createMode
    ? NEW_TITLE
    : editMode && selected
      ? editKey(selected.id, "title")
      : null;
  const outcomeKey = createMode
    ? NEW_OUTCOME
    : editMode && selected
      ? editKey(selected.id, "outcome")
      : null;
  const baseTitle = createMode ? "" : (selected?.title ?? "");
  const baseOutcome = createMode ? "" : (selected?.outcome ?? "");
  const [title, setTitle, clearTitle] = useDraft(titleKey, baseTitle);
  const [outcome, setOutcome, clearOutcome] = useDraft(outcomeKey, baseOutcome);
  const [statusDraft, setStatusDraft, clearStatus] = useDraft(
    createMode ? NEW_STATUS : null,
    "planned",
  );
  const status = order.includes(statusDraft as ProjectStatus)
    ? (statusDraft as ProjectStatus)
    : "planned";
  const briefTask = briefing
    ? (tasks.find((task) => task.id === briefing) ?? null)
    : null;
  const [briefDraft, setBriefDraft, clearBrief] = useDraft(
    briefing ? taskBriefKey(briefing) : null,
    briefTask?.brief ?? "",
  );
  const completingTask = completing
    ? (tasks.find((task) => task.id === completing) ?? null)
    : null;
  const [taskOutcome, setTaskOutcome, clearTaskOutcome] = useDraft(
    completing ? taskOutcomeKey(completing) : null,
    completingTask?.outcome ?? "",
  );
  const formDirty =
    formMode !== null &&
    (title !== baseTitle ||
      outcome !== baseOutcome ||
      (createMode && status !== "planned"));
  const briefDirty = !!briefTask && briefDraft !== briefTask.brief;
  const completionDirty =
    !!completingTask && taskOutcome !== completingTask.outcome;
  const dirty = formDirty || briefDirty || completionDirty;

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
    setFormMode("create");
    DraftStore.set(FORM_KEY, "create");
    setError("");
  }
  function startEdit(project: Project) {
    setSelectedId(project.id);
    DraftStore.set(SELECTED_KEY, project.id);
    setFormMode("edit");
    DraftStore.set(FORM_KEY, "edit:" + project.id);
  }
  function closeForm() {
    if (createMode) {
      clearTitle();
      clearOutcome();
      clearStatus();
    } else if (editMode) {
      clearTitle();
      clearOutcome();
    }
    setFormMode(null);
    DraftStore.clear(FORM_KEY);
  }
  function select(project: Project) {
    setSelectedId(project.id);
    DraftStore.set(SELECTED_KEY, project.id);
    setFormMode(null);
    DraftStore.clear(FORM_KEY);
    setCompleting(null);
    setBriefing(null);
    setNoteForm(false);
    setMessage("");
    setUndo(null);
  }
  async function submit() {
    await action(async () => {
      if (createMode) {
        const project = await api.createProject({
          title,
          outcome,
          status,
          taskIds: [],
          notePaths: [],
        });
        setSelectedId(project.id);
        DraftStore.set(SELECTED_KEY, project.id);
        clearTitle();
        clearOutcome();
        clearStatus();
      } else if (editMode && selected) {
        await api.updateProject(selected, { title, outcome });
        clearTitle();
        clearOutcome();
      } else {
        return;
      }
      setFormMode(null);
      DraftStore.clear(FORM_KEY);
    });
  }
  async function setProjectStatus(next: ProjectStatus) {
    if (!selected || next === selected.status || selected.archivedAt) return;
    if (next === "completed" && !selected.outcome.trim()) {
      startEdit(selected);
      setError("Add an outcome before completing this project.");
      return;
    }
    await action(async () => {
      await api.updateProject(selected, { status: next });
    });
  }
  async function archive(project: Project) {
    await action(async () => {
      const archived = await api.archiveProject(project);
      setUndo(archived);
      setMessage("Project archived. Hidden from the default list.");
    });
  }
  async function restore(project: Project) {
    await action(async () => {
      const restored = await api.restoreProject(project);
      setSelectedId(restored.id);
      DraftStore.set(SELECTED_KEY, restored.id);
      setShowArchived(true);
      setMessage("Project restored.");
    });
  }
  function requestRemove(project: Project) {
    deleteReturnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setPendingDelete(project);
  }
  async function remove(project: Project) {
    await action(async () => {
      await api.deleteProject(project);
      setSelectedId(null);
      DraftStore.clear(SELECTED_KEY);
      setMessage("Project deleted. Tasks and notes remain.");
    });
  }
  async function addTask() {
    if (!selected || !taskTitle.trim()) return;
    await action(async () => {
      const result = await api.addTaskToProject(selected, taskTitle.trim());
      setSelectedId(result.project.id);
      DraftStore.set(SELECTED_KEY, result.project.id);
      setTaskTitle("");
      setMessage("Task added to Kanban.");
    });
  }
  async function saveBrief(task: Task) {
    if (!briefDraft.trim()) {
      setError("A brief is required before Ready.");
      return;
    }
    await action(async () => {
      const updated = await api.updateTask(task, { brief: briefDraft });
      setBriefing(null);
      clearBrief();
      if (updated.status === "inbox") setMessage("Brief saved.");
    });
  }
  async function advance(task: Task, next: "ready" | "doing") {
    await action(async () => {
      await api.updateTask(task, { status: next });
    });
  }
  async function completeTask(task: Task) {
    if (!taskOutcome.trim()) {
      setError("An outcome is required before Done.");
      return;
    }
    await action(async () => {
      await api.updateTask(task, {
        status: "done",
        outcome: taskOutcome,
      });
      setCompleting(null);
      clearTaskOutcome();
    });
  }
  async function unlinkTask(id: string) {
    if (!selected) return;
    await action(async () => {
      await api.updateProject(selected, {
        taskIds: selected.taskIds.filter((taskId) => taskId !== id),
      });
    });
  }
  async function linkTask() {
    if (!selected || !linkTaskId) return;
    await action(async () => {
      await api.updateProject(selected, {
        taskIds: [...selected.taskIds, linkTaskId],
      });
      setLinkTaskId("");
    });
  }
  async function linkNote() {
    if (!selected || !linkNotePath) return;
    await action(async () => {
      await api.updateProject(selected, {
        notePaths: [...selected.notePaths, linkNotePath],
      });
      setLinkNotePath("");
    });
  }
  async function unlinkNote(path: string) {
    if (!selected) return;
    await action(async () => {
      await api.updateProject(selected, {
        notePaths: selected.notePaths.filter((p) => p !== path),
      });
    });
  }
  function startNote(project: Project) {
    setNoteForm(true);
    setNotePath(`Projects/${slug(project.title)}.md`);
    setError("");
  }
  async function createNote() {
    if (!selected) return;
    await action(async () => {
      const result = await api.addNoteToProject(selected, notePath);
      setNoteForm(false);
      openNote(result.note.path);
    });
  }

  return (
    <section className="task-surface projects-surface">
      <div className="section-toolbar">
        <Badge variant="outline">Local project metadata</Badge>
        <span className="muted">
          Links stay references. Nothing is copied, synced or executed.
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => action(refresh)}
          disabled={busy}
        >
          Refresh projects
        </Button>
        <Button type="button" size="sm" disabled={busy} onClick={startCreate}>
          New project
        </Button>
      </div>
      {error && (
        <div role="alert" className="notice error">
          {error}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy}
            onClick={() => action(async () => {})}
          >
            Reload projects
          </Button>
        </div>
      )}
      {message && (
        <div role="status" className="notice success">
          {message}
          {undo && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy}
              onClick={() => restore(undo)}
            >
              Undo
            </Button>
          )}
        </div>
      )}
      {(createMode || editMode) && (
        <form
          className="task-form project-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div>
            <p className="eyebrow">
              {createMode ? "AN OUTCOME WITH CONTEXT" : "PROJECT DETAILS"}
            </p>
            <h2>{createMode ? "New project" : "Edit details"}</h2>
          </div>
          <label>
            Project title
            <Input
              value={title}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {createMode && (
            <label>
              Initial status
              <select
                className="task-select"
                value={status}
                onChange={(e) => setStatusDraft(e.target.value)}
              >
                {order.map((s) => (
                  <option key={s} value={s}>
                    {names[s]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="span-2">
            Outcome <small>Required before Completed</small>
            <Textarea
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
            />
          </label>
          <p className="muted span-2">
            A project links work that already exists. Add or link tasks and
            notes from the detail pane after saving.
          </p>
          <div className="button-row">
            <Button type="submit" size="sm" disabled={busy}>
              {createMode ? "Create project" : "Save project"}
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
        <p className="muted">Loading projects…</p>
      ) : projects.length ? (
        <div className="projects-layout">
          <aside className="project-list">
            <div className="project-list-head">
              <label className="sr-only" htmlFor="project-search">
                Filter projects
              </label>
              <Input
                id="project-search"
                className="search"
                placeholder="Filter projects…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="status-chips" role="group" aria-label="Status">
                {(["all", ...order] as const).map((s) => (
                  <Button
                    type="button"
                    key={s}
                    variant={filter === s ? "secondary" : "ghost"}
                    size="xs"
                    className={filter === s ? "selected" : ""}
                    aria-pressed={filter === s}
                    aria-label={"Filter: " + (s === "all" ? "All" : names[s])}
                    onClick={() => setFilter(s)}
                  >
                    {s === "all" ? "All" : names[s]}
                    <span>
                      {
                        projects.filter(
                          (p) =>
                            !p.archivedAt && (s === "all" || p.status === s),
                        ).length
                      }
                    </span>
                  </Button>
                ))}
              </div>
              <label className="archive-toggle">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                />
                Show archived ({archivedCount})
              </label>
            </div>
            <div className="project-list-items">
              {visible.length ? (
                visible.map((project) => {
                  const projectTasks = project.taskIds
                    .map((id) => tasks.find((task) => task.id === id))
                    .filter((task): task is Task => !!task);
                  const finished = projectTasks.filter(
                    (task) => task.status === "done",
                  ).length;
                  return (
                    <Button
                      type="button"
                      variant="ghost"
                      key={project.id}
                      className={
                        "project-list-item h-auto w-full flex-col items-start justify-start gap-1 whitespace-normal px-2.5 py-2.5 text-left" +
                        (selected?.id === project.id ? " active" : "")
                      }
                      aria-current={
                        selected?.id === project.id ? "true" : undefined
                      }
                      disabled={busy}
                      onClick={() => select(project)}
                    >
                      <strong>{project.title}</strong>
                      <small>
                        <span className={"status-dot " + project.status} />
                        {projectTasks.length
                          ? `${finished}/${projectTasks.length} tasks`
                          : "No tasks"}
                        {project.archivedAt ? " · archived" : ""}
                      </small>
                    </Button>
                  );
                })
              ) : (
                <p className="project-list-empty">
                  No projects match this filter.
                </p>
              )}
            </div>
          </aside>
          <article className="project-detail">
            {selected ? (
              <>
                <header className="project-detail-head">
                  <div>
                    <p className="eyebrow">
                      PROJECT · REV {selected.revision}
                      {selected.archivedAt ? " · ARCHIVED" : ""}
                    </p>
                    <h2>{selected.title}</h2>
                    <p className="project-meta">
                      <span>Edited {edited(selected.updatedAt)}</span>
                      <span>Created {edited(selected.createdAt)}</span>
                      {stale && (
                        <span className="warning-text">
                          Stale · {daysSince(selected.updatedAt)}d without
                          change
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="project-head-actions">
                    <div
                      className="segmented"
                      role="group"
                      aria-label="Project status"
                    >
                      {order.map((s) => (
                        <Button
                          type="button"
                          variant={
                            selected.status === s ? "secondary" : "ghost"
                          }
                          size="sm"
                          key={s}
                          className={selected.status === s ? "selected" : ""}
                          aria-pressed={selected.status === s}
                          disabled={busy || !!selected.archivedAt}
                          onClick={() => setProjectStatus(s)}
                        >
                          {names[s]}
                        </Button>
                      ))}
                    </div>
                    <div className="button-row">
                      {selected.archivedAt ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => restore(selected)}
                        >
                          Restore
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => archive(selected)}
                        >
                          Archive
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || !!selected.archivedAt}
                        onClick={() => startEdit(selected)}
                      >
                        Edit details
                      </Button>
                    </div>
                  </div>
                </header>
                <div
                  className={
                    selected.outcome
                      ? "project-outcome"
                      : "project-outcome empty"
                  }
                >
                  {selected.outcome ||
                    "No outcome yet. Say what this project should reach, then set it Active."}
                </div>
                <div className="project-callout">
                  <span className="micro">NEXT ACTION</span>
                  {nextTask ? (
                    <>
                      <strong>{nextTask.title}</strong>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => openWork(nextTask)}
                      >
                        Open Work ↗
                      </Button>
                    </>
                  ) : (
                    <span className="muted">
                      {allLinkedDone
                        ? "All linked tasks are done — record the project outcome and complete it."
                        : inboxOnly
                          ? "Linked tasks are still in Inbox. Add a brief and move one to Ready before opening Work."
                          : linkedTasks.length
                            ? "No linked task is Ready or In progress. Prepare one before opening Work."
                            : "No next action yet. Add a task or link an existing one."}
                    </span>
                  )}
                </div>
                <section className="project-section">
                  <div className="project-section-head">
                    <h3>Tasks</h3>
                    <span className="count">
                      {done}/{linkedTasks.length}
                    </span>
                    <form
                      className="project-inline"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void addTask();
                      }}
                    >
                      <label className="sr-only" htmlFor="new-task-title">
                        New task title
                      </label>
                      <Input
                        id="new-task-title"
                        placeholder="Add a task…"
                        value={taskTitle}
                        disabled={busy || !!selected.archivedAt}
                        onChange={(e) => setTaskTitle(e.target.value)}
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={
                          busy || !!selected.archivedAt || !taskTitle.trim()
                        }
                      >
                        Add task
                      </Button>
                    </form>
                  </div>
                  {selected.taskIds.length ? (
                    selected.taskIds.map((id) => {
                      const task = tasks.find((t) => t.id === id);
                      if (!task)
                        return (
                          <div className="task-row" key={id}>
                            <span className="status-dot" />
                            <div className="task-row-title">
                              <span className="project-missing">
                                Missing task · {id.slice(0, 8)}
                              </span>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              className="danger-quiet"
                              aria-label="Unlink missing task"
                              onClick={() => unlinkTask(id)}
                            >
                              <X aria-hidden="true" />
                            </Button>
                          </div>
                        );
                      return (
                        <div key={id}>
                          <div className="task-row">
                            <span className={"status-dot " + task.status} />
                            <div className="task-row-title">
                              <span>{task.title}</span>
                              <small>
                                {task.status}
                                {task.status === "done" && task.outcome
                                  ? " · " + task.outcome
                                  : ""}
                              </small>
                            </div>
                            {task.status === "inbox" && (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={busy || !!selected.archivedAt}
                                onClick={() => {
                                  setBriefing(task.id);
                                  setCompleting(null);
                                }}
                              >
                                {task.brief ? "Edit brief" : "Add brief"}
                              </Button>
                            )}
                            {task.status === "inbox" && task.brief && (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={busy || !!selected.archivedAt}
                                onClick={() => advance(task, "ready")}
                              >
                                Ready
                              </Button>
                            )}
                            {task.status === "ready" && (
                              <>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  disabled={busy || !!selected.archivedAt}
                                  onClick={() => advance(task, "doing")}
                                >
                                  Start
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  disabled={busy}
                                  onClick={() => openWork(task)}
                                >
                                  Open Work ↗
                                </Button>
                              </>
                            )}
                            {task.status === "doing" && (
                              <>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  disabled={busy || !!selected.archivedAt}
                                  onClick={() => {
                                    setCompleting(task.id);
                                    setBriefing(null);
                                  }}
                                >
                                  Complete…
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  disabled={busy}
                                  onClick={() => openWork(task)}
                                >
                                  Open Work ↗
                                </Button>
                              </>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              className="danger-quiet"
                              aria-label={"Unlink task " + task.title}
                              disabled={busy || !!selected.archivedAt}
                              onClick={() => unlinkTask(task.id)}
                            >
                              <X aria-hidden="true" />
                            </Button>
                          </div>
                          {briefing === task.id && (
                            <form
                              className="project-complete"
                              onSubmit={(e) => {
                                e.preventDefault();
                                void saveBrief(task);
                              }}
                            >
                              <label>
                                Brief for “{task.title}”
                                <Textarea
                                  autoFocus
                                  value={briefDraft}
                                  onChange={(e) =>
                                    setBriefDraft(e.target.value)
                                  }
                                />
                              </label>
                              <div className="button-row">
                                <Button type="submit" size="sm" disabled={busy}>
                                  Save brief
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setBriefing(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </form>
                          )}
                          {completing === task.id && (
                            <form
                              className="project-complete"
                              onSubmit={(e) => {
                                e.preventDefault();
                                void completeTask(task);
                              }}
                            >
                              <label>
                                Outcome for “{task.title}”
                                <Input
                                  autoFocus
                                  value={taskOutcome}
                                  onChange={(e) =>
                                    setTaskOutcome(e.target.value)
                                  }
                                />
                              </label>
                              <div className="button-row">
                                <Button type="submit" size="sm" disabled={busy}>
                                  Mark done
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setCompleting(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </form>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <p className="project-missing">
                      No linked tasks yet. Add one above or link an existing
                      task.
                    </p>
                  )}
                  {!!linkableTasks.length && (
                    <div className="project-inline link-existing">
                      <label className="sr-only" htmlFor="link-task">
                        Link an existing task
                      </label>
                      <select
                        id="link-task"
                        className="task-select"
                        value={linkTaskId}
                        disabled={busy || !!selected.archivedAt}
                        onChange={(e) => setLinkTaskId(e.target.value)}
                      >
                        <option value="">Link an existing task…</option>
                        {linkableTasks.map((task) => (
                          <option key={task.id} value={task.id}>
                            {task.title} · {task.status}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || !linkTaskId || !!selected.archivedAt}
                        onClick={linkTask}
                      >
                        Link task
                      </Button>
                    </div>
                  )}
                </section>
                <section className="project-section">
                  <div className="project-section-head">
                    <h3>Notes</h3>
                    <span className="count">{selected.notePaths.length}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || !!selected.archivedAt}
                      onClick={() => startNote(selected)}
                    >
                      New note
                    </Button>
                  </div>
                  {noteForm && (
                    <form
                      className="project-complete"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void createNote();
                      }}
                    >
                      <label>
                        Note path
                        <Input
                          autoFocus
                          value={notePath}
                          onChange={(e) => setNotePath(e.target.value)}
                          placeholder="Projects/note.md"
                          required
                        />
                      </label>
                      <div className="button-row">
                        <Button type="submit" size="sm" disabled={busy}>
                          Create note
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setNoteForm(false)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  )}
                  {selected.notePaths.length ? (
                    selected.notePaths.map((path) => {
                      const exists = notes.some((note) => note.path === path);
                      return (
                        <div className="task-row" key={path}>
                          <FileText
                            className="note-glyph"
                            size={13}
                            aria-hidden="true"
                          />
                          <div className="task-row-title">
                            <span className="project-note">{path}</span>
                            {!exists && (
                              <small className="warning-text">
                                Missing note · stale reference
                              </small>
                            )}
                          </div>
                          {exists ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              disabled={busy}
                              onClick={() => openNote(path)}
                            >
                              Open in X ↗
                            </Button>
                          ) : (
                            <span className="project-missing">Missing</span>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            className="danger-quiet"
                            aria-label={"Unlink note " + path}
                            disabled={busy || !!selected.archivedAt}
                            onClick={() => unlinkNote(path)}
                          >
                            <X aria-hidden="true" />
                          </Button>
                        </div>
                      );
                    })
                  ) : (
                    <p className="project-missing">
                      No linked notes yet. Create one or link an existing note.
                    </p>
                  )}
                  {!!linkableNotes.length && (
                    <div className="project-inline link-existing">
                      <label className="sr-only" htmlFor="link-note">
                        Link an existing note
                      </label>
                      <select
                        id="link-note"
                        className="task-select"
                        value={linkNotePath}
                        disabled={busy || !!selected.archivedAt}
                        onChange={(e) => setLinkNotePath(e.target.value)}
                      >
                        <option value="">Link an existing note…</option>
                        {linkableNotes.map((note) => (
                          <option key={note.path} value={note.path}>
                            {note.path}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={
                          busy || !linkNotePath || !!selected.archivedAt
                        }
                        onClick={linkNote}
                      >
                        Link note
                      </Button>
                    </div>
                  )}
                </section>
                {selected.archivedAt && (
                  <div className="project-danger">
                    <span className="micro">ARCHIVED</span>
                    <p>
                      Archived projects are hidden by default and kept here
                      until you delete them. Deleting never touches tasks or
                      notes.
                    </p>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => requestRemove(selected)}
                    >
                      Delete permanently
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <div className="calm-empty">
                <span>◇</span>
                <h3>Nothing selected.</h3>
                <p>Adjust the filter or clear the search to find a project.</p>
              </div>
            )}
          </article>
        </div>
      ) : (
        <div className="calm-empty">
          <span>◇</span>
          <h3>No projects yet.</h3>
          <p>
            Give a piece of work an outcome, then link the tasks and notes that
            serve it.
          </p>
          <Button type="button" size="sm" onClick={startCreate}>
            Create the first project
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={!!pendingDelete}
        returnFocusTo={deleteReturnFocus.current}
        title="Delete this project?"
        description={`Permanently delete “${pendingDelete?.title ?? ""}”? Linked tasks and notes are not deleted.`}
        confirmLabel="Delete project"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const project = pendingDelete;
          setPendingDelete(null);
          if (project) void remove(project);
        }}
      />
    </section>
  );
}
