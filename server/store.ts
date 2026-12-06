import { promises as fs } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { Entry, Note, TrashItem } from "../shared/types.js";
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const required = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value.trim())
    throw new ApiError(400, `${name} is required`);
  return value;
};
export const revision = (content: string) =>
  createHash("sha256").update(content).digest("hex");
export class Store {
  readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  async init() {
    await fs.mkdir(this.root, { recursive: true });
    if ((await fs.lstat(this.root)).isSymbolicLink())
      throw new ApiError(400, "Data root cannot be a symlink");
    for (const dir of ["workspace", "state"]) {
      const p = join(this.root, dir);
      await fs.mkdir(p, { recursive: true });
      if ((await fs.lstat(p)).isSymbolicLink())
        throw new ApiError(400, "Storage cannot be a symlink");
    }
  }
  async assertStorage() {
    for (const p of [
      this.root,
      join(this.root, "workspace"),
      join(this.root, "state"),
    ]) {
      if ((await fs.lstat(p)).isSymbolicLink())
        throw new ApiError(400, "Storage symlinks are not supported");
    }
  }
  validate(input: unknown, markdown = true) {
    const path = required(input, "path");
    if (
      path.length > 240 ||
      path.startsWith("/") ||
      path.includes("\\") ||
      path
        .split("/")
        .some(
          (p) =>
            !p ||
            p === "." ||
            p === ".." ||
            p.startsWith(".") ||
            /[:\x00-\x1f]/.test(p),
        ) ||
      (markdown && !path.endsWith(".md"))
    )
      throw new ApiError(
        400,
        "Use a relative .md path without hidden or traversal segments",
      );
    return path;
  }
  async safe(path: string) {
    let current = join(this.root, "workspace");
    for (const part of path.split("/")) {
      current = join(current, part);
      try {
        if ((await fs.lstat(current)).isSymbolicLink())
          throw new ApiError(400, "Symlinks are not supported");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
    }
    return current;
  }
  async atomic(target: string, content: string) {
    const temp = target + "." + randomUUID() + ".tmp";
    await fs.writeFile(temp, content, { flag: "wx" });
    try {
      await fs.rename(temp, target);
    } finally {
      await fs.rm(temp, { force: true });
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
      for (const e of await fs.readdir(join(this.root, "workspace", relative), {
        withFileTypes: true,
      })) {
        if (e.name.startsWith(".") || e.isSymbolicLink()) continue;
        const path = relative ? relative + "/" + e.name : e.name;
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
    await fs.mkdir(await this.safe(path), { recursive: false });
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
    await this.create(target, note.content);
    await fs.unlink(await this.safe(note.path));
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
    await fs.unlink(await this.safe(note.path));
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
  async create(input: unknown, content: unknown) {
    const path = this.validate(input);
    if (typeof content !== "string")
      throw new ApiError(400, "content must be text");
    const file = await this.safe(path);
    await fs.mkdir(dirname(file), { recursive: true });
    await fs.writeFile(file, content, { flag: "wx" });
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
