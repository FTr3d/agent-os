/**
 * Shared pure link machinery — no node imports, safe for the browser bundle.
 *
 * Extracted verbatim from `domain/workspace/links.ts` (Task 17) so the demo adapter
 * (`src/client/demo.ts`) and the server run ONE implementation of backlink indexing
 * and rename link rewriting instead of a drifting client-side port.
 * `domain/workspace/links.ts` re-exports everything here, so callers can
 * import from `domain/workspace/links.js`. Behavior is pinned by
 * `tests/notes/backlinks-api.test.ts`,
 * `tests/notes/rename-rewrite.test.ts` and `tests/client/demo-backlinks-parity.test.ts`.
 */
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { decodeString } from "micromark-util-decode-string";
import { isScalar, isSeq, parseDocument, type Document } from "yaml";
import type { BacklinkHit, BacklinksResult } from "../types.js";

/**
 * Minimal `node:path.posix` surface used below (basename, dirname, relative),
 * reimplemented so this module never imports node builtins. Paths in this
 * domain are workspace-relative POSIX paths; the ports match `path.posix` on
 * every input the vault can produce (no trailing slashes, no empty segments).
 */
function normalizePosix(path: string): string[] {
  const out: string[] = [];
  for (const segment of path.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (out.length && out[out.length - 1] !== "..") out.pop();
      else out.push("..");
      continue;
    }
    out.push(segment);
  }
  return out;
}
const posix = {
  basename(path: string): string {
    let end = path.length;
    while (end > 1 && path[end - 1] === "/") end -= 1;
    const at = path.lastIndexOf("/", end - 1);
    return at === -1 ? path.slice(0, end) : path.slice(at + 1, end);
  },
  dirname(path: string): string {
    let end = path.length;
    while (end > 1 && path[end - 1] === "/") end -= 1;
    const at = path.lastIndexOf("/", end - 1);
    if (at === -1) return ".";
    if (at === 0) return "/";
    return path.slice(0, at);
  },
  relative(from: string, to: string): string {
    const a = normalizePosix(from);
    const b = normalizePosix(to);
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
    return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/");
  },
};

export type LinkSettings = {
  useMarkdownLinks: boolean;
  newLinkFormat: "shortest" | "relative" | "absolute";
};

export const DEFAULT_LINKS: LinkSettings = {
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
};

const strip = (p: string) => p.replace(/\.md$/i, "");

/**
 * 1,976 duplicate basenames make a bare `[[Note]]` unsafe: when the basename is
 * not unique, fall back to the shortest path suffix that is unique.
 */
export function shortestUnique(target: string, notes: string[]): string {
  const cleaned = strip(target);
  const base = posix.basename(cleaned);
  const sameName = notes
    .filter((n) => posix.basename(strip(n)) === base)
    .map(strip);
  if (sameName.length <= 1) return base;
  const parts = cleaned.split("/");
  for (let take = 2; take <= parts.length; take++) {
    const candidate = parts.slice(-take).join("/");
    const matches = sameName.filter(
      (n) => n === candidate || n.endsWith("/" + candidate),
    );
    if (matches.length === 1) return candidate;
  }
  return cleaned;
}

export function linkFor(
  target: string,
  options: {
    notes: string[];
    settings?: LinkSettings;
    from?: string;
    alias?: string;
  },
): string {
  const text = linkTextFor(target, options);

  const alias = options.alias;
  if ((options.settings ?? DEFAULT_LINKS).useMarkdownLinks) {
    const href = markdownHref(text);
    return `[${alias ?? posix.basename(text)}](${href})`;
  }
  return alias && alias !== text ? `[[${text}|${alias}]]` : `[[${text}]]`;
}

/**
 * The path-text half of `linkFor`: shortest-unique / source-relative /
 * vault-root per the vault's settings. `linkFor` renders this text into a
 * full link; rename rewriting keeps each link's own written syntax and only
 * re-points the target text through these same rules.
 */
export function linkTextFor(
  target: string,
  options: { notes: string[]; settings?: LinkSettings; from?: string },
): string {
  const settings = options.settings ?? DEFAULT_LINKS;
  const targetPath = strip(target);
  let text: string;
  if (settings.newLinkFormat === "absolute") text = targetPath;
  else if (settings.newLinkFormat === "relative" && options.from)
    text =
      posix.relative(posix.dirname(options.from), targetPath) ||
      posix.basename(targetPath);
  else {
    text = shortestUnique(targetPath, options.notes);
    // `shortestUnique` degenerates to the bare basename for a root-level
    // duplicate ("Next.md" vs "Folder/Next.md"): the bare text reads back as
    // ambiguous. Qualify explicitly — the same rule as the editor's
    // `insertLink` producer, so both write `[[/Next]]` and the reference
    // survives renames and new-link creation alike.
    const base = posix.basename(text);
    if (
      !text.includes("/") &&
      options.notes.filter((n) => posix.basename(strip(n)) === base).length > 1
    ) {
      text = targetPath.includes("/") ? targetPath : "/" + text;
    }
  }
  if (!text) text = posix.basename(targetPath);
  // Round-trip validation (final-review fix 3): the produced text must read
  // back as `target` through the SAME resolution contract the reader runs,
  // against the post-operation namespace and the writing note's path. A
  // spelling the reader finds ambiguous or unresolved (`[[Folder/New]]` from
  // inside `Folder/` while `Folder/Folder/New.md` exists) gets the explicit
  // root form, which selects the vault-root interpretation in every link
  // format. With no namespace to validate against the text is emitted as
  // derived — there is nothing honest to check it against.
  if (options.notes.length) {
    const readsBack = (candidate: string): boolean => {
      const resolved = resolveObsidianNote(
        candidate,
        options.notes,
        options.from,
        settings,
      ).path;
      return resolved !== null && strip(resolved) === targetPath;
    };
    if (!readsBack(text)) text = "/" + targetPath;
  }
  return text;
}

/**
 * Markdown-link destination for a path text. `linkFor` emits the unbracketed
 * form (angle brackets only when the text needs them); a rewrite into an
 * already-bracketed destination emits the %20-encoded text bare, inside the
 * existing brackets — a second pair (`<<…>>`) is not a link.
 */
function markdownHref(text: string, bracketed = false): string {
  if (bracketed) return `${text.replace(/ /g, "%20")}.md`;
  return /[\s()]/.test(text)
    ? `<${text.replace(/ /g, "%20")}.md>`
    : `${text}.md`;
}

/**
 * Non-file objects (sessions, tasks, runs) have no Obsidian identity. They are
 * plain stable ids, never links — a `[[session:…]]` would render as unresolved
 * and pollute the graph.
 */
export function objectRef(
  kind: "session" | "task" | "run",
  id: string,
): string {
  return `${kind}:${id}`;
}

export const OBJECT_REF = /\b(session|task|run):[A-Za-z0-9:_-]+/g;

/* ------------------------------------------------------------------ *
 * Obsidian link resolution
 * ------------------------------------------------------------------ */

