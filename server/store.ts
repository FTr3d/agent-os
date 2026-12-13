import { promises as fs } from "node:fs";
import type { Dir } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import type {
  BacklinksResult,
  Entry,
  Note,
  NoteMetadata,
  NoteSearchHit,
  NoteSearchResult,
  NoteSearchWarning,
  RenameResult,
  TrashItem,
} from "../shared/types.js";
import { isChatSessionTrashItem } from "../shared/types.js";
import { ApiError, resolveContained, validateWorkspacePath } from "./files.js";
import { readLinkSettingsDetail, rewriteLinks } from "./links.js";
import type { LinkSettings } from "./links.js";
import { NoteIndex } from "./note-index.js";
import { policyExclusion } from "./workspace.js";

/** Hard ceiling for reading a Markdown note through the JSON note route. */
export const NOTE_READ_MAX = 8 * 1024 * 1024;
/** Public mutation ceiling; checked before any bytes are published. */
export const NOTE_WRITE_MAX = NOTE_READ_MAX;
/** Notes above this size get a deferred metadata revision. */
export const NOTE_METADATA_HASH_MAX = 1024 * 1024;
export const SEARCH_HITS_DEFAULT = 40;
export const SEARCH_HITS_MAX = 200;
export const SEARCH_FILES_MAX = 2000;
export const SEARCH_FILE_BYTES_MAX = 1024 * 1024;
export const SEARCH_TOTAL_BYTES_MAX = 16 * 1024 * 1024;
const SEARCH_SCAN_ENTRIES_MAX = 10_000;
const SEARCH_WALK_DEPTH_MAX = 128;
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
  /**
   * The workspace's note index. One Store owns one index, so the canonical
   * store and every registry workspace cache under their own root: a note at
   * the same relative path in two workspaces is two entries, never one.
   */
  readonly index: NoteIndex;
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
    this.index = new NoteIndex(this);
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
  async read(
    input: unknown,
    options: { maxBytes?: number } = {},
  ): Promise<Note> {
    const path = this.validate(input);
    const file = await this.safe(path);
    const limit = options.maxBytes;
    if (
      limit !== undefined &&
      (!Number.isSafeInteger(limit) || limit < 1 || limit > NOTE_READ_MAX)
    )
      throw new ApiError(400, `maxBytes must be between 1 and ${NOTE_READ_MAX}`);
    let handle: import("node:fs/promises").FileHandle | null = null;
    try {
      handle = await fs.open(file, "r");
      const stat = await handle.stat();
      if (!stat.isFile()) throw new ApiError(400, "Not a file");
      if (limit !== undefined && stat.size > limit)
        throw new ApiError(
          413,
          `${path} is ${stat.size} bytes, over the ${limit}-byte note read limit`,
          "NOTE_TOO_LARGE",
          { size: stat.size, limit, path },
        );
      let buffer: Buffer;
      if (stat.size <= 1024 * 1024) {
        // Common note path: one bounded read with a one-byte growth probe.
        const probe = Buffer.alloc(stat.size + 1);
        const { bytesRead } = await handle.read(
          probe,
          0,
          probe.length,
          0,
        );
        if (bytesRead > stat.size)
          throw new ApiError(
            413,
            `${path} grew past the ${limit ?? NOTE_READ_MAX}-byte read limit while it was read`,
            "NOTE_TOO_LARGE",
            {
              size: bytesRead,
              limit: limit ?? NOTE_READ_MAX,
              path,
            },
          );
        if (bytesRead !== stat.size)
          throw new ApiError(
            409,
            "Note changed while it was read. Reload before retrying.",
            "FILE_CHANGED",
            { path },
          );
        buffer = probe.subarray(0, bytesRead);
      } else {
        buffer = Buffer.alloc(stat.size);
        let offset = 0;
        while (offset < stat.size) {
          const { bytesRead } = await handle.read(
            buffer,
            offset,
            stat.size - offset,
            offset,
          );
          if (!bytesRead) break;
          offset += bytesRead;
        }
        if (offset !== stat.size)
          throw new ApiError(
            409,
            "Note changed while it was read. Reload before retrying.",
            "FILE_CHANGED",
            { path },
          );
        const extra = Buffer.alloc(1);
        const grown = await handle.read(extra, 0, 1, stat.size);
        if (grown.bytesRead > 0)
          throw new ApiError(
            413,
            `${path} grew past the ${limit ?? NOTE_READ_MAX}-byte read limit while it was read`,
            "NOTE_TOO_LARGE",
            {
              size: stat.size + grown.bytesRead,
              limit: limit ?? NOTE_READ_MAX,
              path,
            },
          );
      }
      const content = buffer.toString("utf8");
      return { path, content, revision: revision(content) };
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
  }

  /**
   * Bounded prefix read for tool surfaces: returns at most `maxChars` UTF-16
   * code units of the note and whether more content exists, without ever
   * buffering the whole file (memory stays at one chunk plus the prefix).
   * Decoding is incremental, so a multibyte character split across a chunk
   * boundary is preserved, never replaced.
   */
  async readPrefix(
    input: unknown,
    maxChars: number,
  ): Promise<{ path: string; content: string; truncated: boolean }> {
    const path = this.validate(input);
    const file = await this.safe(path);
    if (!Number.isSafeInteger(maxChars) || maxChars < 1)
      throw new ApiError(400, "maxChars must be a positive integer");
    const decoder = new StringDecoder("utf8");
    const chunk = Buffer.alloc(16 * 1024);
    let handle: import("node:fs/promises").FileHandle | null = null;
    try {
      handle = await fs.open(file, "r");
      const stat = await handle.stat();
      if (!stat.isFile()) throw new ApiError(400, "Not a file");
      let text = "";
      let position = 0;
      let eof = false;
      while (text.length <= maxChars && !eof) {
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, position);
        position += bytesRead;
        if (bytesRead === 0) {
          eof = true;
          text += decoder.end();
        } else {
          text += decoder.write(chunk.subarray(0, bytesRead));
        }
      }
      return {
        path,
        content: text.slice(0, maxChars),
        truncated: text.length > maxChars,
      };
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
  }

  /** Metadata probe; never returns note content. */
  async metadata(input: unknown): Promise<NoteMetadata> {
    const path = this.validate(input);
    const file = await this.safe(path);
    let handle: import("node:fs/promises").FileHandle | null = null;
    try {
      handle = await fs.open(file, "r");
      const stat = await handle.stat();
      if (!stat.isFile()) throw new ApiError(400, "Not a file");
      let revision: string | null = null;
      if (stat.size <= NOTE_METADATA_HASH_MAX) {
        const buffer = Buffer.alloc(stat.size);
        let offset = 0;
        while (offset < stat.size) {
          const { bytesRead } = await handle.read(
            buffer,
            offset,
            stat.size - offset,
            offset,
          );
          if (!bytesRead) break;
          offset += bytesRead;
        }
        const extra = Buffer.alloc(1);
        const grown = await handle.read(extra, 0, 1, stat.size);
        const final = await handle.stat();
        if (
          offset === stat.size &&
          grown.bytesRead === 0 &&
          final.size === stat.size &&
          final.mtimeMs === stat.mtimeMs
        ) {
          // Match Note.read exactly: revision covers the decoded text that the
          // reader publishes, so metadata and read tokens cannot disagree.
          revision = createHash("sha256")
            .update(buffer.subarray(0, offset).toString("utf8"))
            .digest("hex");
        }
      }
      return {
        path,
        size: stat.size,
        revision,
        revisionDeferred: revision === null,
        mediaType: "text/markdown",
      };
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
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
  /** Bounded content search over the indexed notes, with honest caps. */
  async searchResult(
    query: string,
    options: {
      limit?: number;
      /**
       * Authorization hook evaluated for every candidate note BEFORE the
       * file is opened; denied candidates are silently skipped and never
       * read. Callers use it to enforce per-path policy without leaking
       * content (or even readability) of denied notes into the result.
       */
      authorize?: (path: string) => Promise<boolean> | boolean;
    } = {},
  ): Promise<NoteSearchResult> {
    const q = query.trim().toLowerCase();
    const limit = options.limit ?? SEARCH_HITS_DEFAULT;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > SEARCH_HITS_MAX)
      throw new ApiError(
        400,
        `limit must be between 1 and ${SEARCH_HITS_MAX}`,
      );
    const caps = {
      hits: limit,
      files: SEARCH_FILES_MAX,
      fileBytes: SEARCH_FILE_BYTES_MAX,
      totalBytes: SEARCH_TOTAL_BYTES_MAX,
    };
    const result: NoteSearchResult = {
      scope: "note-contents",
      query: q,
      hits: [],
      truncated: false,
      limit,
      filesScanned: 0,
      bytesRead: 0,
      caps,
      warnings: [],
    };
    if (!q) return result;

    let visited = 0;
    let stop = false;
    const processFile = async (path: string): Promise<void> => {
      if (result.hits.length >= limit) {
        result.truncated = true;
        stop = true;
        return;
      }
      if (result.filesScanned >= SEARCH_FILES_MAX) {
        result.truncated = true;
        result.warnings.push({ path, reason: "scan-budget" });
        stop = true;
        return;
      }
      result.filesScanned += 1;
      const file = join(this.workspaceRoot, path);
      let bytes: Buffer = Buffer.alloc(0);
      let readBytes = 0;
      let handle: import("node:fs/promises").FileHandle | null = null;
      try {
        handle = await fs.open(file, "r");
        const stat = await handle.stat();
        if (!stat.isFile()) return;
        if (stat.size > SEARCH_FILE_BYTES_MAX) {
          result.truncated = true;
          result.warnings.push({ path, reason: "too-large" });
          return;
        }
        if (result.bytesRead + stat.size + 1 > SEARCH_TOTAL_BYTES_MAX) {
          result.truncated = true;
          result.warnings.push({ path, reason: "file-budget" });
          stop = true;
          return;
        }
        bytes = Buffer.alloc(stat.size);
        let offset = 0;
        while (offset < stat.size) {
          const chunk = await handle.read(
            bytes,
            offset,
            stat.size - offset,
            offset,
          );
          if (!chunk.bytesRead) break;
          offset += chunk.bytesRead;
          // Charge each successful read before any later refusal path.
          readBytes = offset;
        }
        if (offset !== stat.size) {
          result.truncated = true;
          result.warnings.push({ path, reason: "unreadable" });
          return;
        }
        const extra = Buffer.alloc(1);
        const grown = await handle.read(extra, 0, 1, stat.size);
        if (grown.bytesRead > 0) {
          readBytes += grown.bytesRead;
          result.truncated = true;
          result.warnings.push({ path, reason: "too-large" });
          return;
        }
      } catch {
        result.truncated = true;
        result.warnings.push({ path, reason: "unreadable" });
        return;
      } finally {
        if (handle) await handle.close().catch(() => {});
        // Runs on every return/throw, including partial and grown reads.
        result.bytesRead += readBytes;
      }
      const lines = bytes.toString("utf8").split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (result.hits.length >= limit) {
          result.truncated = true;
          break;
        }
        const at = lines[i].toLowerCase().indexOf(q);
        if (at === -1) continue;
        const start = Math.max(0, at - 40);
        result.hits.push({
          path,
          line: i + 1,
          snippet: lines[i].slice(start, start + 140).trim(),
        });
      }
      if (result.hits.length >= limit) result.truncated = true;
    };

    const walk = async (relative: string, depth: number): Promise<void> => {
      if (stop) return;
      if (depth > SEARCH_WALK_DEPTH_MAX) {
        result.truncated = true;
        result.warnings.push({
          path: relative || ".",
          reason: "scan-budget",
        });
        stop = true;
        return;
      }
      let handle: Dir | null = null;
      try {
        handle = await fs.opendir(
          relative ? join(this.workspaceRoot, relative) : this.workspaceRoot,
        );
      } catch {
        result.truncated = true;
        result.warnings.push({ path: relative || ".", reason: "unreadable" });
        return;
      }
      try {
        for await (const entry of handle) {
          if (stop) return;
          visited += 1;
          if (visited > SEARCH_SCAN_ENTRIES_MAX) {
            result.truncated = true;
            result.warnings.push({
              path: relative || ".",
              reason: "scan-budget",
            });
            stop = true;
            return;
          }
          // Count and refuse before name-policy skips; hidden/symlink entries
          // still consume the bounded examination budget.
          const path = relative ? `${relative}/${entry.name}` : entry.name;
          if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
          if (policyExclusion(path, "index", this.excludes)) continue;
          if (entry.isDirectory()) {
            await walk(path, depth + 1);
            continue;
          }
          if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
          // Authorize before any open: denied candidates are never read.
          if (options.authorize && !(await options.authorize(path))) continue;
          await processFile(path);
        }
      } catch {
        result.truncated = true;
        result.warnings.push({ path: relative || ".", reason: "unreadable" });
      } finally {
        await handle.close().catch(() => {});
      }
    };

    await walk("", 0);
    return result;
  }

  /** Compatibility hit list; the bounded engine above is authoritative. */
  async search(query: string, limit = SEARCH_HITS_DEFAULT): Promise<NoteSearchHit[]> {
    return (await this.searchResult(query, { limit })).hits;
  }
  /**
   * Backlink index for every listed note, answered from the note index: the
   * files' contents come from the cache, not from a fresh read of the vault.
   * The result is the same pure `buildBacklinkIndex` output the route always
   * served, so response shapes and ordering are unchanged.
   */
  async backlinkIndex(
    settings: LinkSettings,
  ): Promise<Map<string, BacklinksResult>> {
    return this.index.backlinks(settings);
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
      // Corrupted internal state must never echo file bytes into an error
      // body (state files can hold sealed credential ciphertext): a fixed
      // message, distinct from client JSON parse errors, always.
      if (e instanceof SyntaxError)
        throw new ApiError(
          500,
          `Stored state ${name} is corrupted`,
          "state-corrupted",
        );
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
  /**
   * Rename/move with link rewriting: every link that resolved to the old path
   * before the move is re-pointed through the vault's link rules, and the
   * moved note's own outgoing links/embeds/reference destinations follow it —
   * resolved against its pre-move location, rewritten only where the move
   * would change their meaning — in the same mutation as the move (so the
   * recovery journal covers all of it). Rewritten
   * files change bytes — their revisions move and a stale write gets a clean
   * 409. Files whose rewrite is byte-identical (a move that keeps the link
   * text valid) are left untouched: no write, no revision churn. Returns the
   * moved note plus the sorted list of other rewritten paths.
   */
  async rename(
    input: unknown,
    to: unknown,
    expected: unknown,
  ): Promise<RenameResult> {
    const note = await this.checked(input, expected);
    const target = this.validate(to);
    const source = await this.safe(note.path);
    const sourceMode = (await fs.stat(source)).mode & 0o777;
    // Resolve links against the vault as it stands before the move: the same
    // listing and exclusions GET /api/backlinks uses. Unreadable notes keep
    // their path in the namespace (a duplicate basename stays ambiguous).
    const files: { path: string; content: string | null }[] = [];
    const contents = new Map<string, string>();
    for (const entry of await this.list()) {
      if (entry.kind !== "file") continue;
      try {
        const content = (await this.read(entry.path)).content;
        files.push({ path: entry.path, content });
        contents.set(entry.path, content);
      } catch {
        files.push({ path: entry.path, content: null });
      }
    }
    const detail = await readLinkSettingsDetail(this.workspaceRoot);
    const rewrites = rewriteLinks(files, note.path, target, detail.settings);
    const movedContent =
      rewrites.find((entry) => entry.path === note.path)?.content ?? note.content;
    await this.create(target, movedContent, sourceMode, {
      enforceWriteLimit: false,
    });
    await fs.unlink(source);
    await this.fsyncDirectory(dirname(source));
    const rewritten: string[] = [];
    for (const entry of rewrites) {
      if (entry.path === note.path) continue; // reported as `note`
      if (contents.get(entry.path) === entry.content) continue;
      // Existing-file publish path: atomic + fsynced, like every other write.
      await this.atomic(await this.safe(entry.path), entry.content);
      rewritten.push(entry.path);
    }
    rewritten.sort((a, b) => a.localeCompare(b));
    const moved = await this.read(target);
    return { ...moved, note: moved, rewritten };
  }
  async trash(input: unknown, expected: unknown, workspaceId: string) {
    const note = await this.checked(input, expected);
    const item: TrashItem = {
      ...note,
      id: randomUUID(),
      deletedAt: new Date().toISOString(),
      workspaceId,
    };
    const items = await this.json<TrashItem[]>("trash", []);
    await this.putJson("trash", [...items, item]);
    const target = await this.safe(note.path);
    await fs.unlink(target);
    await this.fsyncDirectory(dirname(target));
    return item;
  }
  async restore(
    id: unknown,
    to: unknown,
    scope: { workspaceId: string; canonicalId: string },
  ) {
    const items = await this.json<TrashItem[]>("trash", []);
    const item = items.find((i) => i.id === required(id, "id"));
    if (!item) throw new ApiError(404, "Trash item not found");
    // A record is only restorable by the workspace that trashed it. Records
    // written before trash was scoped carry no id and belong to canonical.
    if ((item.workspaceId ?? scope.canonicalId) !== scope.workspaceId)
      throw new ApiError(409, "Trash item belongs to another workspace");
    // Chat-session records never become notes: their serialized transcript
    // must not leak into the vault. They restore via Sessions.restoreFromTrash.
    if (isChatSessionTrashItem(item))
      throw new ApiError(
        400,
        "A chat session restores into the chat store, not as a note",
      );
    const note = await this.create(to ?? item.path, item.content, 0o644, {
      enforceWriteLimit: false,
    });
    await this.putJson(
      "trash",
      items.filter((i) => i.id !== item.id),
    );
    return note;
  }
  async create(
    input: unknown,
    content: unknown,
    mode = 0o644,
    options: { enforceWriteLimit?: boolean } = {},
  ) {
    const path = this.validate(input);
    if (typeof content !== "string")
      throw new ApiError(400, "content must be text");
    if (
      options.enforceWriteLimit !== false &&
      Buffer.byteLength(content, "utf8") > NOTE_WRITE_MAX
    )
      throw new ApiError(
        413,
        `${path} exceeds the ${NOTE_WRITE_MAX}-byte note write limit`,
        "NOTE_TOO_LARGE",
        { size: Buffer.byteLength(content, "utf8"), limit: NOTE_WRITE_MAX, path },
      );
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
    if (Buffer.byteLength(content, "utf8") > NOTE_WRITE_MAX)
      throw new ApiError(
        413,
        `${note.path} exceeds the ${NOTE_WRITE_MAX}-byte note write limit`,
        "NOTE_TOO_LARGE",
        {
          size: Buffer.byteLength(content, "utf8"),
          limit: NOTE_WRITE_MAX,
          path: note.path,
        },
      );
    await this.atomic(await this.safe(note.path), content);
    return this.read(note.path);
  }
}
