/**
 * A rebuildable note index.
 *
 * The filesystem is the only source of truth. This module is a cache: entries
 * are keyed by workspace-relative path, validated against the file's `mtimeMs`
 * and `size` on every lookup, and dropped when either disagrees. Delete the
 * whole map (`clear()`) at any moment and the next read rebuilds an identical
 * answer from the files.
 *
 * The directory walk is never cached. A note created or deleted in Obsidian
 * must appear on the next request and there is no watcher, so every listing,
 * search and backlink call re-reads directories (names only). The cache holds
 * file bytes and what was derived from them: frontmatter keys, frontmatter
 * relations, the parsed mention scan, and search lines. Cached text is bounded
 * by `SEARCH_TOTAL_BYTES_MAX`, evicted least-recently-used first.
 *
 * One index belongs to exactly one Store, so the canonical store and every
 * registry workspace cache under their own root: a note at the same relative
 * path in two workspaces is two entries, never one.
 *
 * No watcher, no daemon, no database file, no new dependency.
 */
import { promises as fs } from "node:fs";
import type { Stats } from "node:fs";
import { join } from "node:path";
import { isMap, isScalar, isSeq, parseDocument } from "yaml";
import type {
  BacklinksResult,
  Entry,
  NoteAliasEntry,
  NoteSearchResult,
  NoteSearchWarning,
} from "../shared/types.js";
import { ApiError } from "./files.js";
import {
  buildBacklinkIndex,
  documentAliases,
  parseWikiTarget,
  readLinkSettingsDetail,
  resolveObsidianNote,
  scanNoteMentions,
} from "./links.js";
import type { LinkSettings, NoteMentionScan } from "./links.js";
import type { Store } from "./store.js";
import { policyExclusion } from "./workspace.js";

/** Default number of search hits a caller gets without asking for more. */
export const SEARCH_HITS_DEFAULT = 40;
/** Hard per-request hit ceiling; checked before any file is opened. */
export const SEARCH_HITS_MAX = 200;
/** Hard ceiling on the number of note files one search examines. */
export const SEARCH_FILES_MAX = 2000;
/** Notes above this size are reported "too-large" and never scanned. */
export const SEARCH_FILE_BYTES_MAX = 1024 * 1024;
/** Total bytes one search may account for before it stops honestly. */
export const SEARCH_TOTAL_BYTES_MAX = 16 * 1024 * 1024;
/** Directory entries one search may examine, hidden ones included. */
const SEARCH_SCAN_ENTRIES_MAX = 10_000;
/** Directory depth one search may descend; a cycle guard, not a product limit. */
const SEARCH_WALK_DEPTH_MAX = 128;
/** Cached note text stays under the same total the search engine budgets. */
const CONTENT_CACHE_MAX = SEARCH_TOTAL_BYTES_MAX;

/**
 * One outbound target of a frontmatter relation list. `target` is the bare
 * wikilink text (alias and heading dropped); `path` is the note it resolves to
 * in this workspace, or null when it names nothing — a rollup must be able to
 * report a dangling link rather than silently drop it (spec §5.2).
 */
export type NoteIndexRelation = { target: string; path: string | null };

/** What a listing, search or rollup can read about one note. */
export type NoteIndexEntry = {
  path: string;
  /** Filesystem mtime the entry was last validated against (ms epoch). */
  mtimeMs: number;
  size: number;
  /** Top-level frontmatter keys, in document order. */
  keys: string[];
  /** Resolved outbound note paths, first-seen order; self-links omitted. */
  links: string[];
  /** Frontmatter relation lists, readable per key (spec §5.2). */
  relations: Record<string, NoteIndexRelation[]>;
};

export type NoteIndexSearchOptions = {
  limit?: number;
  /**
   * Authorization hook evaluated for every candidate note BEFORE its content
   * is loaded; denied candidates are silently skipped and never read.
   */
  authorize?: (path: string) => Promise<boolean> | boolean;
};

type NoteMeta = {
  keys: string[];
  /** Raw relation targets per frontmatter key, in document order. */
  relations: Record<string, string[]>;
  /** Declared Obsidian `aliases:` values, in document order. */
  aliases: string[];
  scan: NoteMentionScan;
};

