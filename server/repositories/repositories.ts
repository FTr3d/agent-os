import { promises as fs } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import type { Repository, RepositoryKind } from "../../shared/types.js";
import { ApiError } from "../workspace/files.js";
import { canonicalForCompare } from "../workspace/workspace.js";
import type { WorkspaceRegistry } from "../workspace/files.js";
import type { History } from "../workspace/history.js";

const REPOSITORIES_VERSION = 1;
const MAX_PATH_LENGTH = 240;

type StoredRepositories = {
  version: 1;
  repositories: Repository[];
};

function copyRepository(repository: Repository): Repository {
  return { ...repository };
}

/**
 * Reject traversal, controls and paths that would collide with app-owned
 * staging or Git metadata. The empty string is normalized to "../index".
 */
export function normalizeWorkspaceRelativePath(input: unknown): string {
  if (typeof input !== "string") throw new ApiError(400, "path is required");
  if (input.length > MAX_PATH_LENGTH)
    throw new ApiError(400, "path is too long");
  if (
    input.includes("\0") ||
    /[\u0000-\u001f\u007f-\u009f]/.test(input) ||
    input.includes("\\")
  )
    throw new ApiError(400, "path contains unsupported characters");
  if (input === "" || input === ".") return ".";
  if (isAbsolute(input) || /^[A-Za-z]:/.test(input))
    throw new ApiError(400, "path must be relative to the workspace");
  const segments = input.split("/");
  if (
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  )
    throw new ApiError(400, "path contains an unsafe segment");
  for (const segment of segments) {
    if (segment === ".git")
      throw new ApiError(
        400,
        "Git metadata cannot be registered as a workspace path",
      );
    if (segment.startsWith(".agent-os-clone-"))
      throw new ApiError(400, "path uses a reserved clone staging name");
  }
  return segments.join("/");
}

/** Resolve an existing directory inside a workspace without following links. */
export async function resolveContainedDirectory(
  workspaceRoot: string,
  input: unknown,
): Promise<string> {
  const path = normalizeWorkspaceRelativePath(input);
  const root = await fs.realpath(workspaceRoot);
  let current = root;
  if (path !== "../index") {
    for (const segment of path.split("/")) {
      current = join(current, segment);
      let stat;
      try {
        stat = await fs.lstat(current);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT")
          throw new ApiError(404, "Repository path does not exist");
        throw e;
      }
      if (stat.isSymbolicLink())
        throw new ApiError(400, "Repository paths cannot contain symlinks");
      if (!stat.isDirectory())
        throw new ApiError(400, "Repository path must be a directory");
    }
  }
  const resolved = await fs.realpath(current);
  const rel = relative(root, resolved);
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    throw new ApiError(400, "Repository path escapes the workspace");
  return resolved;
}

