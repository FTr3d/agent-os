import { withParent } from "../workspace/pinned-path.js";
import { promises as fs } from "node:fs";
import { resolve, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import type {
  BacklinksResult,
  Entry,
  Note,
  NoteAliasEntry,
  NoteMetadata,
  NoteSearchHit,
  NoteSearchResult,
  RenameResult,
  TrashItem,
} from "../../shared/types.js";
import { isChatSessionTrashItem } from "../../shared/types.js";
import {
  ApiError,
  openNoFollow,
  resolveContained,
  validateWorkspacePath,
} from "../workspace/files.js";
import { readLinkSettingsDetail, rewriteLinks } from "../workspace/links.js";
import type { LinkSettings } from "../workspace/links.js";
import { NoteIndex } from "../workspace/note-index.js";
import { SEARCH_HITS_DEFAULT } from "../workspace/note-index.js";
import { DEFAULT_WORKSPACE } from "../workspace/workspace.js";
import {
  invalidNoteTypeMessage,
  isNoteType,
} from "../../shared/notes/note-types.js";
import type { NoteType } from "../../shared/notes/note-types.js";
import {
  MAX_PINNED_KEYS,
  normalizePinnedKeys,
} from "../../shared/notes/pins.js";
import {
  applyTemplateType,
  substituteTemplate,
  templatePath,
} from "../../shared/notes/template.js";

/** Hard ceiling for reading a Markdown note through the JSON note route. */
export const NOTE_READ_MAX = 8 * 1024 * 1024;
/** Public mutation ceiling; checked before any bytes are published. */
export const NOTE_WRITE_MAX = NOTE_READ_MAX;
/** Notes above this size get a deferred metadata revision. */
export const NOTE_METADATA_HASH_MAX = 1024 * 1024;
/**
 * Search caps live with the engine in `domain/workspace/note-index.ts`; re-exported
 * here so existing imports of `SEARCH_*` keep their meaning.
 */
export {
  SEARCH_FILES_MAX,
  SEARCH_FILE_BYTES_MAX,
  SEARCH_HITS_DEFAULT,
  SEARCH_HITS_MAX,
  SEARCH_TOTAL_BYTES_MAX,
} from "../workspace/note-index.js";
export { ApiError };
export const required = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value.trim())
    throw new ApiError(400, `${name} is required`);
  return value;
};
export const revision = (content: string) =>
  createHash("sha256").update(content).digest("hex");
/** The workspace id the canonical vault's sidecar files keep their old names. */
const CANONICAL_WORKSPACE_ID = DEFAULT_WORKSPACE.id;

