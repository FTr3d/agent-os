/**
 * A rebuildable note index — contract only.
 *
 * The filesystem is the only source of truth. The index is a cache keyed by
 * workspace-relative path; each entry is validated against the file's
 * `mtimeMs` + `size` and repaired on lookup. Deleting it at any moment
 * (`clear()`) changes nothing but latency: the next read rebuilds identical
 * answers from the files. No watcher, no daemon, no database file.
 */
import type { BacklinksResult, Entry, NoteSearchResult } from "../shared/types.js";
import type { LinkSettings } from "./links.js";
import type { Store } from "./store.js";

/**
 * One outbound target of a frontmatter relation list. `target` is the bare
 * wikilink text (alias and heading dropped); `path` is the note it resolves to
 * in this workspace, or null when it names nothing (a rollup must be able to
 * report the dangling link rather than silently drop it).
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

export class NoteIndex {
  constructor(readonly store: Store) {}

  async list(): Promise<Entry[]> {
    throw new Error("NoteIndex.list is not implemented yet");
  }

  async searchResult(
    _query: string,
    _options: NoteIndexSearchOptions = {},
  ): Promise<NoteSearchResult> {
    throw new Error("NoteIndex.searchResult is not implemented yet");
  }

  async backlinks(_settings: LinkSettings): Promise<Map<string, BacklinksResult>> {
    throw new Error("NoteIndex.backlinks is not implemented yet");
  }

  async entry(
    _input: unknown,
    _settings?: LinkSettings,
  ): Promise<NoteIndexEntry> {
    throw new Error("NoteIndex.entry is not implemented yet");
  }

  async entries(_settings?: LinkSettings): Promise<NoteIndexEntry[]> {
    throw new Error("NoteIndex.entries is not implemented yet");
  }

  clear(): void {}
}
