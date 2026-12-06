import { useEffect, useState } from "react";
import type { Entry, Project, ProjectStatus, Task } from "../../shared/types";
import { api } from "../api";

const order: ProjectStatus[] = ["planned", "active", "paused", "completed"];
const names: Record<ProjectStatus, string> = {
  planned: "Planned",
  active: "Active",
  paused: "Paused",
  completed: "Completed",
};
const STALE_DAYS = 14;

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
    [selectedId, setSelectedId] = useState<string | null>(null),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState<"all" | ProjectStatus>("all"),
    [showArchived, setShowArchived] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [undo, setUndo] = useState<Project | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [create, setCreate] = useState(false),
    [edit, setEdit] = useState(false),
    [title, setTitle] = useState(""),
    [outcome, setOutcome] = useState(""),
    [status, setStatus] = useState<ProjectStatus>("planned"),
    [taskTitle, setTaskTitle] = useState(""),
    [taskOutcome, setTaskOutcome] = useState(""),
    [completing, setCompleting] = useState<string | null>(null),
    [briefing, setBriefing] = useState<string | null>(null),
    [briefDraft, setBriefDraft] = useState(""),
    [linkTaskId, setLinkTaskId] = useState(""),
    [linkNotePath, setLinkNotePath] = useState(""),
    [noteForm, setNoteForm] = useState(false),
    [notePath, setNotePath] = useState("");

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

  function startCreate() {
    setCreate(true);
    setEdit(false);
    setTitle("");
    setOutcome("");
    setStatus("planned");
    setError("");
  }
  function startEdit(project: Project) {
    setCreate(false);
    setEdit(true);
    setTitle(project.title);
    setOutcome(project.outcome);
  }
  function close() {
    setCreate(false);
    setEdit(false);
  }
  function select(project: Project) {
    setSelectedId(project.id);
    setCreate(false);
    setEdit(false);
    setCompleting(null);
    setBriefing(null);
    setNoteForm(false);
    setMessage("");
    setUndo(null);
  }
  async function submit() {
    await action(async () => {
      if (create) {
        const project = await api.createProject({
          title,
          outcome,
          status,
          taskIds: [],
          notePaths: [],
        });
        setSelectedId(project.id);
      } else if (selected) {
        await api.updateProject(selected, { title, outcome });
      }
      close();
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
      setShowArchived(true);
      setMessage("Project restored.");
    });
  }
  async function remove(project: Project) {
    if (
      !window.confirm(
        `Permanently delete “${project.title}”? Linked tasks and notes are not deleted.`,
      )
    )
      return;
    await action(async () => {
      await api.deleteProject(project);
      setSelectedId(null);
      setMessage("Project deleted. Tasks and notes remain.");
    });
  }
  async function addTask() {
    if (!selected || !taskTitle.trim()) return;
    await action(async () => {
      const result = await api.addTaskToProject(selected, taskTitle.trim());
      setSelectedId(result.project.id);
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
      setBriefDraft("");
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
      setTaskOutcome("");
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
    <section>
      <div className="section-toolbar">
        <div className="badge neutral">Local project metadata</div>
        <span className="muted">
          Links stay references. Nothing is copied, synced or executed.
        </span>
        <button onClick={() => action(refresh)} disabled={busy}>
          Refresh projects
        </button>
        <button className="primary" disabled={busy} onClick={startCreate}>
          New project
        </button>
      </div>
      {error && (
        <div role="alert" className="notice error">
          {error}
          <button disabled={busy} onClick={() => action(async () => {})}>
            Reload projects
          </button>
        </div>
      )}
      {message && (
        <div role="status" className="notice success">
          {message}
          {undo && (
            <button disabled={busy} onClick={() => restore(undo)}>
              Undo
            </button>
          )}
        </div>
      )}
      {(create || edit) && (
        <form
          className="task-form project-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div>
            <p className="eyebrow">
              {create ? "AN OUTCOME WITH CONTEXT" : "PROJECT DETAILS"}
            </p>
            <h2>{create ? "New project" : "Edit details"}</h2>
          </div>
          <label>
            Project title
            <input
              value={title}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {create && (
            <label>
              Initial status
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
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
            <textarea
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
            />
          </label>
          <p className="muted span-2">
            A project links work that already exists. Add or link tasks and
            notes from the detail pane after saving.
          </p>
          <div className="button-row">
            <button className="primary" disabled={busy}>
              {create ? "Create project" : "Save project"}
            </button>
            <button type="button" onClick={close}>
              Cancel
            </button>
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
              <input
                id="project-search"
                className="search"
                placeholder="Filter projects…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="status-chips" role="group" aria-label="Status">
                {(["all", ...order] as const).map((s) => (
                  <button
                    key={s}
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
                  </button>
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
                    <button
                      key={project.id}
                      className={
                        "project-list-item" +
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
                    </button>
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
                        <button
                          key={s}
                          className={selected.status === s ? "selected" : ""}
                          aria-pressed={selected.status === s}
                          disabled={busy || !!selected.archivedAt}
                          onClick={() => setProjectStatus(s)}
                        >
                          {names[s]}
                        </button>
                      ))}
                    </div>
                    <div className="button-row">
                      {selected.archivedAt ? (
                        <button
                          disabled={busy}
                          onClick={() => restore(selected)}
                        >
                          Restore
                        </button>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() => archive(selected)}
                        >
                          Archive
                        </button>
                      )}
                      <button
                        disabled={busy || !!selected.archivedAt}
                        onClick={() => startEdit(selected)}
                      >
                        Edit details
                      </button>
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
                      <button
                        disabled={busy}
                        onClick={() => openWork(nextTask)}
                      >
                        Open Work ↗
                      </button>
                    </>
                  ) : (
                    <span className="muted">
                      {linkedTasks.length
                        ? "All linked tasks are done — ready to complete?"
                        : "No next action. Add a task below."}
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
                      <input
                        id="new-task-title"
                        placeholder="Add a task…"
                        value={taskTitle}
                        disabled={busy || !!selected.archivedAt}
                        onChange={(e) => setTaskTitle(e.target.value)}
                      />
                      <button
                        className="primary"
                        disabled={
                          busy || !!selected.archivedAt || !taskTitle.trim()
                        }
                      >
                        Add task
                      </button>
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
                            <button
                              className="danger-quiet"
                              aria-label="Unlink missing task"
                              onClick={() => unlinkTask(id)}
                            >
                              ×
                            </button>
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
                              <button
                                disabled={busy || !!selected.archivedAt}
                                onClick={() => {
                                  setBriefing(task.id);
                                  setBriefDraft(task.brief);
                                  setCompleting(null);
                                }}
                              >
                                {task.brief ? "Edit brief" : "Add brief"}
                              </button>
                            )}
                            {task.status === "inbox" && task.brief && (
                              <button
                                disabled={busy || !!selected.archivedAt}
                                onClick={() => advance(task, "ready")}
                              >
                                Ready
                              </button>
                            )}
                            {task.status === "ready" && (
                              <>
                                <button
                                  disabled={busy || !!selected.archivedAt}
                                  onClick={() => advance(task, "doing")}
                                >
                                  Start
                                </button>
                                <button
                                  disabled={busy}
                                  onClick={() => openWork(task)}
                                >
                                  Open Work ↗
                                </button>
                              </>
                            )}
                            {task.status === "doing" && (
                              <>
                                <button
                                  disabled={busy || !!selected.archivedAt}
                                  onClick={() => {
                                    setCompleting(task.id);
                                    setTaskOutcome("");
                                    setBriefing(null);
                                  }}
                                >
                                  Complete…
                                </button>
                                <button
                                  disabled={busy}
                                  onClick={() => openWork(task)}
                                >
                                  Open Work ↗
                                </button>
                              </>
                            )}
                            <button
                              className="danger-quiet"
                              aria-label={"Unlink task " + task.title}
                              disabled={busy || !!selected.archivedAt}
                              onClick={() => unlinkTask(task.id)}
                            >
                              ×
                            </button>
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
                                <textarea
                                  autoFocus
                                  value={briefDraft}
                                  onChange={(e) =>
                                    setBriefDraft(e.target.value)
                                  }
                                />
                              </label>
                              <div className="button-row">
                                <button className="primary" disabled={busy}>
                                  Save brief
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setBriefing(null)}
                                >
                                  Cancel
                                </button>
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
                                <input
                                  autoFocus
                                  value={taskOutcome}
                                  onChange={(e) =>
                                    setTaskOutcome(e.target.value)
                                  }
                                />
                              </label>
                              <div className="button-row">
                                <button className="primary" disabled={busy}>
                                  Mark done
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCompleting(null)}
                                >
                                  Cancel
                                </button>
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
                      <button
                        disabled={busy || !linkTaskId || !!selected.archivedAt}
                        onClick={linkTask}
                      >
                        Link task
                      </button>
                    </div>
                  )}
                </section>
                <section className="project-section">
                  <div className="project-section-head">
                    <h3>Notes</h3>
                    <span className="count">{selected.notePaths.length}</span>
                    <button
                      disabled={busy || !!selected.archivedAt}
                      onClick={() => startNote(selected)}
                    >
                      New note
                    </button>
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
                        <input
                          autoFocus
                          value={notePath}
                          onChange={(e) => setNotePath(e.target.value)}
                          placeholder="Projects/note.md"
                          required
                        />
                      </label>
                      <div className="button-row">
                        <button className="primary" disabled={busy}>
                          Create note
                        </button>
                        <button
                          type="button"
                          onClick={() => setNoteForm(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                  {selected.notePaths.length ? (
                    selected.notePaths.map((path) => {
                      const exists = notes.some((note) => note.path === path);
                      return (
                        <div className="task-row" key={path}>
                          <span className="note-glyph" aria-hidden="true">
                            ▤
                          </span>
                          <div className="task-row-title">
                            <span className="project-note">{path}</span>
                            {!exists && (
                              <small className="warning-text">
                                Missing note · stale reference
                              </small>
                            )}
                          </div>
                          {exists ? (
                            <button
                              disabled={busy}
                              onClick={() => openNote(path)}
                            >
                              Open in X ↗
                            </button>
                          ) : (
                            <span className="project-missing">Missing</span>
                          )}
                          <button
                            className="danger-quiet"
                            aria-label={"Unlink note " + path}
                            disabled={busy || !!selected.archivedAt}
                            onClick={() => unlinkNote(path)}
                          >
                            ×
                          </button>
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
                      <button
                        disabled={
                          busy || !linkNotePath || !!selected.archivedAt
                        }
                        onClick={linkNote}
                      >
                        Link note
                      </button>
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
                    <button
                      className="danger-quiet"
                      disabled={busy}
                      onClick={() => remove(selected)}
                    >
                      Delete permanently
                    </button>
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
          <button onClick={startCreate}>Create the first project</button>
        </div>
      )}
    </section>
  );
}