export class Store {
  readonly root: string;
  readonly workspaceRoot: string;
  /**
   * The workspace this store's sidecars belong to. Several registered
   * workspaces share one data root, so a pin set or a rename record keyed by
   * workspace-relative path alone would leak across vaults: two `notes/a.md`
   * would share one pin list and one redirect table. The canonical workspace
   * keeps the historical file names (a bare `pinned.json`/`moved.json`);
   * every other workspace gets its own file beside it.
   */
  workspaceId: string;
  /**
   * The workspace's note index. One Store owns one index, so the canonical
   * store and every registry workspace cache under their own root: a note at
   * the same relative path in two workspaces is two entries, never one.
   */
  readonly index: NoteIndex;
  excludes: string[];
  constructor(
    root: string,
    options: {
      workspaceRoot?: string;
      excludes?: string[];
      workspaceId?: string;
    } = {},
  ) {
    this.root = resolve(root);
    this.workspaceRoot = resolve(
      options.workspaceRoot ?? join(this.root, "workspace"),
    );
    this.workspaceId = options.workspaceId ?? CANONICAL_WORKSPACE_ID;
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
    for (const p of [this.root, join(this.root, "state"), this.workspaceRoot]) {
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
  private async atomic(absolute: string, content: string) {
    await withParent(
      absolute,
      async (target, directory) => {
        let mode = 0o600;
        try {
          const existing = await fs.lstat(target);
          if (existing.isSymbolicLink())
            throw new ApiError(400, "Symlinks are not supported");
          if (existing.isFile()) mode = existing.mode & 0o777;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
        let ownsTemp = false;
        const temp = target + "." + randomUUID() + ".tmp";
        let handle: import("node:fs/promises").FileHandle | null = null;
        try {
          handle = await fs.open(temp, "wx", mode);
          ownsTemp = true;
          await handle.chmod(mode);
          await handle.writeFile(content);
          await handle.sync();
          await handle.close();
          handle = null;
          await fs.rename(temp, target);
          ownsTemp = false;
          await directory.sync();
        } finally {
          if (handle) await handle.close().catch(() => {});
          if (ownsTemp) await fs.rm(temp, { force: true });
        }
      },
      true,
    );
  }
  private async unlinkNote(path: string) {
    await withParent(await this.safe(path), async (file, directory) => {
      await fs.unlink(file);
      await directory.sync();
    });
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
      throw new ApiError(
        400,
        `maxBytes must be between 1 and ${NOTE_READ_MAX}`,
      );
    let handle: import("node:fs/promises").FileHandle | null = null;
    try {
      handle = await withParent(file, openNoFollow);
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
        const { bytesRead } = await handle.read(probe, 0, probe.length, 0);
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
  ): Promise<{
    path: string;
    content: string;
    truncated: boolean;
    revision: string | null;
  }> {
    const path = this.validate(input);
    const file = await this.safe(path);
    if (!Number.isSafeInteger(maxChars) || maxChars < 1)
      throw new ApiError(400, "maxChars must be a positive integer");
    const decoder = new StringDecoder("utf8");
    const chunk = Buffer.alloc(16 * 1024);
    let handle: import("node:fs/promises").FileHandle | null = null;
    try {
      handle = await withParent(file, openNoFollow);
      const stat = await handle.stat();
      if (!stat.isFile()) throw new ApiError(400, "Not a file");
      // Hash the same decoded stream that supplies the prefix. Never
      // reopen the path for a token after an editor may have replaced it.
      let hash =
        stat.size <= NOTE_METADATA_HASH_MAX ? createHash("sha256") : null;
      let text = "";
      let position = 0;
      while (hash || text.length <= maxChars) {
        const { bytesRead } = await handle.read(
          chunk,
          0,
          chunk.length,
          position,
        );
        position += bytesRead;
        if (position > NOTE_METADATA_HASH_MAX) hash = null;
        const decoded = bytesRead
          ? decoder.write(chunk.subarray(0, bytesRead))
          : decoder.end();
        hash?.update(decoded);
        if (text.length <= maxChars)
          text += decoded.slice(0, maxChars + 1 - text.length);
        if (!bytesRead) break;
      }
      const final = await handle.stat();
      if (
        final.size !== stat.size ||
        final.mtimeMs !== stat.mtimeMs ||
        final.ctimeMs !== stat.ctimeMs
      )
        throw new ApiError(
          409,
          "Note changed while reading. Reload before retrying.",
        );
      return {
        path,
        content: text.slice(0, maxChars),
        truncated: text.length > maxChars,
        revision: hash && position === stat.size ? hash.digest("hex") : null,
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
      handle = await withParent(file, openNoFollow);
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
  /**
   * The note tree, answered by the index. The walk itself is never cached —
   * a note created or deleted on disk must appear on the next request — but
   * all of its policy (hidden names, symlinks, workspace exclusions) lives in
   * one place, the index.
   */
  async list(): Promise<Entry[]> {
    return this.index.list();
  }
  /** Bounded content search, answered by the index with honest caps. */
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
    return this.index.searchResult(query, options);
  }

  /** Compatibility hit list; the bounded engine above is authoritative. */
  async search(
    query: string,
    limit = SEARCH_HITS_DEFAULT,
  ): Promise<NoteSearchHit[]> {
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

  /**
   * Every note's declared Obsidian aliases, answered from the workspace note
   * index (cached frontmatter parse; no second file read).
   */
  async noteAliases(): Promise<NoteAliasEntry[]> {
    return this.index.aliases();
  }

  /**
   * The target a rename recorded for `path` in `moved.json`, or null.
   *
   * A redirect only fires for a path that is GONE and a target that EXISTS: a
   * file restored or re-created at the old path is served directly, and a
   * stale record never points at a note that was itself removed. The map is
   * flattened on write, so chained renames answer in one hop.
   */
  async movedTo(input: unknown): Promise<string | null> {
    const path = this.validate(input);
    const map = await this.json<Record<string, unknown>>(
      this.sidecar("moved"),
      {},
    );
    const target = map[path];
    if (typeof target !== "string" || target === path) return null;
    try {
      this.validate(target);
    } catch {
      return null; // a hand-edited record never redirects outside the vault
    }
    if (await this.fileExists(path)) return null;
    return (await this.fileExists(target)) ? target : null;
  }

  private async fileExists(path: string): Promise<boolean> {
    try {
      const stat = await withParent(await this.safe(path), (file) =>
        fs.lstat(file),
      );
      return stat.isFile();
    } catch {
      return false;
    }
  }

  /**
   * Record old → new for the URL contract (spec §1, Q17). Every mapping that
   * already pointed at `from` is re-pointed at `to` in the same write, so the
   * map never grows a chain to walk; a record for the destination is dropped
   * because that path exists again. `moved.json` lives beside the workspace
   * state and no `id:` is ever written into a note.
   */
  private async recordMove(from: string, to: string): Promise<void> {
    const map = await this.json<Record<string, string>>(
      this.sidecar("moved"),
      {},
    );
    const next: Record<string, string> = {};
    for (const [oldPath, target] of Object.entries(map)) {
      if (typeof target !== "string") continue;
      const flattened = target === from ? to : target;
      if (oldPath !== flattened && oldPath !== to) next[oldPath] = flattened;
    }
    if (from !== to) next[from] = to;
    await this.putJson(this.sidecar("moved"), next);
  }

  async daily(pattern: string) {
    const { dailyPath } = await import("../workspace/workspace.js");
    const path = dailyPath(pattern);
    try {
      return await this.read(path);
    } catch (e) {
      const missing =
        (e as ApiError).status === 404 ||
        (e as NodeJS.ErrnoException).code === "ENOENT";
      if (!missing) throw e;
      return this.create(
        path,
        `# ${path.split("/").pop()!.replace(".md", "")}\n\n`,
      );
    }
  }
  async json<T>(name: string, fallback: T): Promise<T> {
    const path = join(this.root, "state", name + ".json");
    try {
      if ((await fs.lstat(path)).isSymbolicLink())
        throw new ApiError(400, "Symlinks are not supported");
      const handle = await withParent(path, openNoFollow);
      try {
        return JSON.parse(await handle.readFile("utf8")) as T;
      } finally {
        await handle.close();
      }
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
  /**
   * The state file a per-workspace sidecar lives in. The canonical workspace
   * keeps the historical names, so an existing install's `pinned.json` and
   * `moved.json` stay exactly where they were; a registered workspace gets
   * `<name>.<workspaceId>.json` beside them. Ids are validated at
   * registration (`[a-z0-9._-]`, no traversal), so the suffix is a filename.
   */
  private sidecar(name: string): string {
    return this.workspaceId === CANONICAL_WORKSPACE_ID
      ? name
      : `${name}.${this.workspaceId}`;
  }
  /**
   * Pinned property keys for one note — UI state in the sidecar (spec §5.5,
   * Q2), keyed by note path and stored beside the vault. The note's bytes are
   * never touched, so a file can never gain a `pinned:` key; deleting the
   * sidecar loses the pins and nothing else.
   */
  async pinned(input: unknown): Promise<string[]> {
    const path = this.validate(input);
    const map = await this.json<Record<string, unknown>>(
      this.sidecar("pinned"),
      {},
    );
    return normalizePinnedKeys(map[path]);
  }
  async setPinned(input: unknown, keys: unknown): Promise<string[]> {
    const path = this.validate(input);
    if (!Array.isArray(keys))
      throw new ApiError(400, "keys must be an array of property keys");
    if (keys.length > MAX_PINNED_KEYS)
      throw new ApiError(
        400,
        `at most ${MAX_PINNED_KEYS} properties can be pinned`,
        "too-many-pins",
      );
    const next = normalizePinnedKeys(keys);
    // normalizePinnedKeys drops what the sidecar cannot represent (empty
    // strings, line breaks, repeats); a request that asked for those is
    // refused by name instead of being silently rewritten.
    if (next.length !== keys.length)
      throw new ApiError(
        400,
        "pinned keys must be distinct one-line property keys",
      );
    const map = await this.json<Record<string, string[]>>(
      this.sidecar("pinned"),
      {},
    );
    if (next.length === 0) delete map[path];
    else map[path] = next;
    await this.putJson(this.sidecar("pinned"), map);
    return next;
  }
  /** Pins follow a renamed note inside the sidecar; the file is untouched. */
  private async movePinned(from: string, to: string) {
    const map = await this.json<Record<string, string[]>>(
      this.sidecar("pinned"),
      {},
    );
    if (!(from in map)) return;
    map[to] = map[from];
    delete map[from];
    await this.putJson(this.sidecar("pinned"), map);
  }
  async folder(input: unknown) {
    const path = this.validate(input, false);
    const target = await this.safe(path);
    await withParent(target, async (file, directory) => {
      await fs.mkdir(file);
      await directory.sync();
    });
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
    const sourceMode =
      (await withParent(source, (file) => fs.lstat(file))).mode & 0o777;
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
      rewrites.find((entry) => entry.path === note.path)?.content ??
      note.content;
    await this.create(target, movedContent, sourceMode, {
      enforceWriteLimit: false,
    });
    await this.unlinkNote(note.path);
    // The file has moved: record old → new for the URL contract before the
    // link rewrites below, so a shared `?path=` follows even if a later write
    // in this mutation fails (the note itself is already at the new path).
    await this.recordMove(note.path, target);
    // Pins are UI state keyed by path: they follow the note in the sidecar so
    // a rename does not silently drop them (the file stays byte-clean).
    await this.movePinned(note.path, target);
    const rewritten: string[] = [];
    for (const entry of rewrites) {
      if (entry.path === note.path) continue; // reported as `note`
      if (contents.get(entry.path) === entry.content) continue;
      // Existing-file publish path: atomic + fsynced, like every other write.
      await this.atomic(await this.safe(entry.path), entry.content);
      rewritten.push(entry.path);
    }
    rewritten.sort((a, b) => a.localeCompare(b));
    // The move rewrote bytes in several notes at once; drop every affected
    // entry rather than trusting the mtime tick to differ for all of them.
    this.index.invalidate(note.path);
    this.index.invalidate(target);
    for (const path of rewritten) this.index.invalidate(path);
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
    await this.unlinkNote(note.path);
    this.index.invalidate(note.path);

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
  /**
   * The requested note type for a create, validated against the one vocabulary
   * (spec §5.1). Anything else is a named 400 and no file is created.
   */
  private noteType(input: unknown): NoteType {
    if (!isNoteType(input))
      throw new ApiError(
        400,
        invalidNoteTypeMessage(input),
        "invalid-note-type",
      );
    return input;
  }
  /**
   * The workspace-root template for one type (`Templates/<type>.md`, spec
   * §5.4). Missing is not an error: the note opens blank instead.
   */
  private async template(type: NoteType): Promise<string | null> {
    try {
      const handle = await withParent(
        await this.safe(templatePath(type)),
        openNoFollow,
      );
      try {
        return await handle.readFile("utf8");
      } finally {
        await handle.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  /**
   * Bytes a typed create publishes. A blank create is seeded from the type's
   * template with `{{title}}`/`{{date}}`/`{{time}}` substituted; a create that
   * supplied its own content keeps those bytes and only gains the type in its
   * frontmatter. Either way the requested type is MERGED into the template's
   * frontmatter, never copied over it — the template's other keys survive.
   * Without a requested type the bytes are untouched (create stays create).
   */
  private async seeded(
    path: string,
    content: string,
    requested: unknown,
  ): Promise<string> {
    if (requested === undefined || requested === null) return content;
    const type = this.noteType(requested);
    const template = content === "" ? await this.template(type) : null;
    let seed = content;
    if (template !== null) {
      const title = path.split("/").pop()!.replace(/\.md$/i, "");
      seed = substituteTemplate(template, { title, type, now: new Date() });
    }
    try {
      return applyTemplateType(seed, type);
    } catch (error) {
      // A template that cannot take the type is a named 400, not a half-seeded
      // note: nothing is written.
      throw new ApiError(400, (error as Error).message, "invalid-template");
    }
  }
  async create(
    input: unknown,
    content: unknown,
    mode = 0o644,
    options: { enforceWriteLimit?: boolean; type?: unknown } = {},
  ) {
    const path = this.validate(input);
    if (typeof content !== "string")
      throw new ApiError(400, "content must be text");
    const body = await this.seeded(path, content, options.type);
    if (
      options.enforceWriteLimit !== false &&
      Buffer.byteLength(body, "utf8") > NOTE_WRITE_MAX
    )
      throw new ApiError(
        413,
        `${path} exceeds the ${NOTE_WRITE_MAX}-byte note write limit`,
        "NOTE_TOO_LARGE",
        { size: Buffer.byteLength(body, "utf8"), limit: NOTE_WRITE_MAX, path },
      );
    const file = await this.safe(path);
    await withParent(
      file,
      async (destination, directory) => {
        let handle: import("node:fs/promises").FileHandle | null = null;
        try {
          handle = await fs.open(destination, "wx", mode);
          await handle.chmod(mode);
          await handle.writeFile(body);
          await handle.sync();
        } finally {
          if (handle) await handle.close().catch(() => {});
        }
        await directory.sync();
      },
      true,
    );
    // Same-machine writes invalidate the exact entry even when the filesystem
    // mtime tick would not move; the next read repopulates it.
    this.index.invalidate(path);
    return this.read(path);
  }
  async update(input: unknown, expected: unknown, content: unknown) {
    const path = this.validate(input);
    let note: Note;
    try {
      note = await this.read(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      // A save into a note that moved or vanished answers like the read path
      // does: a conflict the client's banner can act on. The rename record is
      // named (`movedTo`) so the client can follow it; a bare 404 left the
      // draft sitting behind "Unsaved changes" with no Reload/Overwrite.
      const movedTo = await this.movedTo(path);
      throw new ApiError(
        409,
        movedTo
          ? `${path} moved to ${movedTo}, so nothing was written to it. Your draft is still here.`
          : `${path} no longer exists on disk, so nothing was written to it. Your draft is still here.`,
        "conflict",
        { path, movedTo },
      );
    }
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
    this.index.invalidate(note.path);
    return this.read(note.path);
  }
}
