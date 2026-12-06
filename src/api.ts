import type { Entry, Note, TrashItem, Task, WorkResult } from "../shared/types";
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
  const data = await response.json();
  if (!response.ok)
    throw new ApiError(response.status, data.error ?? "Request failed");
  return data as T;
}
export const api = {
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
};
