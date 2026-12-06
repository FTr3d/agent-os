import { randomUUID } from "node:crypto";
import type { Project, ProjectStatus } from "../shared/types.js";
import { ApiError, required, Store } from "./store.js";

export const projectStatuses: ProjectStatus[] = [
  "planned",
  "active",
  "paused",
  "completed",
];

function statusOf(value: unknown, fallback: ProjectStatus): ProjectStatus {
  if (value === undefined) return fallback;
  if (
    typeof value !== "string" ||
    !projectStatuses.includes(value as ProjectStatus)
  )
    throw new ApiError(
      400,
      "status must be planned, active, paused or completed",
    );
  return value as ProjectStatus;
}

// Links are references, never copies: they may outlive a renamed or trashed
// target, so existence is not required and stale IDs stay visible in the UI.
function references(value: unknown, name: string, fallback: string[]) {
  if (value === undefined) return fallback;
  if (
    !Array.isArray(value) ||
    value.length > 200 ||
    value.some((v) => typeof v !== "string" || !v.trim() || v.length > 240)
  )
    throw new ApiError(
      400,
      `${name} must be up to 200 nonempty path or id strings`,
    );
  return [...new Set(value.map((v) => (v as string).trim()))];
}

function text(value: unknown, fallback: string) {
  if (value === undefined) return fallback;
  if (typeof value !== "string") throw new ApiError(400, "Text required");
  return value;
}

export class Projects {
  constructor(private store: Store) {}
  list() {
    return this.store.json<Project[]>("projects", []);
  }
  async create(body: Record<string, unknown>) {
    const project: Project = {
      id: randomUUID(),
      title: required(body.title, "title"),
      outcome: text(body.outcome, ""),
      status: statusOf(body.status, "planned"),
      taskIds: references(body.taskIds, "taskIds", []),
      notePaths: references(body.notePaths, "notePaths", []),
      revision: 1,
    };
    if (project.status === "completed" && !project.outcome.trim())
      throw new ApiError(400, "An outcome is required before Completed");
    await this.store.putJson("projects", [...(await this.list()), project]);
    return project;
  }
  async update(id: string, body: Record<string, unknown>) {
    const projects = await this.list(),
      project = projects.find((p) => p.id === id);
    if (!project) throw new ApiError(404, "Project not found");
    if (body.revision !== project.revision)
      throw new ApiError(409, "Project changed. Refresh before retrying.");
    const next: Project = {
      ...project,
      title:
        body.title === undefined
          ? project.title
          : required(body.title, "title"),
      outcome: text(body.outcome, project.outcome),
      status: statusOf(body.status, project.status),
      taskIds: references(body.taskIds, "taskIds", project.taskIds),
      notePaths: references(body.notePaths, "notePaths", project.notePaths),
      revision: project.revision + 1,
    };
    if (next.status === "completed" && !next.outcome.trim())
      throw new ApiError(400, "An outcome is required before Completed");
    await this.store.putJson(
      "projects",
      projects.map((p) => (p.id === id ? next : p)),
    );
    return next;
  }
  async remove(id: string) {
    const projects = await this.list(),
      project = projects.find((p) => p.id === id);
    if (!project) throw new ApiError(404, "Project not found");
    await this.store.putJson(
      "projects",
      projects.filter((p) => p.id !== id),
    );
    // Removing a project never touches linked tasks, notes or trash.
    return { id: project.id };
  }
}