/**
 * THE resolution contract — the server, the reader (`NotePreview` re-exports
 * this function) and every producer run one implementation. The server build
 * (`config/tsconfig.server.json`) compiles only `domain/` and `shared/`, so the
 * implementation lives here; the client imports `shared/` in the other
 * direction. Unqualified targets read with the vault's configured
 * `newLinkFormat`, ambiguous and unresolved targets stay inert, traversal
 * that escapes the root is rejected, and an unqualified target that names no
 * file may resolve through a frontmatter alias (never a guess; a name two
 * notes claim stays ambiguous). `tests/notes/backlinks-api.test.ts` and
 * `tests/notes/note-alias-links.test.tsx` pin the two entry points to identical
 * results.
 */
function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function isSafeNotePath(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!value || value.length > 1024 || value.trim() !== value) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  if (value.includes("\\") || value.startsWith("/")) return false;
  if (/^[A-Za-z]:/.test(value)) return false;
  const parts = value.split("/");
  return parts.every(
    (part) =>
      part.length > 0 && part !== "." && part !== ".." && !part.startsWith("~"),
  );
}

function relativeJoin(
  currentPath: string | undefined,
  target: string,
): string | null {
  if (!currentPath || !isSafeNotePath(currentPath)) return null;
  // `target` already carries its one `safeDecode` result: every caller
  // decodes exactly once (kept verbatim with the client's `relativeJoin` in
  // NotePreview.tsx), so producer and reader always agree on the path.
  if (!target || target.startsWith("/") || target.includes("\\")) {
    return null;
  }
  const parts = currentPath.split("/").slice(0, -1);
  for (const segment of target.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (!parts.length) return null;
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  const resolved = parts.join("/");
  return isSafeNotePath(resolved) ? resolved : null;
}

const NOTE_EXTENSION = /\.(md|markdown)$/i;

export type ObsidianLinkFormat = "shortest" | "relative" | "absolute";

export type ObsidianResolution = {
  path: string | null;
  reason: "resolved" | "missing" | "ambiguous" | "unsafe";
};

/* ------------------------------------------------------------------ *
 * The frontmatter region and Obsidian aliases
 * ------------------------------------------------------------------ */

const FRONTMATTER_DELIMITER = "---";

/**
 * Exact byte span of the leading `---`-delimited block. `start` is the
 * opening delimiter (after any BOM), `interiorStart`/`interiorEnd` bound the
 * lines between the delimiters, and `end` is just past the closing
 * delimiter's line terminator. Null when the document has no well-formed
 * block: the opener must be its own line and a later line must be exactly
 * `---`. This is a byte scan, never a YAML or Markdown parse, so the block's
 * original line endings and every untouched byte stay addressable.
 */
export type FrontmatterSpan = {
  start: number;
  end: number;
  interiorStart: number;
  interiorEnd: number;
};

/** BOM is kept first but never counted as frontmatter content. */
function bomLength(content: string): number {
  return content.startsWith("\uFEFF") ? 1 : 0;
}

/** Index of the current line's terminator (or end of content). */
function lineTerminator(content: string, pos: number): number {
  for (let i = pos; i < content.length; i++) {
    if (content[i] === "\n" || content[i] === "\r") return i;
  }
  return content.length;
}

/** Index just past the line terminator at `at` (or content end). */
function skipLineTerminator(content: string, at: number): number {
  if (content[at] === "\r" && content[at + 1] === "\n") return at + 2;
  if (content[at] === "\n" || content[at] === "\r") return at + 1;
  return at;
}

/** The leading `---`-delimited block, as offsets into the source. */
export function frontmatterSpan(content: string): FrontmatterSpan | null {
  const start = bomLength(content);
  if (!content.startsWith(FRONTMATTER_DELIMITER, start)) return null;
  const afterOpen = start + FRONTMATTER_DELIMITER.length;
  const tail = content[afterOpen];
  if (tail !== undefined && tail !== "\n" && tail !== "\r") return null;
  let pos = skipLineTerminator(content, afterOpen);
  const interiorStart = pos;
  while (pos < content.length) {
    const end = lineTerminator(content, pos);
    if (content.slice(pos, end) === FRONTMATTER_DELIMITER) {
      return {
        start,
        end: skipLineTerminator(content, end),
        interiorStart,
        interiorEnd: pos,
      };
    }
    const next = skipLineTerminator(content, end);
    if (next === pos) return null;
    pos = next;
  }
  return null;
}

/**
 * Aliases read from an already-parsed frontmatter document. `aliases:` is
 * Obsidian's own convention (its `markdown:add-alias` command writes it);
 * a shorthand scalar and a list are both accepted, other shapes are ignored.
 * Scalars other than strings are stringified (`2024` names the same note as
 * `"2024"` to a wikilink), duplicates are dropped, and a malformed document
 * contributes nothing rather than throwing.
 */
export function documentAliases(doc: Document): string[] {
  // `get(..., true)` keeps scalar nodes intact; collections are always nodes,
  // and a `YAMLSeq` is NOT an `Array` — iterating it as one is why aliases
  // used to read as empty. Unwrap through the node predicates instead.
  const value = doc.get("aliases", true);
  const out: string[] = [];
  const push = (raw: unknown): void => {
    if (raw === null || raw === undefined) return;
    if (
      typeof raw !== "string" &&
      typeof raw !== "number" &&
      typeof raw !== "boolean"
    )
      return;
    const alias = String(raw).trim();
    if (alias && !out.includes(alias)) out.push(alias);
  };
  if (isSeq(value)) {
    for (const item of value.items) {
      if (isScalar(item)) push(item.value);
    }
  } else if (Array.isArray(value)) {
    for (const item of value) push(item);
  } else {
    push(isScalar(value) ? value.value : value);
  }
  return out;
}

/** One note's declared aliases, read from its frontmatter region. */
export function readAliases(content: string): string[] {
  const span = frontmatterSpan(content);
  if (!span) return [];
  try {
    const doc = parseDocument(
      content.slice(span.interiorStart, span.interiorEnd),
      { uniqueKeys: false },
    );
    if (doc.errors.length > 0) return [];
    return documentAliases(doc);
  } catch {
    return [];
  }
}

/**
 * Alias → note paths, keyed case-insensitively. A value with more than one
 * path is genuinely ambiguous and resolves to nothing. Paths are filtered
 * against the caller's note namespace at resolution time, so a stale alias
 * never names a note outside the supplied list.
 */
export type NoteAliasMap = ReadonlyMap<string, readonly string[]>;

export function aliasIndex(
  notes: readonly { path: string; aliases: readonly string[] }[],
): NoteAliasMap {
  const map = new Map<string, string[]>();
  for (const note of notes) {
    for (const alias of note.aliases) {
      const key = alias.trim().toLowerCase();
      if (!key) continue;
      const paths = map.get(key);
      if (!paths) map.set(key, [note.path]);
      else if (!paths.includes(note.path)) paths.push(note.path);
    }
  }
  return map;
}

function formatMode(
  format?: ObsidianLinkFormat | { newLinkFormat: ObsidianLinkFormat } | null,
):
  | { state: "configured"; format: ObsidianLinkFormat }
  | { state: "unknown" }
  | { state: "unspecified" } {
  if (format === undefined) return { state: "unspecified" };
  if (format === null) return { state: "unknown" };
  const value = typeof format === "string" ? format : format.newLinkFormat;
  if (value === "relative" || value === "absolute" || value === "shortest")
    return { state: "configured", format: value };
  return { state: "unknown" };
}

export function resolveObsidianNote(
  target: string,
  notes: readonly string[],
  currentPath?: string,
  format?: ObsidianLinkFormat | { newLinkFormat: ObsidianLinkFormat } | null,
  aliases?: NoteAliasMap | null,
): ObsidianResolution {
  const mode = formatMode(format);
  const rawTarget = target.trim();
  if (
    !rawTarget ||
    rawTarget.length > 1024 ||
    /[\u0000-\u001f\u007f]/.test(rawTarget) ||
    rawTarget.includes("\\")
  ) {
    return { path: null, reason: "unsafe" };
  }
  const decoded = safeDecode(rawTarget);
  if (!decoded) return { path: null, reason: "unsafe" };
  const cleaned = decoded.replace(/^<|>$/g, "");
  if (!cleaned || cleaned.startsWith("//")) {
    return { path: null, reason: "unsafe" };
  }
  const explicitRoot = cleaned.startsWith("/");
  const explicitRelative =
    cleaned.startsWith("./") || cleaned.startsWith("../");
  const raw = cleaned.replace(/^\.\//, "");

  const files = Array.from(
    new Set(
      notes.filter((note) => isSafeNotePath(note) && NOTE_EXTENSION.test(note)),
    ),
  );
  const fileSet = new Set(files);
  const lower = (value: string) => value.toLowerCase();

  /**
   * An unqualified target that names no file may still name a note through a
   * frontmatter alias — Obsidian's own `aliases:` convention. An alias is not
   * a path: it is matched exactly (case-insensitively) against the alias
   * index, never invented, and a name two notes claim stays ambiguous. Only
   * the paths the caller actually listed can win.
   */
  const aliased = (): ObsidianResolution | null => {
    if (!aliases || aliases.size === 0) return null;
    const key = raw.trim().toLowerCase();
    if (!key) return null;
    const claimed = aliases.get(key);
    if (!claimed) return null;
    const paths = Array.from(
      new Set(claimed.filter((path) => fileSet.has(path))),
    );
    if (paths.length === 0) return null;
    if (paths.length === 1) return { path: paths[0], reason: "resolved" };
    return { path: null, reason: "ambiguous" };
  };
  /** Nothing named the target: try the alias index before reporting missing. */
  const missing = (): ObsidianResolution =>
    aliased() ?? { path: null, reason: "missing" };

  type Match = { path: string } | { path: null; ambiguous: boolean };
  const matchPath = (candidate: string): Match => {
    const clean = candidate.replace(/^\/+/, "");
    const exact = files.filter((note) => note === clean);
    if (exact.length === 1) return { path: exact[0] };
    if (exact.length > 1) return { path: null, ambiguous: true };
    const folded = files.filter((note) => lower(note) === lower(clean));
    if (folded.length === 1) return { path: folded[0] };
    return { path: null, ambiguous: folded.length > 1 };
  };

  const withExt = NOTE_EXTENSION.test(raw) ? raw : `${raw}.md`;
  const relative =
    !explicitRoot && currentPath ? relativeJoin(currentPath, withExt) : null;
  const rootCandidate = withExt.replace(/^\/+/, "");

  if (explicitRelative) {
    const only = relative ? matchPath(relative) : { path: null };
    if (only.path) return { path: only.path, reason: "resolved" };
    return {
      path: null,
      reason: "ambiguous" in only && only.ambiguous ? "ambiguous" : "missing",
    };
  }
  if (explicitRoot) {
    const only = matchPath(rootCandidate);
    if (only.path) return { path: only.path, reason: "resolved" };
    return {
      path: null,
      reason: "ambiguous" in only && only.ambiguous ? "ambiguous" : "missing",
    };
  }

  if (mode.state === "unknown") {
    // The settings read failed or is still pending, so the format-dependent
    // meaning of an unqualified target is unknown. Only the explicit forms
    // above may select a note; guessing would open a different real file.
    // An alias is format-independent, so it may still resolve it.
    return missing();
  }

  if (mode.state === "configured" && mode.format === "relative") {
    // The vault writes source-relative links, so the other interpretation is
    // not a candidate: opening it would be a guess at a different note.
    const only = relative ? matchPath(relative) : { path: null };
    if (only.path) return { path: only.path, reason: "resolved" };
    if ("ambiguous" in only && only.ambiguous)
      return { path: null, reason: "ambiguous" };
    return missing();
  }
  if (mode.state === "configured" && mode.format === "absolute") {
    // The vault writes vault-root links; a same-spelling source-relative note
    // stays unresolved rather than being substituted.
    const only = matchPath(rootCandidate);
    if (only.path) return { path: only.path, reason: "resolved" };
    if ("ambiguous" in only && only.ambiguous)
      return { path: null, reason: "ambiguous" };
    return missing();
  }

  // Shortest (and the legacy no-format mode) search by basename, so a bare
  // target whose basename is not unique is ambiguous even when one exact
  // vault-root or source-relative file happens to exist.
  const bareWithExt = withExt.replace(/^\/+/, "");
  const barePath = bareWithExt.replace(NOTE_EXTENSION, "");
  const bare = !barePath.includes("/");
  const baseName = barePath.split("/").pop() ?? "";
  if (
    bare &&
    files.filter((note) => {
      const path = note.replace(NOTE_EXTENSION, "");
      return (path.split("/").pop() ?? "") === baseName;
    }).length > 1
  ) {
    return { path: null, reason: "ambiguous" };
  }

  const relativeMatch = relative ? matchPath(relative) : { path: null };
  const rootMatch = matchPath(rootCandidate);
  const relativeAmbiguous =
    "ambiguous" in relativeMatch && relativeMatch.ambiguous;
  const rootAmbiguous = "ambiguous" in rootMatch && rootMatch.ambiguous;
  if (
    (relativeMatch.path && rootAmbiguous) ||
    (rootMatch.path && relativeAmbiguous)
  ) {
    // A unique interpretation cannot be chosen while the other interpretation
    // could also name a different existing file through case folding.
    return { path: null, reason: "ambiguous" };
  }
  if (
    relativeMatch.path &&
    rootMatch.path &&
    relativeMatch.path !== rootMatch.path
  ) {
    // Without the configured link format this target has two safe meanings.
    return { path: null, reason: "ambiguous" };
  }
  if (relativeMatch.path) {
    return { path: relativeMatch.path, reason: "resolved" };
  }
  if (rootMatch.path) {
    return { path: rootMatch.path, reason: "resolved" };
  }
  if (
    ("ambiguous" in relativeMatch && relativeMatch.ambiguous) ||
    ("ambiguous" in rootMatch && rootMatch.ambiguous)
  ) {
    return { path: null, reason: "ambiguous" };
  }

  const exactNoExt = withExt.replace(NOTE_EXTENSION, "");
  const exactSuffix = files.filter((note) => {
    const path = note.replace(NOTE_EXTENSION, "");
    return path === exactNoExt || path.endsWith("/" + exactNoExt);
  });
  if (exactSuffix.length === 1) {
    return { path: exactSuffix[0], reason: "resolved" };
  }
  if (exactSuffix.length > 1) {
    return { path: null, reason: "ambiguous" };
  }

  const normalized = lower(withExt.replace(NOTE_EXTENSION, ""));
  const suffixMatches = files.filter((note) => {
    const path = lower(note.replace(NOTE_EXTENSION, ""));
    return path === normalized || path.endsWith("/" + normalized);
  });
  if (suffixMatches.length === 1) {
    return { path: suffixMatches[0], reason: "resolved" };
  }
  if (suffixMatches.length > 1) {
    return { path: null, reason: "ambiguous" };
  }
  return missing();
}

/** Convenience form; null covers every unresolved reason. */
export function resolveObsidianNotePath(
  target: string,
  notes: readonly string[],
  currentPath?: string,
  format?: ObsidianLinkFormat | { newLinkFormat: ObsidianLinkFormat } | null,
  aliases?: NoteAliasMap | null,
): string | null {
  return resolveObsidianNote(target, notes, currentPath, format, aliases).path;
}

/* ------------------------------------------------------------------ *
 * Backlink index
 * ------------------------------------------------------------------ */

/**
 * Minimal structural view of the mdast tree the reader's own parser produces
 * (remark-parse + remark-gfm via react-markdown in `NotePreview`). Parsing
 * with the same pipeline is what keeps link extraction honest: reference
 * links resolve through their definitions, destinations with balanced
 * parentheses work, and four-space-indented text is code, not a link. Node
 * positions are the Markdown source offsets and 1-based lines.
 */
type MdNode = {
  type: string;
  value?: string;
  url?: string;
  identifier?: string;
  children?: MdNode[];
  position?: {
    start: { offset: number; line: number; column: number };
    end: { offset: number; line: number; column: number };
  };
};

const markdownParser = unified().use(remarkParse).use(remarkGfm);

function parseMarkdown(content: string): MdNode {
  return markdownParser.parse(content) as unknown as MdNode;
}

const WIKILINK = /(!?)\[\[([^\[\]\n\r]*)\]\]/g;
const WORD_CHAR = /[\p{L}\p{N}_]/u;
const CONTEXT_MAX = 240;
const NOTE_SCHEME = "note:";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** True when the character at `at` was backslash-escaped in the source. */
function isEscaped(line: string, at: number): boolean {
  let backslashes = 0;
  for (let cursor = at - 1; cursor >= 0 && line[cursor] === "\\"; cursor--) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function overlapsAny(
  spans: [number, number][],
  start: number,
  end: number,
): boolean {
  return spans.some(([a, b]) => start < b && a < end);
}

/** Wikilink inner text to its bare target; `#heading` and `|alias` dropped. */
export function parseWikiTarget(inner: string): string | null {
  if (!inner || inner.length > 512 || /[\n\r[\]]/.test(inner)) return null;
  const pipe = inner.indexOf("|");
  const targetPart = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
  const hash = targetPart.indexOf("#");
  const target = (hash === -1 ? targetPart : targetPart.slice(0, hash)).trim();
  return target || null;
}

/** The reader's shape gate — `NotePreview`'s `parseWikiInner` null rule. */
function isWikiInner(inner: string): boolean {
  if (!inner || inner.length > 512 || /[\n\r[\]]/.test(inner)) return false;
  const pipe = inner.indexOf("|");
  const targetPart = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
  const hash = targetPart.indexOf("#");
  const target = (hash === -1 ? targetPart : targetPart.slice(0, hash)).trim();
  const heading = hash === -1 ? "" : targetPart.slice(hash + 1).trim();
  return Boolean(target || heading);
}

/* ------------------------------------------------------------------ *
 * Decoded-text wikilink extraction (renderer alignment)
 * ------------------------------------------------------------------ */

/**
 * Character-reference spelling (an ampersand + numeric `#123;`/`#x1F600;` or
 * named form, closed by a semicolon). Recognition is the decoder's job —
 * this only bounds the candidate.
 */
const REF_SPELLING =
  /&(?:#\d{1,7}|#[Xx][\dA-Fa-f]{1,6}|[A-Za-z][\dA-Za-z]{1,31});/y;

const ASCII_PUNCT = /[!-/:-@[-`{-~]/;

type ValueChunk = { vs: number; rs: number; vl: number; rl: number };

/**
 * Tile a text node's decoded `value` against its raw source slice exactly the
 * way the decoder walks it (`decodeString` is the decoder the remark pipeline
 * itself applies): backslash escapes, RECOGNIZED character references —
 * decoded length taken from the decoder, so astral named references need no
 * assumptions — and unrecognized spellings (an ampersand + name + semicolon
 * the decoder does not know) kept
 * verbatim one-for-one. Every chunk's decode is checked against `value`; any
 * mismatch returns null and the caller falls back to raw-spelling scanning.
 *
 * Verbatim port of `valueSourceChunks` in `src/components/notes/NotePreview.tsx`:
 * the reader renders wikilinks it finds on the DECODED value, so the index
 * and the rewriter must recognize the SAME occurrences through the SAME
 * tiling — a target spelled with character references is an embed of the
 * decoded note name everywhere.
 */
function valueSourceChunks(value: string, raw: string): ValueChunk[] | null {
  const chunks: ValueChunk[] = [];
  let vi = 0;
  let si = 0;
  const push = (vl: number, rl: number, decoded: string): boolean => {
    if (value.slice(vi, vi + vl) !== decoded) return false;
    chunks.push({ vs: vi, rs: si, vl, rl });
    vi += vl;
    si += rl;
    return true;
  };
  while (si < raw.length) {
    if (
      raw[si] === "\\" &&
      si + 1 < raw.length &&
      ASCII_PUNCT.test(raw[si + 1])
    ) {
      if (!push(1, 2, raw[si + 1])) return null;
      continue;
    }
    if (raw[si] === "&") {
      REF_SPELLING.lastIndex = si;
      const ref = REF_SPELLING.exec(raw);
      if (ref) {
        const decoded = decodeString(ref[0]);
        if (!push(decoded.length, ref[0].length, decoded)) return null;
        continue;
      }
    }
    if (!push(1, 1, raw[si])) return null;
  }
  return vi === value.length ? chunks : null;
}

/**
 * True when the value char at `valueIndex` came from a backslash-escaped
 * source spelling. Escapes are a SOURCE-side fact the decoded value cannot
 * see, so the check runs on the decoder's own tiling: the char's source
 * spelling is an escape chunk. (The reader's `isEscapedOccurrence` uses the
 * same rule — counting raw backslashes against decoded indices would
 * misalign as soon as a character reference precedes the escape.)
 */
function isEscapedValueIndex(
  chunks: readonly ValueChunk[],
  raw: string,
  valueIndex: number,
): boolean {
  for (const chunk of chunks) {
    if (chunk.vs <= valueIndex && valueIndex < chunk.vs + chunk.vl) {
      return chunk.rl === 2 && chunk.vl === 1 && raw[chunk.rs] === "\\";
    }
  }
  return false;
}

/**
 * One wikilink/embed occurrence in a text node, in SOURCE coordinates.
 */
type WikiOccurrence = {
  /** Decoded inner text between the brackets. */
  inner: string;
  /** Decoded target (`#heading`/`|alias` dropped); null when none. */
  target: string | null;
  /** Source offset the occurrence starts at (includes a `!` embed marker). */
  at: number;
  /** Source span of the whole occurrence (excluded from unlinked scans). */
  start: number;
  end: number;
  /** Source span of the target text — the only span a rewrite replaces. */
  targetStart: number | null;
  targetEnd: number | null;
};

/**
 * Wikilink occurrences of one text node, found on the parser's DECODED value
 * exactly the way the reader finds them (`splitTextNode` in NotePreview), with
 * every span mapped back to raw source offsets through the decoded-text tiling
 * above. Recognition therefore agrees with rendering (an embed whose target is
 * spelled with character references names the decoded note everywhere — the
 * index sees the mention, rename rewrites it), while a rewrite touches only
 * the target's raw source span and leaves the author's spelling around it
 * byte-exact. When the tiling cannot be recovered the raw-spelling scan runs
 * instead (pre-decoded behavior) — never a guess at spans.
 */
function wikiOccurrences(
  value: string,
  source: string,
  start: number,
  end: number,
): WikiOccurrence[] {
  const raw = source.slice(start, end);
  const chunks = valueSourceChunks(value, raw);
  if (!chunks) return rawWikiOccurrences(raw, start);
  const boundaryAt = (target: number): number | null => {
    for (const chunk of chunks) {
      if (chunk.vs === target) return chunk.rs;
      if (chunk.vs + chunk.vl === target) return chunk.rs + chunk.rl;
    }
    return target === value.length ? raw.length : null;
  };
  const out: WikiOccurrence[] = [];
  let cursor = 0;
  while (cursor < value.length) {
    const open = value.indexOf("[[", cursor);
    if (open === -1) break;
    if (isEscapedValueIndex(chunks, raw, open)) {
      cursor = open + 2;
      continue;
    }
    const close = value.indexOf("]]", open + 2);
    if (close === -1) break;
    const inner = value.slice(open + 2, close);
    if (!isWikiInner(inner)) {
      cursor = open + 2;
      continue;
    }
    // `![[...]]` spans include the marker, exactly as the reader consumes it.
    const marker = open - 1;
    const embedMarker =
      marker >= 0 &&
      value[marker] === "!" &&
      !isEscapedValueIndex(chunks, raw, marker);
    const span = wikiTargetSpan(inner);
    const occurrenceStart = boundaryAt(embedMarker ? marker : open);
    const occurrenceEnd = boundaryAt(close + 2);
    const targetStart = span ? boundaryAt(open + 2 + span.start) : null;
    const targetEnd = span ? boundaryAt(open + 2 + span.end) : null;
    if (
      occurrenceStart !== null &&
      occurrenceEnd !== null &&
      targetStart !== null &&
      targetEnd !== null
    ) {
      out.push({
        inner,
        target: parseWikiTarget(inner),
        at: start + occurrenceStart,
        start: start + occurrenceStart,
        end: start + occurrenceEnd,
        targetStart: start + targetStart,
        targetEnd: start + targetEnd,
      });
    }
    cursor = close + 2;
  }
  return out;
}

/** Pre-decoded fallback: the raw-spelling scan over the raw source slice. */
function rawWikiOccurrences(raw: string, start: number): WikiOccurrence[] {
  const out: WikiOccurrence[] = [];
  for (const m of raw.matchAll(WIKILINK)) {
    const at = m.index ?? 0;
    if (isEscaped(raw, at)) continue;
    const inner = m[2];
    const span = wikiTargetSpan(inner);
    out.push({
      inner,
      target: parseWikiTarget(inner),
      at: start + at,
      start: start + at,
      end: start + at + m[0].length,
      targetStart: span ? start + at + m[1].length + 2 + span.start : null,
      targetEnd: span ? start + at + m[1].length + 2 + span.end : null,
    });
  }
  return out;
}

/** CommonMark reference-label normalization for definition lookup. */
function normalizeIdentifier(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Reference definitions by normalized label, for reference links. */
function collectDefinitions(root: MdNode): Map<string, string> {
  const defs = new Map<string, string>();
  const walk = (node: MdNode) => {
    if (
      node.type === "definition" &&
      node.identifier &&
      typeof node.url === "string"
    ) {
      // CommonMark: the first matching definition takes precedence — the
      // reader renders the first href and ignores later duplicates.
      const key = normalizeIdentifier(node.identifier);
      if (!defs.has(key)) defs.set(key, node.url);
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(root);
  return defs;
}

/**
 * Markdown link destination to either a format-dependent bare target or the
 * reader's exact `note:` path form, mirroring the reader's anchor:
 * `#heading` stays local, real schemes are never notes. The `note:` form is
 * the reader's own resolved-link URL — an exact workspace path that
 * `NoteAnchor` opens as-is, so it is never re-read through link-format
 * resolution (a duplicate basename must not swallow it).
 */
function classifyDestination(raw: string): {
  target: string | null;
  exact: string | null;
} {
  let value = raw.trim();
  if (value.startsWith("<") && value.endsWith(">")) value = value.slice(1, -1);
  value = value.trim();
  if (!value || value.startsWith("#")) return { target: null, exact: null };
  if (value.startsWith(NOTE_SCHEME)) {
    const decoded = safeDecode(value.slice(NOTE_SCHEME.length));
    return decoded && isSafeNotePath(decoded)
      ? { target: null, exact: decoded }
      : { target: null, exact: null };
  }
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value);
  if (scheme || value.startsWith("//")) return { target: null, exact: null };
  return {
    target: safeDecode(value.split("#")[0].split("?")[0]) || null,
    exact: null,
  };
}

/** One-line context for a hit: the trimmed line, windowed when very long. */
function oneLineContext(line: string, at: number): string {
  const text = line.trim();
  if (text.length <= CONTEXT_MAX) return text;
  const atText = at - (line.length - line.trimStart().length);
  const start = Math.max(
    0,
    Math.min(Math.max(0, atText) - 80, text.length - CONTEXT_MAX),
  );
  const end = Math.min(text.length, start + CONTEXT_MAX);
  return (
    (start > 0 ? "…" : "") +
    text.slice(start, end) +
    (end < text.length ? "…" : "")
  );
}

function compareHits(a: BacklinkHit, b: BacklinkHit): number {
  if (a.source !== b.source) return a.source < b.source ? -1 : 1;
  return a.line - b.line;
}

/**
 * One note's link and prose extraction, independent of every other note.
 * Kept separate from the cross-file resolution below so a cache (the note
 * index) can scan a file once and reuse the result until its bytes change.
 * `buildBacklinkIndex` produces this itself when a caller only has content.
 */
export type NoteMentionToken = {
  /** Source offset of the link. */
  at: number;
  /** Wikilink target, or null for a Markdown destination. */
  target: string | null;
  /** Exact note path for a `note:` destination. */
  exact: string | null;
};

export type NoteMentionProse = {
  start: number;
  slice: string;
  excluded: [number, number][];
};

export type NoteMentionScan = {
  /** Source lines, split on `\n` exactly as the reader counts them. */
  lines: string[];
  /** Offset of each line's first character. */
  lineStarts: number[];
  tokens: NoteMentionToken[];
  prose: NoteMentionProse[];
};

/** Extract every link token and prose span from one note's source. */
export function scanNoteMentions(content: string): NoteMentionScan {
  const lines = content.split("\n");
  const lineStarts = [0];
  for (let i = 0; i < content.length; i++) {
    if (content[i] === "\n") lineStarts.push(i + 1);
  }

  // Extract from the reader's Markdown tree: text nodes hold prose (and
  // the wikilinks the reader splits out of them), link nodes hold
  // destinations, everything else — code, raw HTML, reference definitions
  // and link labels — is neither a link nor plain-text mention.
  const root = parseMarkdown(content);
  const defs = collectDefinitions(root);
  const tokens: NoteMentionToken[] = [];
  const prose: NoteMentionProse[] = [];
  const visit = (node: MdNode): void => {
    const pos = node.position;
    switch (node.type) {
      case "text": {
        if (!pos || typeof node.value !== "string") break;
        const slice = content.slice(pos.start.offset, pos.end.offset);
        const excluded: [number, number][] = [];
        // Wikilinks are found on the DECODED value (the reader's own
        // recognition) and mapped back to source offsets — so a target
        // spelled with character references is the mention of the decoded
        // note name the renderer shows, while code and literal shapes stay
        // excluded.
        for (const occ of wikiOccurrences(
          node.value,
          content,
          pos.start.offset,
          pos.end.offset,
        )) {
          excluded.push([
            occ.start - pos.start.offset,
            occ.end - pos.start.offset,
          ]);
          tokens.push({ at: occ.at, target: occ.target, exact: null });
        }
        prose.push({ start: pos.start.offset, slice, excluded });
        break;
      }
      case "link": {
        if (!pos || typeof node.url !== "string") break;
        tokens.push({
          at: pos.start.offset,
          ...classifyDestination(node.url),
        });
        break; // the label is link source, never plain prose
      }
      case "linkReference": {
        if (!pos) break;
        const def = defs.get(normalizeIdentifier(node.identifier ?? ""));
        if (def !== undefined)
          tokens.push({ at: pos.start.offset, ...classifyDestination(def) });
        break;
      }
      case "image":
      case "imageReference":
      case "definition":
      case "code":
      case "inlineCode":
      case "html":
        break; // assets, link machinery and code: never links, never prose
      default:
        for (const child of node.children ?? []) visit(child);
    }
  };
  visit(root);
  return { lines, lineStarts, tokens, prose };
}

/** 1-based line number for a source offset inside a scan. */
function noteMentionLine(scan: NoteMentionScan, offset: number): number {
  let low = 0;
  let high = scan.lineStarts.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (scan.lineStarts[mid] <= offset) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** One-line context at a source offset inside a scan. */
function noteMentionContext(scan: NoteMentionScan, offset: number): string {
  const line = noteMentionLine(scan, offset);
  return oneLineContext(
    scan.lines[line - 1].replace(/\r$/, ""),
    offset - scan.lineStarts[line - 1],
  );
}

/**
 * Pure backlink index over the vault's notes. `linked` holds sources whose
 * link syntax resolves to the target through the exact `resolveObsidianNote`
 * contract — or, for the reader's `note:` link form, the exact path the
 * reader would open; `unlinked` holds plain-text occurrences of the target's
 * basename outside code and link machinery. A mention is classified as one
 * or the other, never both. Unlinked mentions are name-based: every note
 * sharing the target's basename sees them, and only the note's own file is
 * excluded (a note mentioning itself is not a backlink). Links, reference
 * definitions and code boundaries come from the same Markdown tree the
 * reader parses. `content: null` marks a note that is listed but unreadable:
 * its path stays in the resolution namespace — so a duplicate basename still
 * makes a bare target ambiguous — but it contributes no hits. Every file
 * gets an entry, hits sorted by source then line. Link-shaped text that
 * resolves to nothing is left inert — neither linked nor a plain-text
 * mention — exactly as the reader renders it.
 */
export function buildBacklinkIndex(
  files: { path: string; content: string | null; scan?: NoteMentionScan }[],
  settings: LinkSettings,
): Map<string, BacklinksResult> {
  const notes = Array.from(new Set(files.map((file) => file.path))).sort();
  const noteSet = new Set(notes);
  const index = new Map<string, BacklinksResult>(
    notes.map((path) => [path, { linked: [], unlinked: [] }]),
  );
  const byBasename = new Map<string, string[]>();
  for (const path of notes) {
    const base = posix.basename(path.replace(NOTE_EXTENSION, ""));
    const key = base.toLowerCase();
    const owners = byBasename.get(key);
    if (owners) owners.push(path);
    else byBasename.set(key, [path]);
  }

  const scanned = new Set<string>();
  for (const file of files) {
    if (scanned.has(file.path)) continue;
    scanned.add(file.path);
    if (file.content === null) continue;
    const scan = file.scan ?? scanNoteMentions(file.content);
    const lineOf = (offset: number): number => noteMentionLine(scan, offset);
    const contextAt = (offset: number): string =>
      noteMentionContext(scan, offset);
    const { tokens, prose } = scan;

    const linkedSeen = new Set<string>();
    for (const token of tokens) {
      let resolved: string | null = null;
      if (token.exact !== null) {
        // `note:` destinations are exact paths — the reader opens them as-is.
        resolved = noteSet.has(token.exact) ? token.exact : null;
      } else if (token.target) {
        resolved = resolveObsidianNote(
          token.target,
          notes,
          file.path,
          settings,
        ).path;
      }
      if (!resolved || resolved === file.path) continue;
      const line = lineOf(token.at);
      const key = `${resolved}\u0000${line}`;
      if (linkedSeen.has(key)) continue;
      linkedSeen.add(key);
      index.get(resolved)?.linked.push({
        source: file.path,
        line,
        context: contextAt(token.at),
      });
    }

    const unlinkedSeen = new Set<string>();
    for (const [group, owners] of byBasename) {
      const targets = owners.filter((path) => path !== file.path);
      if (!targets.length) continue;
      const base = posix.basename(owners[0].replace(NOTE_EXTENSION, ""));
      for (const node of prose) {
        for (const m of node.slice.matchAll(
          new RegExp(escapeRegExp(base), "gi"),
        )) {
          const at = m.index ?? 0;
          const end = at + m[0].length;
          if (at > 0 && WORD_CHAR.test(node.slice[at - 1])) continue;
          if (end < node.slice.length && WORD_CHAR.test(node.slice[end]))
            continue;
          if (overlapsAny(node.excluded, at, end)) continue;
          const line = lineOf(node.start + at);
          const key = `${group}\u0000${line}`;
          if (unlinkedSeen.has(key)) continue;
          unlinkedSeen.add(key);
          for (const path of targets) {
            index.get(path)?.unlinked.push({
              source: file.path,
              line,
              context: contextAt(node.start + at),
            });
          }
        }
      }
    }
  }

  for (const result of index.values()) {
    result.linked.sort(compareHits);
    result.unlinked.sort(compareHits);
  }
  return index;
}

/* ------------------------------------------------------------------ *
 * Rename/move link rewriting
 * ------------------------------------------------------------------ */

/**
 * Span of the trimmed target text inside a wikilink's inner span, matching
 * `parseWikiTarget`'s reading (`#heading` and `|alias` are not the target).
 */
function wikiTargetSpan(inner: string): { start: number; end: number } | null {
  if (!inner || inner.length > 512 || /[\n\r[\]]/.test(inner)) return null;
  const pipe = inner.indexOf("|");
  const left = pipe === -1 ? inner : inner.slice(0, pipe);
  const hash = left.indexOf("#");
  const raw = hash === -1 ? left : left.slice(0, hash);
  const lead = raw.length - raw.trimStart().length;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return { start: lead, end: lead + trimmed.length };
}

/**
 * Destination span inside a link's source (`[label](dest "title")`,
 * `<note:…>` autolink, or `[id]: dest "title"` definition), so a rewrite can
 * replace the destination alone and leave the label, title and punctuation
 * byte-exact. `bracketed` reports whether the destination sits inside `<…>`
 * so a rewrite can fill the existing brackets instead of nesting a second
 * pair. Returns null when the source cannot be scanned — the token is then
 * left untouched rather than guessed at.
 */
function destinationSpan(
  slice: string,
  form: "link" | "definition" | "autolink",
): { start: number; end: number; bracketed: boolean } | null {
  let i = 0;
  if (form === "autolink") {
    if (slice[0] !== "<") return null;
    const close = slice.indexOf(">");
    return close === -1 ? null : { start: 1, end: close, bracketed: true };
  }
  while (i < slice.length && (slice[i] === " " || slice[i] === "\t")) i++;
  if (slice[i] !== "[") return null;
  let depth = 0;
  for (; i < slice.length; i++) {
    const c = slice[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "[") depth += 1;
    else if (c === "]") {
      depth -= 1;
      if (depth === 0) {
        i++;
        break;
      }
    }
  }
  if (form === "link") {
    if (slice[i] !== "(") return null;
    i++;
  } else {
    if (slice[i] !== ":") return null;
    i++;
  }
  // CommonMark allows whitespace before the destination; skip it so the
  // splice covers the destination itself, not the space before it.
  while (i < slice.length && (slice[i] === " " || slice[i] === "\t")) i++;
  if (slice[i] === "<") {
    const close = slice.indexOf(">", i + 1);
    return close === -1 ? null : { start: i + 1, end: close, bracketed: true };
  }
  const start = i;
  let parens = 0;
  for (; i < slice.length; i++) {
    const c = slice[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "(") parens += 1;
    else if (c === ")") {
      if (parens === 0) break;
      parens -= 1;
    } else if (c === " " || c === "\t" || c === "\n" || c === "\r") break;
  }
  return { start, end: i, bracketed: false };
}

type RewriteEdit = { start: number; end: number; replacement: string };

/**
 * Pure rename rewrite. Returns new contents for every file whose links the
 * move changes — only links that resolved BEFORE the move are ever touched,
 * so unresolved and ambiguous links stay byte-identical (Review Focus 3):
 * - every link that resolved to `from` is re-pointed at the moved note;
 * - the moved note's own outgoing links/embeds/reference destinations are
 *   resolved against its PRE-move location and rewritten only when the same
 *   text no longer means the same note from the new location (a `[B](./B.md)`
 *   that named `Folder/B.md` follows the move; one that still means the same
 *   note stays byte-identical).
 * New target text follows `linkTextFor` (the `linkFor` rules: shortest-unique
 * / source-relative / vault-root per `settings`, validated to read back as
 * the selected target from the writing note's post-move location); each link
 * keeps its own written syntax (wikilink, Markdown link, reference
 * definition, `note:` URL) and everything outside the target text — alias,
 * heading, label, title, escapes — is preserved byte-exact. Unreadable
 * entries (`content: null`) keep their namespace so duplicate basenames stay
 * ambiguous, but contribute no rewrites. The renamed note may appear in the
 * result (its own self-links follow the move; relative text is computed from
 * its new location).
 */
export function rewriteLinks(
  files: { path: string; content: string | null }[],
  from: string,
  to: string,
  settings: LinkSettings,
): { path: string; content: string }[] {
  const notes = Array.from(new Set(files.map((file) => file.path)));
  const noteSet = new Set(notes);
  // New-link text is written against the post-move namespace.
  const renamedNotes = notes.map((path) => (path === from ? to : path));
  const renamedNoteSet = new Set(renamedNotes);
  // Frontmatter aliases travel with the note, so the pre-move index answers
  // "did this text name the moved note?" and the post-move index answers the
  // same question after the move. Read from bytes already in hand: a rename
  // must never require a second vault walk.
  const aliasesOf = new Map<string, string[]>();
  for (const file of files) {
    if (aliasesOf.has(file.path)) continue;
    aliasesOf.set(
      file.path,
      file.content === null ? [] : readAliases(file.content),
    );
  }
  const aliasesBefore = aliasIndex(
    notes.map((path) => ({ path, aliases: aliasesOf.get(path) ?? [] })),
  );
  const aliasesAfter = aliasIndex(
    renamedNotes.map((path) => ({
      path,
      aliases: aliasesOf.get(path === to ? from : path) ?? [],
    })),
  );
  const out: { path: string; content: string }[] = [];
  const scanned = new Set<string>();

  for (const file of files) {
    if (scanned.has(file.path)) continue;
    scanned.add(file.path);
    if (file.content === null) continue;
    const content = file.content;
    // The region is a byte range, not a parse: the `---` members are the
    // block, so edits inside it address the original bytes exactly.
    const frontmatter = frontmatterSpan(content);
    // The moved note itself rewrites relative to where it will live.
    const isMoved = file.path === from;
    const sourcePath = isMoved ? to : file.path;

    const root = parseMarkdown(content);
    // First definition wins (CommonMark); a definition is link machinery and
    // is rewritten only when a reference resolves through it to `from`.
    const defs = new Map<string, { url: string; node: MdNode }>();
    const collect = (node: MdNode) => {
      if (
        node.type === "definition" &&
        node.identifier &&
        typeof node.url === "string"
      ) {
        const key = normalizeIdentifier(node.identifier);
        if (!defs.has(key)) defs.set(key, { url: node.url, node });
      }
      for (const child of node.children ?? []) collect(child);
    };
    collect(root);

    // Resolution in one namespace: `pre` is the meaning the text had BEFORE
    // the move (source = the pre-move location, pre-move listing); `post` is
    // what the same text means AFTER it (source = the post-move location,
    // post-move listing).
    const resolveIn = (
      target: string | null,
      exact: string | null,
      namespace: readonly string[],
      namespaceSet: ReadonlySet<string>,
      source: string,
      aliases: NoteAliasMap,
    ): string | null => {
      if (exact !== null) return namespaceSet.has(exact) ? exact : null;
      if (target)
        return resolveObsidianNote(target, namespace, source, settings, aliases)
          .path;
      return null;
    };
    const resolvePre = (target: string | null, exact: string | null) =>
      resolveIn(target, exact, notes, noteSet, file.path, aliasesBefore);
    const resolvePost = (target: string | null, exact: string | null) =>
      resolveIn(
        target,
        exact,
        renamedNotes,
        renamedNoteSet,
        sourcePath,
        aliasesAfter,
      );

    /**
     * What the link must become — or null when its bytes must not change.
     * Only previously-resolved links are ever touched: a link to the renamed
     * note follows it (`dest` = `to`); a moved note's own outgoing links keep
     * their target (`dest` = the pre-move target) unless the same text stops
     * meaning it from the new location; everything else — unresolved,
     * ambiguous, or still meaning the same note — stays byte-identical.
     */
    const plan = (
      target: string | null,
      exact: string | null,
    ): { dest: string } | null => {
      const pre = resolvePre(target, exact);
      if (pre === null) return null;
      if (pre === from) return { dest: to };
      if (!isMoved) return null;
      return resolvePost(target, exact) === pre ? null : { dest: pre };
    };

    // New target text follows `linkTextFor`, which validates the text reads
    // back as `dest` from the post-move namespace and source path (an
    // ambiguous spelling becomes the explicit root form).
    const newTargetText = (dest: string) =>
      linkTextFor(dest, { notes: renamedNotes, settings, from: sourcePath });
    // An explicitly root-qualified link (`[[/Plan]]`, `[x](/Plan.md)`) keeps
    // its root form across the move (`[[/Next]]`) — dropping the `/` could
    // leave a bare spelling that reads back as ambiguous after the rename.
    const rootQualifiedText = (target: string | null, dest: string) =>
      target && target.startsWith("/")
        ? "/" + dest.replace(NOTE_EXTENSION, "")
        : null;
    const replacementText = (target: string | null, dest: string) =>
      rootQualifiedText(target, dest) ?? newTargetText(dest);

    const edits: RewriteEdit[] = [];
    const defEdits = new Map<MdNode, RewriteEdit>();

    const rewriteDestination = (
      node: MdNode,
      resolvedVia: { target: string | null; exact: string | null },
      dest: string,
    ) => {
      const pos = node.position;
      if (!pos || typeof node.url !== "string") return;
      const slice = content.slice(pos.start.offset, pos.end.offset);
      const form =
        node.type === "definition"
          ? "definition"
          : slice.startsWith("<")
            ? "autolink"
            : "link";
      const span = destinationSpan(slice, form);
      if (!span) return;
      const replacement =
        resolvedVia.exact !== null
          ? // The reader's own resolved-link URL: the exact new path.
            NOTE_SCHEME + encodeURIComponent(dest)
          : markdownHref(
              replacementText(resolvedVia.target, dest),
              span.bracketed,
            ) + destinationSuffix(node.url);
      const edit = {
        start: pos.start.offset + span.start,
        end: pos.start.offset + span.end,
        replacement,
      };
      if (node.type === "definition") defEdits.set(node, edit);
      else edits.push(edit);
    };

    const visit = (node: MdNode): void => {
      const pos = node.position;
      switch (node.type) {
        case "text": {
          if (!pos || typeof node.value !== "string") break;
          for (const occ of wikiOccurrences(
            node.value,
            content,
            pos.start.offset,
            pos.end.offset,
          )) {
            if (occ.targetStart === null || occ.targetEnd === null) continue;
            // The frontmatter region is owned by the explicit pass below:
            // Markdown happens to read some YAML shapes as lists, but the
            // region's contract cannot depend on that accident (a block
            // sequence indented past four spaces parses as code, not text).
            if (
              frontmatter &&
              occ.targetStart >= frontmatter.interiorStart &&
              occ.targetStart < frontmatter.interiorEnd
            )
              continue;
            const planned = plan(occ.target, null);
            if (!planned) continue;
            // Replace only the target text: `!`, `#heading` and `|alias`
            // stay byte-exact around it.
            edits.push({
              start: occ.targetStart,
              end: occ.targetEnd,
              replacement: replacementText(occ.target, planned.dest),
            });
          }
          break;
        }
        case "link": {
          if (!pos || typeof node.url !== "string") break;
          const via = classifyDestination(node.url);
          const planned = plan(via.target, via.exact);
          if (planned) rewriteDestination(node, via, planned.dest);
          break; // the label is link source, never rewritten
        }
        case "linkReference": {
          if (!pos) break;
          const def = defs.get(normalizeIdentifier(node.identifier ?? ""));
          if (!def) break;
          const via = classifyDestination(def.url);
          const planned = plan(via.target, via.exact);
          if (planned) rewriteDestination(def.node, via, planned.dest);
          break;
        }
        case "image":
        case "imageReference":
        case "definition":
        case "code":
        case "inlineCode":
        case "html":
          break; // assets, link machinery and code: never rewritten here
        default:
          for (const child of node.children ?? []) visit(child);
      }
    };
    visit(root);
    for (const edit of defEdits.values()) edits.push(edit);

    // The frontmatter pass: every wikilink between the delimiters resolves
    // through the same `plan` (and therefore the same rules, aliases and
    // pre/post namespace) as the body, and only the target's byte span is
    // replaced. The interior is scanned raw because YAML is not Markdown:
    // its quoting, indentation and block scalars have no Markdown node shape.
    if (frontmatter) {
      const interior = content.slice(
        frontmatter.interiorStart,
        frontmatter.interiorEnd,
      );
      for (const occ of rawWikiOccurrences(
        interior,
        frontmatter.interiorStart,
      )) {
        if (occ.targetStart === null || occ.targetEnd === null) continue;
        const planned = plan(occ.target, null);
        if (!planned) continue;
        edits.push({
          start: occ.targetStart,
          end: occ.targetEnd,
          replacement: replacementText(occ.target, planned.dest),
        });
      }
    }

    if (!edits.length) continue;
    let rewritten = content;
    edits.sort((a, b) => b.start - a.start);
    for (const edit of edits) {
      rewritten =
        rewritten.slice(0, edit.start) +
        edit.replacement +
        rewritten.slice(edit.end);
    }
    out.push({ path: file.path, content: rewritten });
  }
  return out;
}

/** Fragment/query tail of a raw destination, preserved verbatim on rewrite. */
function destinationSuffix(raw: string): string {
  const hash = raw.indexOf("#");
  const query = raw.indexOf("?");
  const at = hash === -1 ? query : query === -1 ? hash : Math.min(hash, query);
  return at === -1 ? "" : raw.slice(at);
}
