export type Entry = { path: string; kind: "file" | "folder" };
export type Note = { path: string; content: string; revision: string };
export type TrashItem = Note & { id: string; deletedAt: string };
export type TaskStatus = "inbox" | "ready" | "doing" | "done";
export type Task = {
  id: string;
  title: string;
  brief: string;
  status: TaskStatus;
  outcome: string;
  revision: number;
};
export type ProjectStatus = "planned" | "active" | "paused" | "completed";
export type Project = {
  id: string;
  title: string;
  outcome: string;
  status: ProjectStatus;
  taskIds: string[];
  notePaths: string[];
  revision: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};
export type WorkResult = {
  taskId: string;
  title: string;
  brief: string;
  output: string;
  simulated: true;
};
