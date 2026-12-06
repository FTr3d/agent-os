import type {
  Entry,
  Note,
  TrashItem,
  Task,
  Project,
  WorkResult,
} from "../shared/types";
import { createDemoApi } from "./demo";
export const isDemo = import.meta.env.VITE_DATA_MODE === "demo";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch("/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const invalid = () =>
    new ApiError(
      response.status,
      "API unavailable or invalid response. Start the local API, or rebuild the browser demo with VITE_DATA_MODE=demo.",
    );
  if (
    !response.headers
      .get("Content-Type")
      ?.toLowerCase()
      .includes("application/json")
  )
    throw invalid();
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw invalid();
  }
  if (data === null || typeof data !== "object") throw invalid();
  if (!response.ok)
    throw new ApiError(
      response.status,
      "error" in data && typeof data.error === "string"
        ? data.error
        : "Request failed",
    );
  return data as T;
}
export const httpApi = {
  entries: () => request<Entry[]>("/files"),
  note: (path: string) =>
    request<Note>("/file?path=" + encodeURIComponent(path)),
  create: (path: string, content = "") =>
    request<Note>("/files", "POST", { path, content }),
  folder: (path: string) => request<Entry>("/folders", "POST", { path }),
  save: (note: Note, content: string) =>
    request<Note>("/file", "PUT", {
      path: note.path,
      revision: note.revision,
      content,
    }),
  rename: (note: Note, to: string) =>
    request<Note>("/rename", "POST", {
      path: note.path,
      revision: note.revision,
      to,
    }),
  trash: (note: Note) =>
    request<TrashItem>("/trash", "POST", {
      path: note.path,
      revision: note.revision,
    }),
  trashList: () => request<TrashItem[]>("/trash"),
  restore: (id: string, to?: string) =>
    request<Note>("/restore", "POST", { id, to }),
  tasks: () => request<Task[]>("/tasks"),
  createTask: (title: string, brief: string) =>
    request<Task>("/tasks", "POST", { title, brief }),
  updateTask: (task: Task, changes: Partial<Task>) =>
    request<Task>("/tasks/" + task.id, "PATCH", {
      ...changes,
      revision: task.revision,
    }),
  simulate: (task: Task) =>
    request<WorkResult>("/tasks/" + task.id + "/simulate", "POST", {
      revision: task.revision,
    }),
  projects: () => request<Project[]>("/projects"),
  createProject: (input: ProjectInput) =>
    request<Project>("/projects", "POST", input),
  updateProject: (project: Project, changes: Partial<ProjectInput>) =>
    request<Project>("/projects/" + project.id, "PUT", {
      ...changes,
      revision: project.revision,
    }),
  addTaskToProject: (project: Project, title: string) =>
    request<{ project: Project; task: Task }>(
      "/projects/" + project.id + "/tasks",
      "POST",
      { title, revision: project.revision },
    ),
  addNoteToProject: (project: Project, path: string, content = "") =>
    request<{ project: Project; note: Note }>(
      "/projects/" + project.id + "/notes",
      "POST",
      { path, content, revision: project.revision },
    ),
  archiveProject: (project: Project) =>
    request<Project>("/projects/" + project.id + "/archive", "POST", {
      revision: project.revision,
    }),
  restoreProject: (project: Project) =>
    request<Project>("/projects/" + project.id + "/restore", "POST", {
      revision: project.revision,
    }),
  deleteProject: (project: Project) =>
    request<{ id: string }>("/projects/" + project.id, "DELETE"),
};

export type ProjectInput = {
  title: string;
  outcome: string;
  status: Project["status"];
  taskIds: string[];
  notePaths: string[];
};
// Resolve browser storage inside operations so blocked storage becomes a visible UI error.
export const api: typeof httpApi = isDemo
  ? createDemoApi({
      getItem: (key) => globalThis.localStorage.getItem(key),
      setItem: (key, value) => globalThis.localStorage.setItem(key, value),
    })
  : httpApi;
