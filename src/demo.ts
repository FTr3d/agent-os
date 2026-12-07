import type {
  Entry,
  Note,
  Project,
  ProjectStatus,
  Task,
  TrashItem,
} from "../shared/types";

export const DEMO_STORAGE_KEY = "agent-os-demo-v1";
export type DemoStorage = Pick<Storage, "getItem" | "setItem">;
type ProjectInput = Pick<
  Project,
  "title" | "outcome" | "status" | "taskIds" | "notePaths"
>;
const statuses: ProjectStatus[] = ["planned", "active", "paused", "completed"];
type State = {
  version: 3;
  notes: Note[];
  folders: string[];
  trash: TrashItem[];
  tasks: Task[];
  projects: Project[];
};
function failure(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
const revision = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86400000).toISOString();
function fixture(): State {
  return {
    version: 3,
    folders: ["Notes"],
    trash: [],
    notes: [
      {
        path: "Notes/Welcome.md",
        content:
          "# Welcome to the browser demo\n\nThese are sample notes, not your real X. Edits stay in this browser only. No agent or filesystem is connected.",
        revision: revision(),
      },
    ],
    tasks: [
      {
        id: "demo-first-task",
        title: "Explore the sample workspace",
        brief:
          "Open the sample note, edit it, then try the simulated Work flow. No agent will run.",
        status: "ready",
        outcome: "",
        revision: 1,
      },
      {
        id: "demo-draft-task",
        title: "Sketch the project workspace",
        brief: "Sketch a detail pane with linked tasks and notes.",
        status: "doing",
        outcome: "",
        revision: 1,
      },
      {
        id: "demo-done-task",
        title: "Pick a first project",
        brief: "Choose one sample project to explore.",
        status: "done",
        outcome: "Chose the sample project",
        revision: 2,
      },
    ],
    projects: [
      {
        id: "demo-first-project",
        title: "Get oriented in Agent OS",
        outcome: "A working project that links a sample task and a sample note",
        status: "active",
        taskIds: ["demo-first-task", "demo-done-task"],
        notePaths: ["Notes/Welcome.md"],
        revision: 1,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(1),
        archivedAt: null,
      },
      {
        id: "demo-planned-project",
        title: "Plan the first working week",
        outcome: "",
        status: "planned",
        taskIds: [],
        notePaths: [],
        revision: 1,
        createdAt: daysAgo(3),
        updatedAt: daysAgo(3),
        archivedAt: null,
      },
      {
        id: "demo-stale-project",
        title: "Tidy the sample workspace",
        outcome: "A clean sample set to explore",
        status: "active",
        taskIds: ["demo-draft-task"],
        notePaths: [],
        revision: 1,
        createdAt: daysAgo(30),
        updatedAt: daysAgo(21),
        archivedAt: null,
      },
    ],
  };
}
export function createDemoApi(storage: DemoStorage) {
  function write(state: State) {
    try {
      storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    } catch {
      failure(
        507,
        "Browser storage is full or unavailable. Enable storage or free space; your edit was not saved.",
      );
    }
  }
  function validState(value: unknown): value is State {
    if (!value || typeof value !== "object") return false;
    const s = value as State;
    const validPath = (p: unknown, note = false) => {
      try {
        pathCheck(p as string, note);
        return true;
      } catch {
        return false;
      }
    };
    const validDate = (v: unknown) =>
      typeof v === "string" && Number.isFinite(Date.parse(v));
    const note = (n: Note) =>
      n &&
      validPath(n.path, true) &&
      typeof n.content === "string" &&
      typeof n.revision === "string" &&
      !!n.revision;
    const link = (v: unknown) =>
      typeof v === "string" && !!v.trim() && v.length <= 240;
    const links = (v: unknown) =>
      Array.isArray(v) &&
      v.length <= 200 &&
      v.every(link) &&
      new Set(v).size === v.length;
    if (
      s.version !== 3 ||
      !Array.isArray(s.notes) ||
      !s.notes.every(note) ||
      !Array.isArray(s.folders) ||
      !s.folders.every((p) => validPath(p)) ||
      !Array.isArray(s.trash) ||
      !s.trash.every(
        (t) =>
          note(t) &&
          typeof t.id === "string" &&
          !!t.id &&
          typeof t.deletedAt === "string" &&
          Number.isFinite(Date.parse(t.deletedAt)),
      ) ||
      !Array.isArray(s.tasks) ||
      !s.tasks.every(
        (t) =>
          t &&
          typeof t.id === "string" &&
          !!t.id &&
          typeof t.title === "string" &&
          !!t.title.trim() &&
          typeof t.brief === "string" &&
          typeof t.outcome === "string" &&
          ["inbox", "ready", "doing", "done"].includes(t.status) &&
          Number.isSafeInteger(t.revision) &&
          t.revision > 0 &&
          (t.status === "inbox" || !!t.brief.trim()) &&
          (t.status !== "done" || !!t.outcome.trim()),
      ) ||
      !Array.isArray(s.projects) ||
      !s.projects.every(
        (p) =>
          p &&
          typeof p.id === "string" &&
          !!p.id &&
          typeof p.title === "string" &&
          !!p.title.trim() &&
          typeof p.outcome === "string" &&
          statuses.includes(p.status) &&
          Number.isSafeInteger(p.revision) &&
          p.revision > 0 &&
          links(p.taskIds) &&
          links(p.notePaths) &&
          validDate(p.createdAt) &&
          validDate(p.updatedAt) &&
          (p.archivedAt === null || validDate(p.archivedAt)) &&
          (p.status !== "completed" || !!p.outcome.trim()),
      )
    )
      return false;
    const paths = [...s.folders, ...s.notes.map((n) => n.path)];
    return (
      new Set(paths).size === paths.length &&
      new Set(s.tasks.map((t) => t.id)).size === s.tasks.length &&
      new Set(s.trash.map((t) => t.id)).size === s.trash.length &&
      new Set(s.projects.map((p) => p.id)).size === s.projects.length &&
      paths.every((p) => {
        const parent = p.split("/").slice(0, -1).join("/");
        return !parent || s.folders.includes(parent);
      })
    );
  }
  // Older previews stored fewer fields. Add them instead of discarding a
  // visitor's browser data: v1 → projects; v2 → timestamps and archive state.
  function migrate(value: unknown): unknown {
    if (!value || typeof value !== "object") return value;
    if ((value as { version?: unknown }).version === 1)
      value = { ...(value as object), version: 2, projects: [] };
    if ((value as { version?: unknown }).version === 2) {
      const projects = (value as { projects?: unknown }).projects;
      const created = stamp();
      return {
        ...(value as object),
        version: 3,
        projects: (Array.isArray(projects) ? projects : []).map((p) => {
          const project = p as Partial<Project>;
          return {
            ...project,
            createdAt: project.createdAt ?? created,
            updatedAt: project.updatedAt ?? project.createdAt ?? created,
            archivedAt: project.archivedAt ?? null,
          };
        }),
      };
    }
    return value;
  }
  function read(): State {
    let raw: string | null;
    try {
      raw = storage.getItem(DEMO_STORAGE_KEY);
    } catch {
      return failure(
        503,
        "Browser storage is unavailable. Enable site storage to use this demo.",
      );
    }
    if (raw !== null) {
      let state: unknown;
      try {
        state = migrate(JSON.parse(raw));
      } catch {
        failure(
          422,
          "Demo data is invalid. Export the stored value before removing agent-os-demo-v1 in browser developer tools to reset.",
        );
      }
      if (!validState(state))
        failure(
          422,
          "Demo data is invalid or uses an unsupported version. Export it before removing agent-os-demo-v1 in browser developer tools to reset.",
        );
      return state;
    }
    const state = fixture();
    write(state);
    return state;
  }
  function pathCheck(path: string, note = false) {
    if (
      typeof path !== "string" ||
      !path ||
      path
        .split("/")
        .some(
          (p) => !p || p.startsWith(".") || /[\\\\\x00-\x1f\x7f]/.test(p),
        ) ||
      (note && !path.endsWith(".md"))
    )
      failure(
        400,
        "Use a relative Markdown path without hidden or traversal segments",
      );
  }
  function free(s: State, path: string) {
    if (s.notes.some((n) => n.path === path) || s.folders.includes(path))
      failure(409, "Path already exists");
  }
  function parents(s: State, path: string) {
    const parts = path.split("/");
    parts.pop();
    for (let i = 1; i <= parts.length; i++) {
      const parent = parts.slice(0, i).join("/");
      if (s.notes.some((n) => n.path === parent))
        failure(409, "Parent is a note");
      if (!s.folders.includes(parent)) s.folders.push(parent);
    }
  }
  function currentTask(s: State, task: Task) {
    const t =
      s.tasks.find((t) => t.id === task.id) ?? failure(404, "Task not found");
    if (t.revision !== task.revision)
      failure(409, "Task changed. Refresh before retrying.");
    return t;
  }
  function currentProject(s: State, project: Project) {
    const p =
      s.projects.find((p) => p.id === project.id) ??
      failure(404, "Project not found");
    if (p.revision !== project.revision)
      failure(409, "Project changed. Refresh before retrying.");
    return p;
  }
  function links(value: unknown) {
    if (
      !Array.isArray(value) ||
      value.length > 200 ||
      value.some((v) => typeof v !== "string" || !v.trim() || v.length > 240)
    )
      failure(400, "Links must be up to 200 nonempty references");
    return [...new Set(value.map((v) => (v as string).trim()))];
  }
  function current(s: State, note: Note) {
    const found =
      s.notes.find((n) => n.path === note.path) ??
      failure(404, "Note not found");
    if (found.revision !== note.revision)
      failure(409, "Note changed. Reload before retrying.");
    return found;
  }
  return {
    async tasks(): Promise<Task[]> {
      return read().tasks;
    },
    async createTask(title: string, brief: string): Promise<Task> {
      if (!title.trim()) failure(400, "title is required");
      const s = read(),
        task: Task = {
          id: revision(),
          title,
          brief,
          status: "inbox",
          outcome: "",
          revision: 1,
        };
      s.tasks.push(task);
      write(s);
      return task;
    },
    async updateTask(task: Task, changes: Partial<Task>): Promise<Task> {
      const s = read(),
        t = currentTask(s, task),
        status = changes.status ?? t.status;
      const allowed: Record<Task["status"], Task["status"][]> = {
        inbox: ["inbox", "ready"],
        ready: ["ready", "inbox", "doing"],
        doing: ["doing", "ready", "done"],
        done: ["done", "ready"],
      };
      if (!allowed[t.status].includes(status))
        failure(400, "Invalid task transition");
      const next = {
        ...t,
        title: changes.title ?? t.title,
        brief: changes.brief ?? t.brief,
        outcome: changes.outcome ?? t.outcome,
        status,
        revision: t.revision + 1,
      };
      if (!next.title.trim()) failure(400, "title is required");
      if (status !== "inbox" && !next.brief.trim())
        failure(400, "A brief is required before Ready");
      if (status === "done" && !next.outcome.trim())
        failure(400, "An outcome is required before Done");
      s.tasks = s.tasks.map((x) => (x.id === t.id ? next : x));
      write(s);
      return next;
    },
    async simulate(task: Task): Promise<import("../shared/types").WorkResult> {
      const t = currentTask(read(), task);
      if (!["ready", "doing"].includes(t.status))
        failure(400, "Move the task to Ready first");
      return {
        taskId: t.id,
        title: t.title,
        brief: t.brief,
        simulated: true,
        output: `SIMULATION — no agent ran and no files were changed.\n\nTask: ${t.title}\nBrief: ${t.brief}\n\nInspect the sample notes and record your own manually verified outcome. This browser demo has no filesystem, model or Hermes connection.`,
      };
    },
    async projects(): Promise<Project[]> {
      return read().projects;
    },
    async createProject(input: ProjectInput): Promise<Project> {
      if (typeof input.title !== "string" || !input.title.trim())
        failure(400, "title is required");
      if (!statuses.includes(input.status)) failure(400, "Invalid status");
      const s = read(),
        created = stamp(),
        project: Project = {
          id: revision(),
          title: input.title,
          outcome: typeof input.outcome === "string" ? input.outcome : "",
          status: input.status,
          taskIds: links(input.taskIds),
          notePaths: links(input.notePaths),
          revision: 1,
          createdAt: created,
          updatedAt: created,
          archivedAt: null,
        };
      if (project.status === "completed" && !project.outcome.trim())
        failure(400, "An outcome is required before Completed");
      s.projects.push(project);
      write(s);
      return project;
    },
    async updateProject(
      project: Project,
      changes: Partial<ProjectInput>,
    ): Promise<Project> {
      const s = read(),
        p = currentProject(s, project),
        status = changes.status ?? p.status;
      if (!statuses.includes(status)) failure(400, "Invalid status");
      const next: Project = {
        ...p,
        title: changes.title ?? p.title,
        outcome: changes.outcome ?? p.outcome,
        status,
        taskIds:
          changes.taskIds === undefined ? p.taskIds : links(changes.taskIds),
        notePaths:
          changes.notePaths === undefined
            ? p.notePaths
            : links(changes.notePaths),
        revision: p.revision + 1,
        updatedAt: stamp(),
      };
      if (!next.title.trim()) failure(400, "title is required");
      if (next.status === "completed" && !next.outcome.trim())
        failure(400, "An outcome is required before Completed");
      s.projects = s.projects.map((x) => (x.id === p.id ? next : x));
      write(s);
      return next;
    },
    async addTaskToProject(
      project: Project,
      title: string,
    ): Promise<{ project: Project; task: Task }> {
      const s = read(),
        p = currentProject(s, project);
      if (typeof title !== "string" || !title.trim())
        failure(400, "title is required");
      const task: Task = {
        id: revision(),
        title,
        brief: "",
        status: "inbox",
        outcome: "",
        revision: 1,
      };
      const next: Project = {
        ...p,
        taskIds: [...new Set([...p.taskIds, task.id])],
        revision: p.revision + 1,
        updatedAt: stamp(),
      };
      s.tasks.push(task);
      s.projects = s.projects.map((x) => (x.id === p.id ? next : x));
      write(s);
      return { project: next, task };
    },
    async addNoteToProject(
      project: Project,
      path: string,
      content = "",
    ): Promise<{ project: Project; note: Note }> {
      const s = read(),
        p = currentProject(s, project);
      pathCheck(path, true);
      free(s, path);
      parents(s, path);
      const note = { path, content, revision: revision() };
      const next: Project = {
        ...p,
        notePaths: [...new Set([...p.notePaths, note.path])],
        revision: p.revision + 1,
        updatedAt: stamp(),
      };
      s.notes.push(note);
      s.projects = s.projects.map((x) => (x.id === p.id ? next : x));
      write(s);
      return { project: next, note };
    },
    async archiveProject(project: Project): Promise<Project> {
      const s = read(),
        p = currentProject(s, project);
      if (p.archivedAt) return p;
      const next: Project = {
        ...p,
        archivedAt: stamp(),
        revision: p.revision + 1,
        updatedAt: stamp(),
      };
      s.projects = s.projects.map((x) => (x.id === p.id ? next : x));
      write(s);
      return next;
    },
    async restoreProject(project: Project): Promise<Project> {
      const s = read(),
        p = currentProject(s, project);
      if (!p.archivedAt) return p;
      const next: Project = {
        ...p,
        archivedAt: null,
        revision: p.revision + 1,
        updatedAt: stamp(),
      };
      s.projects = s.projects.map((x) => (x.id === p.id ? next : x));
      write(s);
      return next;
    },
    async deleteProject(project: Project): Promise<{ id: string }> {
      const s = read(),
        p = currentProject(s, project);
      if (!p.archivedAt) failure(400, "Archive the project before deleting it");
      s.projects = s.projects.filter((x) => x.id !== p.id);
      write(s);
      return { id: p.id };
    },
    async folder(path: string): Promise<Entry> {
      pathCheck(path);
      const s = read();
      free(s, path);
      const parent = path.split("/").slice(0, -1).join("/");
      if (parent && !s.folders.includes(parent))
        failure(404, "Parent folder not found");
      s.folders.push(path);
      write(s);
      return { path, kind: "folder" };
    },
    async rename(note: Note, to: string): Promise<Note> {
      pathCheck(to, true);
      const s = read(),
        n = current(s, note);
      free(s, to);
      parents(s, to);
      n.path = to;
      n.revision = revision();
      write(s);
      return n;
    },
    async trash(note: Note): Promise<TrashItem> {
      const s = read(),
        n = current(s, note);
      const item = {
        ...n,
        id: revision(),
        deletedAt: new Date().toISOString(),
      };
      s.trash.push(item);
      s.notes = s.notes.filter((x) => x.path !== n.path);
      write(s);
      return item;
    },
    async trashList(): Promise<TrashItem[]> {
      return read().trash;
    },
    async restore(id: string, to?: string): Promise<Note> {
      const s = read(),
        item =
          s.trash.find((t) => t.id === id) ??
          failure(404, "Trash item not found");
      const path = to ?? item.path;
      pathCheck(path, true);
      free(s, path);
      parents(s, path);
      const n = { path, content: item.content, revision: revision() };
      s.notes.push(n);
      s.trash = s.trash.filter((t) => t.id !== id);
      write(s);
      return n;
    },
    async entries(): Promise<Entry[]> {
      const s = read();
      return [
        ...s.folders.map((path) => ({ path, kind: "folder" as const })),
        ...s.notes.map((n) => ({ path: n.path, kind: "file" as const })),
      ];
    },
    async note(path: string): Promise<Note> {
      return (
        read().notes.find((n) => n.path === path) ??
        failure(404, "Note not found")
      );
    },
    async create(path: string, content = ""): Promise<Note> {
      pathCheck(path, true);
      const s = read();
      free(s, path);
      parents(s, path);
      const note = { path, content, revision: revision() };
      s.notes.push(note);
      write(s);
      return note;
    },
    async save(note: Note, content: string): Promise<Note> {
      const s = read(),
        current =
          s.notes.find((n) => n.path === note.path) ??
          failure(404, "Note not found");
      if (current.revision !== note.revision)
        failure(409, "Note changed. Reload before retrying.");
      current.content = content;
      current.revision = revision();
      write(s);
      return current;
    },
  };
}