type CachedNote = {
  path: string;
  mtimeMs: number;
  size: number;
  content: string | null;
  /** Search lines; cached separately so a warm search never splits again. */
  lines: string[] | null;
  meta: NoteMeta | null;
};

type WalkResult = {
  files: string[];
  folders: string[];
  warnings: NoteSearchWarning[];
  truncated: boolean;
};

const FRONTMATTER = "---";
const FRONTMATTER_WIKILINK = /!?\[\[([^\[\]\n\r]*)\]\]/g;

/** BOM is kept first but never counted as frontmatter content. */
function bomLength(content: string): number {
  return content.startsWith("\uFEFF") ? 1 : 0;
}

/** Index of the current line's terminator (or end of content). */
function lineEnd(content: string, pos: number): number {
  const nl = content.indexOf("\n", pos);
  if (nl === -1) return content.length;
  return content[nl - 1] === "\r" ? nl - 1 : nl;
}

/** Index just past the newline at `at` (which may already be content end). */
function skipNewline(content: string, at: number): number {
  if (content[at] === "\r" && content[at + 1] === "\n") return at + 2;
  if (content[at] === "\n" || content[at] === "\r") return at + 1;
  return at;
}

/**
 * The leading `---`-delimited block's interior, or null when the document has
 * no well-formed frontmatter. Never a general YAML scan: a `---` later in the
 * body is a rule, not a delimiter.
 */
function frontmatterInterior(content: string): string | null {
  const start = bomLength(content);
  if (!content.startsWith(FRONTMATTER, start)) return null;
  const afterOpen = start + FRONTMATTER.length;
  const tail = content[afterOpen];
  if (tail !== undefined && tail !== "\n" && tail !== "\r") return null;
  let pos = skipNewline(content, afterOpen);
  const interiorStart = pos;
  while (pos < content.length) {
    const end = lineEnd(content, pos);
    const next = skipNewline(content, end);
    if (content.slice(pos, end) === FRONTMATTER)
      return content.slice(interiorStart, pos);
    if (next === pos) return null;
    pos = next;
  }
  return null;
}

/**
 * Frontmatter keys and relation lists, read as conventions over the file
 * format (spec §5.2). A relation is a top-level key holding a YAML sequence
 * with at least one wikilink item; each item may carry more than one link.
 * Unknown keys and invalid YAML never throw: the index reports what it can
 * read and leaves the note's bytes alone.
 */
function readFrontmatter(content: string): {
  keys: string[];
  relations: Record<string, string[]>;
  aliases: string[];
} {
  const interior = frontmatterInterior(content);
  if (interior === null) return { keys: [], relations: {}, aliases: [] };
  let doc: ReturnType<typeof parseDocument> | null = null;
  try {
    doc = parseDocument(interior, { uniqueKeys: false });
  } catch {
    return { keys: [], relations: {}, aliases: [] };
  }
  if (doc.errors.length > 0) return { keys: [], relations: {}, aliases: [] };
  const contents = doc.contents;
  if (!isMap(contents)) return { keys: [], relations: {}, aliases: [] };
  const keys: string[] = [];
  const relations: Record<string, string[]> = {};
  for (const pair of contents.items) {
    const keyNode = pair.key;
    if (!isScalar(keyNode) || keyNode.value === null || keyNode.value === undefined)
      continue;
    const key =
      typeof keyNode.value === "string" ? keyNode.value : String(keyNode.value);
    keys.push(key);
    if (!isSeq(pair.value)) continue;
    const targets: string[] = [];
    for (const item of pair.value.items) {
      if (!isScalar(item) || typeof item.value !== "string") continue;
      for (const match of item.value.matchAll(FRONTMATTER_WIKILINK)) {
        const target = parseWikiTarget(match[1]);
        if (target !== null) targets.push(target);
      }
    }
    if (targets.length > 0) relations[key] = targets;
  }
  // Same parser, same alias convention as `rewriteLinks`: one note's
  // `aliases:` names it to every reader.
  return { keys, relations, aliases: documentAliases(doc) };
}

export class NoteIndex {
  private readonly notes = new Map<string, CachedNote>();
  /** Sum of `size` over entries whose content is cached, for eviction. */
  private cachedBytes = 0;

  constructor(readonly store: Store) {}

