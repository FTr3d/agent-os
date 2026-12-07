import { promises as fs } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { Entry, Note, TrashItem } from "../shared/types.js";
import { ApiError, resolveContained, validateWorkspacePath } from "./files.js";
import { policyExclusion } from "./workspace.js";
export { ApiError };
export const required = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value.trim())
    throw new ApiError(400, `${name} is required`);
  return value;
};
export const revision = (content: string) =>
  createHash("sha256").update(content).digest("hex");
export class Store {
  readonly root: string;
  readonly workspaceRoot: string;
  excludes: string[];
  constructor(
    root: string,
    options: { workspaceRoot?: string; excludes?: string[] } = {},
  ) {
    this.root = resolve(root);
    this.workspaceRoot = resolve(
      options.workspaceRoot ?? join(this.root, "workspace"),
    );
    this.excludes = options.excludes ?? [];
  }
  async init() {
    await fs.mkdir(this.root, { recursive: true });
    if ((await fs.lstat(this.root)).isSymbolicLink())
      throw new ApiError(400, "Data root cannot be a symlink");
    for (const dir of ["workspace", "state"]) {
      const p = dir === "workspace" ? this.workspaceRoot : join(this.root, dir);
      await fs.mkdir(p, { recursive: true });
      if ((await fs.lstat(p)).isSymbolicLink())
        throw new ApiError(400, "Storage cannot be a symlink");
    }
  }
  async assertStorage() {
    for (const p of [
      this.root,
      join(this.root, "state"),
      this.workspaceRoot,
    ]) {
      if ((await fs.lstat(p)).isSymbolicLink())
        throw new ApiError(400, "Storage symlinks are not supported");
    }
  }
  validate(input: unknown, markdown = true) {
    const path = required(input, "path");
    try {
      validateWorkspacePath(path, {
        maxLength: 240,
        markdown,
        allowDotfiles: false,
      });
    } catch {
      throw new ApiError(
        400,
        "Use a relative .md path without hidden or traversal segments",
      );
    }
    return path;
  }
  async safe(path: string) {
    return resolveContained(this.workspaceRoot, path);
  }
  async atomic(target: string, content: string) {
    const directory = dirname(target);
    await fs.mkdir(directory, { recursive: true });
    let mode = 0o600;
    try {
      const existing = await fs.lstat(target);
      if (existing.isSymbolicLink())
        throw new ApiError(400, "Symlinks are not supported");
      if (existing.isFile()) mode = existing.mode & 0o777;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const temp = target + "." + randomUUID() + ".tmp";
    let handle: import("node:fs/promises").FileHandle | null = null;
    try {
      handle = await fs.open(temp, "wx", mode);
      await handle.chmod(mode);
      await handle.writeFile(content);
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(temp, target);
      await this.fsyncDirectory(directory);
    } finally {
      if (handle) await handle.close().catch(() => {});
      await fs.rm(temp, { force: true });
    }
  }
  /** Durability is part of a protected write, not a best-effort extra. */
  private async fsyncDirectory(directory: string) {
    const handle = await fs.open(directory, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
  async read(input: unknown): Promise<Note> {
    const path = this.validate(input);
    const file = await this.safe(path);
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new ApiError(400, "Not a file");
    const content = await fs.readFile(file, "utf8");
    return { path, content, revision: revision(content) };
  }
  async list(): Promise<Entry[]> {
    const entries: Entry[] = [];
    const walk = async (relative: string) => {
      for (const e of await fs.readdir(
        join(this.workspaceRoot, relative),
        { withFileTypes: true },
      )) {
        if (e.name.startsWith(".") || e.isSymbolicLink()) continue;
        const path = relative ? relative + "/" + e.name : e.name;
        if (policyExclusion(path, "index", this.excludes)) continue;
        if (e.isDirectory()) {
          entries.push({ path, kind: "folder" });
          await walk(path);
        } else if (e.isFile() && e.name.endsWith(".md"))
          entries.push({ path, kind: "file" });
      }
    };
    await walk("");
    return entries.sort((a, b) => a.path.localeCompare(b.path));
  }
  /** Bounded content search over the indexed notes. */
  async search(
    query: string,
    limit = 40,
  ): Promise<{ path: string; line: number; snippet: string }[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const results: { path: string; line: number; snippet: string }[] = [];
    for (const entry of await this.list()) {
      if (entry.kind !== "file" || results.length >= limit) continue;
      const content = await fs.readFile(await this.safe(entry.path), "utf8");
      const lines = content.split("\n");
      for (let i = 0; i < lines.length && results.length < limit; i++) {
        const at = lines[i].toLowerCase().indexOf(q);
        if (at === -1) continue;
        const start = Math.max(0, at - 40);
        results.push({
          path: entry.path,
          line: i + 1,
          snippet: lines[i].slice(start, start + 140).trim(),
        });
      }
    }
    return results;
  }
  async daily(pattern: string) {
    const { dailyPath } = await import("./workspace.js");
    const path = dailyPath(pattern);
    try {
      return await this.read(path);
    } catch (e) {
      const missing =
        (e as ApiError).status === 404 ||
        (e as NodeJS.ErrnoException).code === "ENOENT";
      if (!missing) throw e;
      return this.create(path, `# ${path.split("/").pop()!.replace(".md", "")}\n\n`);
    }
  }
  async json<T>(name: string, fallback: T): Promise<T> {
    const path = join(this.root, "state", name + ".json");
    try {
      if ((await fs.lstat(path)).isSymbolicLink())
        throw new ApiError(400, "Symlinks are not supported");
      return JSON.parse(await fs.readFile(path, "utf8")) as T;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return fallback;
      throw e;
    }
  }
  async putJson(name: string, value: unknown) {
    await this.atomic(
      join(this.root, "state", name + ".json"),
      JSON.stringify(value, null, 2) + "\n",
    );
  }
  async folder(input: unknown) {
    const path = this.validate(input, false);
    const target = await this.safe(path);
    await fs.mkdir(target, { recursive: false });
    await this.fsyncDirectory(dirname(target));
    return { path, kind: "folder" };
  }
  async checked(input: unknown, expected: unknown) {
    const note = await this.read(input);
    if (note.revision !== required(expected, "revision"))
      throw new ApiError(409, "Note changed. Reload before retrying.");
    return note;
  }
  async rename(input: unknown, to: unknown, expected: unknown) {
    const note = await this.checked(input, expected);
    const target = this.validate(to);
    const source = await this.safe(note.path);
    const sourceMode = (await fs.stat(source)).mode & 0o777;
    await this.create(target, note.content, sourceMode);
    await fs.unlink(source);
    await this.fsyncDirectory(dirname(source));
    return this.read(target);
  }
  async trash(input: unknown, expected: unknown) {
    const note = await this.checked(input, expected);
    const item: TrashItem = {
      ...note,
      id: randomUUID(),
      deletedAt: new Date().toISOString(),
    };
    const items = await this.json<TrashItem[]>("trash", []);
    await this.putJson("trash", [...items, item]);
    const target = await this.safe(note.path);
    await fs.unlink(target);
    await this.fsyncDirectory(dirname(target));
    return item;
  }
  async restore(id: unknown, to: unknown) {
    const items = await this.json<TrashItem[]>("trash", []);
    const item = items.find((i) => i.id === required(id, "id"));
    if (!item) throw new ApiError(404, "Trash item not found");
    const note = await this.create(to ?? item.path, item.content);
    await this.putJson(
      "trash",
      items.filter((i) => i.id !== item.id),
    );
    return note;
  }
  async create(input: unknown, content: unknown, mode = 0o644) {
    const path = this.validate(input);
    if (typeof content !== "string")
      throw new ApiError(400, "content must be text");
    const file = await this.safe(path);
    await fs.mkdir(dirname(file), { recursive: true });
    let handle: import("node:fs/promises").FileHandle | null = null;
    try {
      handle = await fs.open(file, "wx", mode);
      await handle.chmod(mode);
      await handle.writeFile(content);
      await handle.sync();
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
    await this.fsyncDirectory(dirname(file));
    return this.read(path);
  }
  async update(input: unknown, expected: unknown, content: unknown) {
    const note = await this.read(input);
    if (note.revision !== required(expected, "revision"))
      throw new ApiError(
        409,
        "Note changed. Reload before retrying; your draft is retained.",
      );
    if (typeof content !== "string")
      throw new ApiError(400, "content must be text");
    await this.atomic(await this.safe(note.path), content);
    return this.read(note.path);
  }
}
