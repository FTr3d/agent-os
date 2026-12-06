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
const tone: Record<ProjectStatus, string> = {
  planned: "neutral",
  active: "ready",
  paused: "warning",
  completed: "completed",
};

export function Projects({ openWork }: { openWork: (task: Task) => void }) {
  const [projects, setProjects] = useState<Project[]>([]),
    [tasks, setTasks] = useState<Task[]>([]),
    [notes, setNotes] = useState<Entry[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [create, setCreate] = useState(false),
    [edit, setEdit] = useState<Project | null>(null),
    [title, setTitle] = useState(""),
    [outcome, setOutcome] = useState(""),
    [status, setStatus] = useState<ProjectStatus>("planned"),
    [taskIds, setTaskIds] = useState<string[]>([]),
    [notePaths, setNotePaths] = useState<string[]>([]);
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
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function startCreate() {
    setEdit(null);
    setCreate(true);
    setTitle("");
    setOutcome("");
    setStatus("planned");
    setTaskIds([]);
    setNotePaths([]);
  }
  function startEdit(project: Project) {
    setCreate(false);
    setEdit(project);
    setTitle(project.title);
    setOutcome(project.outcome);
    setStatus(project.status);
    setTaskIds(project.taskIds);
    setNotePaths(project.notePaths);
  }
  function close() {
    setCreate(false);
    setEdit(null);
  }
  function toggle(list: string[], id: string) {
    return list.includes(id)
      ? list.filter((value) => value !== id)
      : [...list, id];
  }
  async function remove(project: Project) {
    if (
      !window.confirm(
        `Delete project “${project.title}”? Linked tasks and notes are not deleted.`,
      )
    )
      return;
    await action(async () => {
      await api.deleteProject(project);
    });
  }
  return (
    <section>
      <div className="section-toolbar">
        <div className="badge neutral">Local project metadata</div>
        <span className="muted">
          Links reference Hermes tasks and X notes. Nothing is copied or synced.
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
        </div>
      )}
      {(create || edit) && (
        <form
          className="task-form project-form"
          onSubmit={(e) => {
            e.preventDefault();
            void action(async () => {
              if (create)
                await api.createProject({
                  title,
                  outcome,
                  status,
                  taskIds,
                  notePaths,
                });
              else
                await api.updateProject(edit!, {
                  title,
                  outcome,
                  status,
                  taskIds,
                  notePaths,
                });
              close();
            });
          }}
        >
          <div>
            <p className="eyebrow">
              {create ? "AN OUTCOME WITH CONTEXT" : "PROJECT DETAILS"}
            </p>
            <h2>{create ? "New project" : "Shape the project"}</h2>
          </div>
          <label>
            Project title
            <input
              value={title}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Status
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
          <label className="span-2">
            Outcome <small>Required before Completed</small>
            <textarea
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
            />
          </label>
          <fieldset className="link-picker span-2">
            <legend>Linked tasks</legend>
            {tasks.length ? (
              tasks.map((task) => (
                <label className="link-option" key={task.id}>
                  <input
                    type="checkbox"
                    checked={taskIds.includes(task.id)}
                    onChange={() => setTaskIds(toggle(taskIds, task.id))}
                  />
                  <span>{task.title}</span>
                  <small>{task.status}</small>
                </label>
              ))
            ) : (
              <p className="muted">
                No tasks yet. Capture one in Kanban, then link it here.
              </p>
            )}
          </fieldset>
          <fieldset className="link-picker span-2">
            <legend>Linked notes</legend>
            {notes.length ? (
              notes.map((note) => (
                <label className="link-option" key={note.path}>
                  <input
                    type="checkbox"
                    checked={notePaths.includes(note.path)}
                    onChange={() => setNotePaths(toggle(notePaths, note.path))}
                  />
                  <span>{note.path}</span>
                </label>
              ))
            ) : (
              <p className="muted">
                No Markdown notes yet. Create one in X Workspace.
              </p>
            )}
          </fieldset>
          <p className="muted">
            A project links work that already exists. Deleting a project never
            deletes its tasks or notes; stale references stay visible.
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
        <div className="project-grid">
          {projects.map((project) => {
            const linked = project.taskIds
              .map((id) => tasks.find((task) => task.id === id))
              .filter((task): task is Task => !!task);
            const done = linked.filter((task) => task.status === "done").length;
            return (
              <article className="project-card" key={project.id}>
                <header>
                  <span className={"badge " + tone[project.status]}>
                    {names[project.status]}
                  </span>
                  <span className="count">rev {project.revision}</span>
                </header>
                <h2>{project.title}</h2>
                <p>
                  {project.outcome ||
                    "No outcome recorded yet. Say what this project should reach."}
                </p>
                <div className="project-links">
                  <div>
                    <span className="micro">TASKS</span>
                    {project.taskIds.length ? (
                      project.taskIds.map((id) => {
                        const task = tasks.find((t) => t.id === id);
                        if (!task)
                          return (
                            <span className="project-missing" key={id}>
                              Missing task · {id.slice(0, 8)}
                            </span>
                          );
                        return ["ready", "doing"].includes(task.status) ? (
                          <button
                            className="link-button"
                            key={id}
                            disabled={busy}
                            title="Open in Work"
                            onClick={() => openWork(task)}
                          >
                            {task.title}
                            <small>{task.status} ↗</small>
                          </button>
                        ) : (
                          <span className="project-task" key={id}>
                            {task.title}
                            <small>{task.status}</small>
                          </span>
                        );
                      })
                    ) : (
                      <span className="project-missing">No linked tasks</span>
                    )}
                  </div>
                  <div>
                    <span className="micro">NOTES</span>
                    {project.notePaths.length ? (
                      project.notePaths.map((path) => (
                        <span className="project-note" key={path}>
                          {path}
                        </span>
                      ))
                    ) : (
                      <span className="project-missing">No linked notes</span>
                    )}
                  </div>
                </div>
                <footer className="task-actions">
                  <span className="project-progress">
                    {linked.length
                      ? `${done} of ${linked.length} linked tasks done`
                      : "References only"}
                  </span>
                  <button disabled={busy} onClick={() => startEdit(project)}>
                    Edit project
                  </button>
                  <button
                    className="danger-quiet"
                    disabled={busy}
                    onClick={() => remove(project)}
                  >
                    Delete
                  </button>
                </footer>
              </article>
            );
          })}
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