/** Read-only repository detection: `.git` directory or pointer file. */
export async function detectRepository(
  directory: string,
): Promise<RepositoryKind | null> {
  const metadata = join(directory, ".git");
  let stat;
  try {
    stat = await fs.lstat(metadata);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  if (stat.isSymbolicLink())
    throw new ApiError(400, "Repository metadata cannot be a symlink");
  if (stat.isDirectory()) return "git-directory";
  if (stat.isFile()) {
    const handle = await fs.open(metadata, "r");
    try {
      const buffer = Buffer.alloc(8192);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const text = buffer.subarray(0, bytesRead).toString("utf8");
      if (!/^gitdir:\s*\S+/m.test(text))
        throw new ApiError(400, "The .git pointer file is not valid");
      return "git-file";
    } finally {
      await handle.close();
    }
  }
  throw new ApiError(
    400,
    "Repository metadata is neither a directory nor a pointer file",
  );
}

function validateStoredRepository(value: unknown): Repository {
  const record = value as Partial<Repository> | null;
  if (
    !record ||
    typeof record.id !== "string" ||
    !record.id ||
    typeof record.workspaceId !== "string" ||
    !record.workspaceId ||
    typeof record.path !== "string" ||
    !record.path ||
    typeof record.protected !== "boolean" ||
    (record.kind !== undefined &&
      record.kind !== "git-directory" &&
      record.kind !== "git-file")
  )
    throw new ApiError(500, "Repository registry data is invalid");
  return copyRepository(record as Repository);
}

/**
 * Repository discovery is separate from the workspace registry: the legacy
 * `workspaces.json` file is never rewritten by this feature.
 */
export class Repositories {
  private readonly dataRoot: string;
  private readonly workspaces: WorkspaceRegistry;
  private readonly history?: History;
  private repositories = new Map<string, Repository>();
  private mutationChain: Promise<unknown> = Promise.resolve();

  constructor(
    dataRoot: string,
    workspaces: WorkspaceRegistry,
    options: { history?: History } = {},
  ) {
    this.dataRoot = resolve(dataRoot);
    this.workspaces = workspaces;
    this.history = options.history;
  }

  private withMutation<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.mutationChain;
    const next = previous.catch(() => {}).then(task);
    this.mutationChain = next;
    return next;
  }

  private storageFile(): string {
    return join(this.dataRoot, "state", "repositories.json");
  }

  async init(): Promise<void> {
    this.repositories.clear();
    let raw: string;
    try {
      raw = await fs.readFile(this.storageFile(), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw e;
    }
    let stored: StoredRepositories;
    try {
      stored = JSON.parse(raw) as StoredRepositories;
    } catch {
      throw new ApiError(500, "Repository registry data is invalid");
    }
    if (
      stored?.version !== REPOSITORIES_VERSION ||
      !Array.isArray(stored.repositories)
    )
      throw new ApiError(500, "Repository registry data is invalid");
    for (const value of stored.repositories) {
      const repository = validateStoredRepository(value);
      if (this.repositories.has(repository.id))
        throw new ApiError(500, "Repository registry has duplicate ids");
      this.repositories.set(repository.id, repository);
    }
  }

  listRepositories(workspaceId: string): Repository[] {
    this.workspaces.get(workspaceId);
    return [...this.repositories.values()]
      .filter((repository) => repository.workspaceId === workspaceId)
      .sort((a, b) => a.path.localeCompare(b.path))
      .map(copyRepository);
  }

  get(repositoryId: string): Repository {
    const repository = this.repositories.get(repositoryId);
    if (!repository) throw new ApiError(404, "Repository not found");
    return copyRepository(repository);
  }

  async registerRepository(
    workspaceId: string,
    pathInput: unknown,
  ): Promise<Repository> {
    return this.withMutation(async () => {
      const workspace = this.workspaces.get(workspaceId);
      const path = normalizeWorkspaceRelativePath(pathInput);
      const absolute = await resolveContainedDirectory(workspace.root, path);
      const kind = await detectRepository(absolute);
      if (!kind)
        throw new ApiError(400, "The selected folder is not a Git repository");

      let repository = [...this.repositories.values()].find(
        (entry) => entry.workspaceId === workspaceId && entry.path === path,
      );
      if (!repository) {
        repository = {
          id: randomUUID(),
          workspaceId,
          path,
          // Protection is only claimed after a successful capture.
          protected: false,
          kind,
        };
        const next = new Map(this.repositories);
        next.set(repository.id, repository);
        await this.persist(next);
        this.repositories = next;
      }
      if (!(await this.capture(workspaceId, path))) {
        if (repository.protected) {
          repository = { ...repository, protected: false };
          const next = new Map(this.repositories);
          next.set(repository.id, repository);
          await this.persist(next);
          this.repositories = next;
        }
        return copyRepository(repository);
      }
      repository = { ...repository, protected: true };
      const next = new Map(this.repositories);
      next.set(repository.id, repository);
      await this.persist(next);
      this.repositories = next;
      return copyRepository(repository);
    });
  }

  /** Called only after a cloned destination has been atomically published. */
  async addPublishedClone(
    workspaceId: string,
    pathInput: unknown,
  ): Promise<Repository> {
    return this.withMutation(async () => {
      const workspace = this.workspaces.get(workspaceId);
      const path = normalizeWorkspaceRelativePath(pathInput);
      const absolute = await resolveContainedDirectory(workspace.root, path);
      const kind = await detectRepository(absolute);
      if (!kind)
        throw new ApiError(409, "Published clone has no readable Git metadata");
      for (const existing of this.repositories.values())
        if (existing.workspaceId === workspaceId && existing.path === path)
          return copyRepository(existing);
      const repository: Repository = {
        id: randomUUID(),
        workspaceId,
        path,
        // A failed post-publish checkpoint must never claim protection.
        protected: false,
        kind,
      };
      const next = new Map(this.repositories);
      next.set(repository.id, repository);
      await this.persist(next);
      this.repositories = next;
      return copyRepository(repository);
    });
  }

  async setProtected(
    repositoryId: string,
    protectedValue: boolean,
  ): Promise<Repository> {
    return this.withMutation(() =>
      this.setProtectedUnlocked(repositoryId, protectedValue),
    );
  }

  private async setProtectedUnlocked(
    repositoryId: string,
    protectedValue: boolean,
  ): Promise<Repository> {
    const repository = this.repositories.get(repositoryId);
    if (!repository) throw new ApiError(404, "Repository not found");
    if (repository.protected === protectedValue)
      return copyRepository(repository);
    const updated = { ...repository, protected: protectedValue };
    const next = new Map(this.repositories);
    next.set(repositoryId, updated);
    await this.persist(next);
    this.repositories = next;
    return copyRepository(updated);
  }

  /** A capture is required before `protected:true` may be reported. */
  private async capture(workspaceId: string, path: string): Promise<boolean> {
    if (!this.history) return false;
    try {
      const health = await this.history.health();
      if (!health.ok) return false;
      await this.history.checkpoint(workspaceId, {
        cause: "repository:register",
        actor: "user",
        label: path,
      });
      return true;
    } catch {
      return false;
    }
  }

  private async persist(repositories: Map<string, Repository>): Promise<void> {
    const file = this.storageFile();
    await fs.mkdir(join(this.dataRoot, "state"), { recursive: true });
    const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    const body: StoredRepositories = {
      version: REPOSITORIES_VERSION,
      repositories: [...repositories.values()].map(copyRepository),
    };
    try {
      await fs.writeFile(temp, JSON.stringify(body, null, 2) + "\n", {
        mode: 0o600,
      });
      await fs.rename(temp, file);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }
}

/** Canonical comparison helper shared with clone destination reservation. */
export async function canonicalDestination(
  workspaceRoot: string,
  path: string,
): Promise<string> {
  return canonicalForCompare(join(workspaceRoot, path));
}
