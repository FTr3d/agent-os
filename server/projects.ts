import { randomUUID } from "node:crypto";
import type { Project, ProjectStatus } from "../shared/types.js";
import { ApiError, required, Store } from "./store.js";
import type { Tasks } from "./tasks.js";
import type { Recovery } from "./recovery.js";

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

const now = () => new Date().toISOString();

// Projects created before timestamps existed stay readable; the normalized
// shape is persisted on the next write.
function normalize(project: Project): Project {
  const created = project.createdAt ?? project.updatedAt ?? now();
  return {
    ...project,
    createdAt: created,
    updatedAt: project.updatedAt ?? created,
    archivedAt: project.archivedAt ?? null,
  };
}

export class Projects {
  constructor(
    private store: Store,
    private tasks: Tasks,
    private options: { recovery?: Recovery; workspaceId?: string } = {},
  ) {}
  async list() {
    const projects = await this.store.json<Project[]>("projects", []);
    return projects.map(normalize);
  }
  async get(id: string) {
    const project = (await this.list()).find((p) => p.id === id);
    if (!project) throw new ApiError(404, "Project not found");
    return project;
  }
  private async write(projects: Project[], next: Project) {
    await this.store.putJson(
      "projects",
      projects.map((p) => (p.id === next.id ? next : p)),
    );
    return next;
  }
  private checked(project: Project, expected: unknown) {
    if (expected !== project.revision)
      throw new ApiError(409, "Project changed. Refresh before retrying.");
    return project;
  }
  async create(body: Record<string, unknown>) {
    const stamp = now();
    const project: Project = {
      id: randomUUID(),
      title: required(body.title, "title"),
      outcome: text(body.outcome, ""),
      status: statusOf(body.status, "planned"),
      taskIds: references(body.taskIds, "taskIds", []),
      notePaths: references(body.notePaths, "notePaths", []),
      revision: 1,
      createdAt: stamp,
      updatedAt: stamp,
      archivedAt: null,
    };
    if (project.status === "completed" && !project.outcome.trim())
      throw new ApiError(400, "An outcome is required before Completed");
    await this.store.putJson("projects", [...(await this.list()), project]);
    return project;
  }
  async update(id: string, body: Record<string, unknown>) {
    const project = await this.get(id);
    this.checked(project, body.revision);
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
      updatedAt: now(),
    };
    if (next.status === "completed" && !next.outcome.trim())
      throw new ApiError(400, "An outcome is required before Completed");
    return this.write(await this.list(), next);
  }
  async addTask(id: string, body: Record<string, unknown>) {
    const project = await this.get(id);
    this.checked(project, body.revision);
    const task = await this.tasks.create({
      title: body.title,
      brief: body.brief,
    });
    const next: Project = {
      ...project,
      taskIds: [...new Set([...project.taskIds, task.id])],
      revision: project.revision + 1,
      updatedAt: now(),
    };
    await this.write(await this.list(), next);
    return { project: next, task };
  }
  async addNote(id: string, body: Record<string, unknown>) {
    const project = await this.get(id);
    this.checked(project, body.revision);
    const create = () =>
      this.store.create(
        body.path,
        typeof body.content === "string" ? body.content : "",
      );
    const note =
      this.options.recovery && this.options.workspaceId
        ? await this.options.recovery.mutate(
            this.options.workspaceId,
            { cause: "project:note:create", actor: "user" },
            create,
          )
        : await create();
    const next: Project = {
      ...project,
      notePaths: [...new Set([...project.notePaths, note.path])],
      revision: project.revision + 1,
      updatedAt: now(),
    };
    await this.write(await this.list(), next);
    return { project: next, note };
  }
  async setArchived(id: string, archived: boolean, expected: unknown) {
    const project = await this.get(id);
    this.checked(project, expected);
    if (!!project.archivedAt === archived) return project;
    const next: Project = {
      ...project,
      archivedAt: archived ? now() : null,
      revision: project.revision + 1,
      updatedAt: now(),
    };
    return this.write(await this.list(), next);
  }
  async remove(id: string) {
    const projects = await this.list(),
      project = await this.get(id);
    if (!project.archivedAt)
      throw new ApiError(400, "Archive the project before deleting it");
    await this.store.putJson(
      "projects",
      projects.filter((p) => p.id !== id),
    );
    // Removing a project never touches linked tasks, notes or trash.
    return { id: project.id };
  }
}