  /** Drop every entry. The next read rebuilds from the files unchanged. */
  clear(): void {
    this.notes.clear();
    this.cachedBytes = 0;
  }

  /** Drop one path (or everything) after a write this process performed. */
  invalidate(path?: string | null): void {
    if (path === undefined || path === null) return this.clear();
    const cached = this.notes.get(path);
    if (!cached) return;
    if (cached.content !== null) this.cachedBytes -= cached.size;
    this.notes.delete(path);
  }

  /** The note tree: folders and `.md` files, sorted, exclusions applied. */
  async list(): Promise<Entry[]> {
    const { files, folders } = await this.walk();
    const entries: Entry[] = [];
    for (const path of folders) entries.push({ path, kind: "folder" });
    for (const path of files) entries.push({ path, kind: "file" });
    return entries.sort((a, b) => a.path.localeCompare(b.path));
  }

  /**
   * One note's entry, repaired against the file's `mtimeMs` + `size` first.
   * Throws the same 400/404 the note routes throw for an invalid or missing
   * path; a listed-but-unreadable note still yields its mtime and size with
   * empty metadata.
   */
  async entry(input: unknown, settings?: LinkSettings): Promise<NoteIndexEntry> {
    const path = this.store.validate(input);
    const note = await this.load(path);
    const notes = await this.namespace();
    const resolved =
      settings ?? (await readLinkSettingsDetail(this.store.workspaceRoot)).settings;
    return this.present(note, notes, resolved);
  }

  /** Every listed note's entry, in path order. */
  async entries(settings?: LinkSettings): Promise<NoteIndexEntry[]> {
    const notes = await this.namespace();
    const resolved =
      settings ?? (await readLinkSettingsDetail(this.store.workspaceRoot)).settings;
    const entries: NoteIndexEntry[] = [];
    for (const path of notes) {
      let note: CachedNote;
      try {
        note = await this.load(path);
      } catch {
        continue; // deleted between the walk and the stat
      }
      entries.push(this.present(note, notes, resolved));
    }
    return entries;
  }

  /**
   * Every listed note's declared aliases, in path order. Only notes that
   * declare one appear, so the payload is small for an ordinary vault. Read
   * from the same cached frontmatter parse the rest of the index uses — no
   * second YAML pass per note and no new file read.
   */
  async aliases(): Promise<NoteAliasEntry[]> {
    const notes = await this.namespace();
    const out: NoteAliasEntry[] = [];
    for (const path of notes) {
      let note: CachedNote;
      try {
        note = await this.load(path);
      } catch {
        continue; // deleted between the walk and the stat
      }
      const aliases = this.metaOf(note)?.aliases ?? [];
      if (aliases.length > 0) out.push({ path, aliases: [...aliases] });
    }
    return out;
  }

  /**
   * Backlinks for every listed note, answered from cached content and cached
   * mention scans. The assembly is still the pure `buildBacklinkIndex`, so the
   * result is byte-for-byte the one the route always served.
   */
  async backlinks(
    settings: LinkSettings,
  ): Promise<Map<string, BacklinksResult>> {
    const { files } = await this.walk();
    const sources: {
      path: string;
      content: string | null;
      scan?: NoteMentionScan;
    }[] = [];
    for (const path of files) {
      let content: string | null = null;
      let scan: NoteMentionScan | undefined;
      try {
        const note = await this.load(path);
        // Backlinks keep the note-route read contract: a path the JSON note
        // route refuses (over its 240-character limit) stays in the resolution
        // namespace with no content, exactly as before.
        if (note.content !== null && this.readable(path)) {
          content = note.content;
          scan = this.metaOf(note)?.scan;
        }
      } catch {
        // deleted between the walk and the stat: namespace only
      }
      sources.push({ path, content, ...(scan ? { scan } : {}) });
    }
    return buildBacklinkIndex(sources, settings);
  }

  /** Bounded content search over the indexed notes, with honest caps. */
  async searchResult(
    query: string,
    options: NoteIndexSearchOptions = {},
  ): Promise<NoteSearchResult> {
    const q = query.trim().toLowerCase();
    const limit = options.limit ?? SEARCH_HITS_DEFAULT;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > SEARCH_HITS_MAX)
      throw new ApiError(400, `limit must be between 1 and ${SEARCH_HITS_MAX}`);
    const result: NoteSearchResult = {
      scope: "note-contents",
      query: q,
      hits: [],
      truncated: false,
      limit,
      filesScanned: 0,
      bytesRead: 0,
      caps: {
        hits: limit,
        files: SEARCH_FILES_MAX,
        fileBytes: SEARCH_FILE_BYTES_MAX,
        totalBytes: SEARCH_TOTAL_BYTES_MAX,
      },
      warnings: [],
    };
    if (!q) return result;

    // The walk counts every directory entry — hidden and symlinked ones too —
    // against the scan budget, exactly as the old engine did.
    const walk = await this.walk({
      visited: SEARCH_SCAN_ENTRIES_MAX,
      depth: SEARCH_WALK_DEPTH_MAX,
    });
    result.truncated = walk.truncated;
    result.warnings.push(...walk.warnings);

    for (const path of walk.files) {
      // Once the hit budget is full the walk is over; no further candidate is
      // even authorized (the old engine stopped before its next entry too).
      if (result.hits.length >= limit) {
        result.truncated = true;
        break;
      }
      // Authorize before any content load: denied candidates are never read.
      if (options.authorize && !(await options.authorize(path))) continue;
      if (result.filesScanned >= SEARCH_FILES_MAX) {
        result.truncated = true;
        result.warnings.push({ path, reason: "scan-budget" });
        break;
      }
      result.filesScanned += 1;
      let info: Stats;
      try {
        info = await fs.stat(join(this.store.workspaceRoot, path));
      } catch {
        result.truncated = true;
        result.warnings.push({ path, reason: "unreadable" });
        continue;
      }
      if (!info.isFile()) continue;
      if (info.size > SEARCH_FILE_BYTES_MAX) {
        result.truncated = true;
        result.warnings.push({ path, reason: "too-large" });
        continue;
      }
      // Charged whether the bytes come from the cache or the disk: the caps
      // describe the note set examined, not this process's I/O, so a warm and
      // a cold index return identical accounting.
      if (result.bytesRead + info.size + 1 > SEARCH_TOTAL_BYTES_MAX) {
        result.truncated = true;
        result.warnings.push({ path, reason: "file-budget" });
        break;
      }
      let note: CachedNote;
      try {
        note = await this.load(path, info);
      } catch {
        result.truncated = true;
        result.warnings.push({ path, reason: "unreadable" });
        continue;
      }
      if (note.content === null || note.lines === null) {
        result.truncated = true;
        result.warnings.push({ path, reason: "unreadable" });
        continue;
      }
      result.bytesRead += info.size;
      for (let i = 0; i < note.lines.length; i++) {
        if (result.hits.length >= limit) {
          result.truncated = true;
          break;
        }
        const at = note.lines[i].toLowerCase().indexOf(q);
        if (at === -1) continue;
        const start = Math.max(0, at - 40);
        result.hits.push({
          path,
          line: i + 1,
          snippet: note.lines[i].slice(start, start + 140).trim(),
        });
      }
      if (result.hits.length >= limit) result.truncated = true;
    }
    return result;
  }

  /**
   * Directory walk, names only. `visited` and `depth` are the search engine's
   * bounded-examination caps; the note tree passes neither and is uncapped,
   * as it always was.
   */
  private async walk(
    caps: { visited?: number; depth?: number } = {},
  ): Promise<WalkResult> {
    const files: string[] = [];
    const folders: string[] = [];
    const warnings: NoteSearchWarning[] = [];
    let truncated = false;
    let visited = 0;
    let stop = false;

    const descend = async (relative: string, depth: number): Promise<void> => {
      if (stop) return;
      if (caps.depth !== undefined && depth > caps.depth) {
        truncated = true;
        warnings.push({ path: relative || ".", reason: "scan-budget" });
        stop = true;
        return;
      }
      const dir = await fs.opendir(
        relative
          ? join(this.store.workspaceRoot, relative)
          : this.store.workspaceRoot,
      ).catch(() => null);
      if (!dir) {
        truncated = true;
        warnings.push({ path: relative || ".", reason: "unreadable" });
        return;
      }
      try {
        for await (const entry of dir) {
          if (stop) return;
          if (caps.visited !== undefined) {
            visited += 1;
            if (visited > caps.visited) {
              truncated = true;
              warnings.push({ path: relative || ".", reason: "scan-budget" });
              stop = true;
              return;
            }
          }
          // Count and refuse before name-policy skips: hidden/symlink entries
          // still consume the bounded examination budget.
          const path = relative ? `${relative}/${entry.name}` : entry.name;
          if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
          if (policyExclusion(path, "index", this.store.excludes)) continue;
          if (entry.isDirectory()) {
            folders.push(path);
            await descend(path, depth + 1);
            continue;
          }
          if (entry.isFile() && entry.name.endsWith(".md")) files.push(path);
        }
      } catch {
        truncated = true;
        warnings.push({ path: relative || ".", reason: "unreadable" });
      } finally {
        await dir.close().catch(() => {});
      }
    };

    await descend("", 0);
    return { files, folders, warnings, truncated };
  }

  /** Every note path, sorted like `buildBacklinkIndex` sorts its namespace. */
  private async namespace(): Promise<string[]> {
    const { files } = await this.walk();
    return files.slice().sort();
  }

  /** `store.read`'s path contract, without reading the file. */
  private readable(path: string): boolean {
    try {
      this.store.validate(path);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * The note's verdict on its own bytes: reuse the cached entry when
   * `mtimeMs` + `size` still match, otherwise read the file and replace it.
   * `content: null` records a listed note whose bytes could not be read.
   */
  private async load(path: string, info?: Stats): Promise<CachedNote> {
    const stat = info ?? (await fs.stat(join(this.store.workspaceRoot, path)));
    const cached = this.notes.get(path);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      // Refresh LRU position without rebuilding anything.
      this.notes.delete(path);
      this.notes.set(path, cached);
      return cached;
    }
    let content: string | null = null;
    try {
      content = await fs.readFile(
        join(this.store.workspaceRoot, path),
        "utf8",
      );
    } catch {
      content = null;
    }
    if (cached && cached.content !== null) this.cachedBytes -= cached.size;
    const note: CachedNote = {
      path,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      content,
      lines: content === null ? null : content.split("\n"),
      meta: null,
    };
    this.notes.delete(path);
    this.notes.set(path, note);
    if (content !== null) {
      this.cachedBytes += note.size;
      this.evict(note.path);
    }
    return note;
  }

  /** Drop least-recently-used cached text until the budget is met again. */
  private evict(keep: string): void {
    if (this.cachedBytes <= CONTENT_CACHE_MAX) return;
    for (const [path, note] of this.notes) {
      if (this.cachedBytes <= CONTENT_CACHE_MAX) break;
      if (path === keep || note.content === null) continue;
      this.cachedBytes -= note.size;
      note.content = null;
      note.lines = null;
      note.meta = null;
    }
  }

  /** Parse a note's frontmatter and mention scan once per revision. */
  private metaOf(note: CachedNote): NoteMeta | null {
    if (note.content === null) return null;
    if (note.meta === null) {
      const { keys, relations, aliases } = readFrontmatter(note.content);
      note.meta = { keys, relations, aliases, scan: scanNoteMentions(note.content) };
    }
    return note.meta;
  }

  /** Resolve an entry's links and relations against the note namespace. */
  private present(
    note: CachedNote,
    notes: string[],
    settings: LinkSettings,
  ): NoteIndexEntry {
    const meta = this.metaOf(note);
    const known = new Set(notes);
    const links: string[] = [];
    const seen = new Set<string>();
    for (const token of meta?.scan.tokens ?? []) {
      const resolved =
        token.exact !== null
          ? known.has(token.exact)
            ? token.exact
            : null
          : token.target !== null
            ? resolveObsidianNote(token.target, notes, note.path, settings).path
            : null;
      if (resolved === null || resolved === note.path || seen.has(resolved))
        continue;
      seen.add(resolved);
      links.push(resolved);
    }
    const relations: Record<string, NoteIndexRelation[]> = {};
    for (const [key, targets] of Object.entries(meta?.relations ?? {})) {
      relations[key] = targets.map((target) => ({
        target,
        path: resolveObsidianNote(target, notes, note.path, settings).path,
      }));
    }
    return {
      path: note.path,
      mtimeMs: note.mtimeMs,
      size: note.size,
      keys: meta ? [...meta.keys] : [],
      links,
      relations,
    };
  }
}
