import { promises as fs } from "node:fs";
import { join, posix } from "node:path";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type {
  BacklinkHit,
  BacklinksResult,
  WorkspaceLinkSettings,
} from "../shared/types.js";

export type LinkSettings = {
  useMarkdownLinks: boolean;
  newLinkFormat: "shortest" | "relative" | "absolute";
};

export const DEFAULT_LINKS: LinkSettings = {
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
};

/**
 * Read the vault's own Obsidian settings. Unknown or invalid values fall back
 * to the defaults rather than inventing a syntax the vault does not use.
 */
export async function readLinkSettings(root: string): Promise<LinkSettings> {
  return (await readLinkSettingsDetail(root)).settings;
}

export type LinkSettingsResult = {
  settings: LinkSettings;
  source: "obsidian" | "default";
  detail: string;
};

/**
 * Authoritative link settings with provenance. The detail text is bounded and
 * never contains an absolute host path.
 */
export async function readLinkSettingsDetail(
  root: string,
): Promise<LinkSettingsResult> {
  let text: string;
  try {
    text = await fs.readFile(join(root, ".obsidian", "app.json"), "utf8");
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    return {
      settings: { ...DEFAULT_LINKS },
      source: "default",
      detail: missing
        ? "No .obsidian/app.json was found; shortest wikilinks are assumed."
        : "The .obsidian/app.json settings file is unreadable; defaults are assumed.",
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      settings: { ...DEFAULT_LINKS },
      source: "default",
      detail:
        "The .obsidian/app.json settings file is not valid JSON; defaults are assumed.",
    };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return {
      settings: { ...DEFAULT_LINKS },
      source: "default",
      detail:
        "The .obsidian/app.json settings file has an invalid shape; defaults are assumed.",
    };
  const value = raw as Record<string, unknown>;
  const format =
    value.newLinkFormat === "relative" || value.newLinkFormat === "absolute"
      ? value.newLinkFormat
      : "shortest";
  return {
    settings: {
      useMarkdownLinks: value.useMarkdownLinks === true,
      newLinkFormat: format,
    },
    source: "obsidian",
    detail: "Read from the workspace .obsidian/app.json settings.",
  };
}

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
  return alias && alias !== text
    ? `[[${text}|${alias}]]`
    : `[[${text}]]`;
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
export function objectRef(kind: "session" | "task" | "run", id: string): string {
  return `${kind}:${id}`;
}

export const OBJECT_REF = /\b(session|task|run):[A-Za-z0-9:_-]+/g;

/* ------------------------------------------------------------------ *
 * Obsidian link resolution (contract port)
 * ------------------------------------------------------------------ */

/**
 * Behavior-identical port of `resolveObsidianNotePath` from
 * `src/components/NotePreview.tsx` (with `isSafeNotePath` from
 * `src/navigation.ts`): the server build (`tsconfig.server.json`) only compiles
 * `server/` and `shared/` and cannot import the JSX reader. Every rule is
 * copied verbatim — unqualified targets read with the vault's configured
 * `newLinkFormat`, ambiguous and unresolved targets stay inert, traversal that
 * escapes the root is rejected. `tests/backlinks-api.test.ts` pins both
 * implementations to identical results so the port cannot drift.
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

function formatMode(
  format?:
    | ObsidianLinkFormat
    | { newLinkFormat: ObsidianLinkFormat }
    | null,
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
  format?:
    | ObsidianLinkFormat
    | { newLinkFormat: ObsidianLinkFormat }
    | null,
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
      notes.filter(
        (note) => isSafeNotePath(note) && NOTE_EXTENSION.test(note),
      ),
    ),
  );
  const lower = (value: string) => value.toLowerCase();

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
    !explicitRoot && currentPath
      ? relativeJoin(currentPath, withExt)
      : null;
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
    return { path: null, reason: "missing" };
  }

  if (mode.state === "configured" && mode.format === "relative") {
    // The vault writes source-relative links, so the other interpretation is
    // not a candidate: opening it would be a guess at a different note.
    const only = relative ? matchPath(relative) : { path: null };
    if (only.path) return { path: only.path, reason: "resolved" };
    return {
      path: null,
      reason: "ambiguous" in only && only.ambiguous ? "ambiguous" : "missing",
    };
  }
  if (mode.state === "configured" && mode.format === "absolute") {
    // The vault writes vault-root links; a same-spelling source-relative note
    // stays unresolved rather than being substituted.
    const only = matchPath(rootCandidate);
    if (only.path) return { path: only.path, reason: "resolved" };
    return {
      path: null,
      reason: "ambiguous" in only && only.ambiguous ? "ambiguous" : "missing",
    };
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
  return { path: null, reason: "missing" };
}

/** Convenience form; null covers every unresolved reason. */
export function resolveObsidianNotePath(
  target: string,
  notes: readonly string[],
  currentPath?: string,
  format?:
    | ObsidianLinkFormat
    | { newLinkFormat: ObsidianLinkFormat }
    | null,
): string | null {
  return resolveObsidianNote(target, notes, currentPath, format).path;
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
function parseWikiTarget(inner: string): string | null {
  if (!inner || inner.length > 512 || /[\n\r[\]]/.test(inner)) return null;
  const pipe = inner.indexOf("|");
  const targetPart = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
  const hash = targetPart.indexOf("#");
  const target = (hash === -1 ? targetPart : targetPart.slice(0, hash)).trim();
  return target || null;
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
    (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "")
  );
}

function compareHits(a: BacklinkHit, b: BacklinkHit): number {
  if (a.source !== b.source) return a.source < b.source ? -1 : 1;
  return a.line - b.line;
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
  files: { path: string; content: string | null }[],
  settings: WorkspaceLinkSettings,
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
    const content = file.content;
    const lines = content.split("\n");
    const lineStarts = [0];
    for (let i = 0; i < content.length; i++) {
      if (content[i] === "\n") lineStarts.push(i + 1);
    }
    const lineOf = (offset: number): number => {
      let low = 0;
      let high = lineStarts.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (lineStarts[mid] <= offset) low = mid + 1;
        else high = mid;
      }
      return low;
    };
    const contextAt = (offset: number): string => {
      const line = lineOf(offset);
      return oneLineContext(
        lines[line - 1].replace(/\r$/, ""),
        offset - lineStarts[line - 1],
      );
    };

    // Extract from the reader's Markdown tree: text nodes hold prose (and
    // the wikilinks the reader splits out of them), link nodes hold
    // destinations, everything else — code, raw HTML, reference definitions
    // and link labels — is neither a link nor plain-text mention.
    const root = parseMarkdown(content);
    const defs = collectDefinitions(root);
    const tokens: {
      at: number;
      target: string | null;
      exact: string | null;
    }[] = [];
    const prose: {
      start: number;
      slice: string;
      excluded: [number, number][];
    }[] = [];
    const visit = (node: MdNode): void => {
      const pos = node.position;
      switch (node.type) {
        case "text": {
          if (!pos) break;
          const slice = content.slice(pos.start.offset, pos.end.offset);
          const excluded: [number, number][] = [];
          for (const m of slice.matchAll(WIKILINK)) {
            const at = m.index ?? 0;
            if (isEscaped(slice, at)) continue;
            excluded.push([at, at + m[0].length]);
            tokens.push({
              at: pos.start.offset + at,
              target: parseWikiTarget(m[2]),
              exact: null,
            });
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
    return close === -1
      ? null
      : { start: 1, end: close, bracketed: true };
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
    return close === -1
      ? null
      : { start: i + 1, end: close, bracketed: true };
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
 * Pure rename rewrite. Returns new contents for every file that referenced
 * `from` — only links that resolved to `from` BEFORE the move are touched, so
 * unresolved and ambiguous links stay byte-identical (Review Focus 3). New
 * target text follows `linkTextFor` (the `linkFor` rules: shortest-unique /
 * source-relative / vault-root per `settings`); each link keeps its own
 * written syntax (wikilink, Markdown link, reference definition, `note:` URL)
 * and everything outside the target text — alias, heading, label, title,
 * escapes — is preserved byte-exact. Unreadable entries (`content: null`)
 * keep their namespace so duplicate basenames stay ambiguous, but contribute
 * no rewrites. The renamed note may appear in the result (its own self-links
 * follow the move; relative text is computed from its new location).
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
  const out: { path: string; content: string }[] = [];
  const scanned = new Set<string>();

  for (const file of files) {
    if (scanned.has(file.path)) continue;
    scanned.add(file.path);
    if (file.content === null) continue;
    const content = file.content;
    // The moved note itself rewrites relative to where it will live.
    const sourcePath = file.path === from ? to : file.path;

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

    const resolveTo = (target: string | null, exact: string | null) => {
      if (exact !== null) return noteSet.has(exact) ? exact : null;
      if (target)
        return resolveObsidianNote(target, notes, file.path, settings).path;
      return null;
    };
    const newTargetText = () =>
      linkTextFor(to, { notes: renamedNotes, settings, from: sourcePath });
    // An explicitly root-qualified link (`[[/Plan]]`, `[x](/Plan.md)`) keeps
    // its root form across the move (`[[/Next]]`) — dropping the `/` could
    // leave a bare spelling that reads back as ambiguous after the rename.
    const rootQualifiedText = (target: string | null) =>
      target && target.startsWith("/")
        ? "/" + to.replace(NOTE_EXTENSION, "")
        : null;

    const edits: RewriteEdit[] = [];
    const defEdits = new Map<MdNode, RewriteEdit>();

    const rewriteDestination = (
      node: MdNode,
      resolvedVia: { target: string | null; exact: string | null },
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
            NOTE_SCHEME + encodeURIComponent(to)
          : markdownHref(
              rootQualifiedText(resolvedVia.target) ?? newTargetText(),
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
          if (!pos) break;
          const slice = content.slice(pos.start.offset, pos.end.offset);
          for (const m of slice.matchAll(WIKILINK)) {
            const at = m.index ?? 0;
            if (isEscaped(slice, at)) continue;
            const inner = m[2];
            const span = wikiTargetSpan(inner);
            if (!span) continue;
            const target = parseWikiTarget(inner);
            if (!target || resolveTo(target, null) !== from) continue;
            // Replace only the target text: `!`, `#heading` and `|alias`
            // stay byte-exact around it.
            const innerStart = pos.start.offset + at + m[1].length + 2;
            edits.push({
              start: innerStart + span.start,
              end: innerStart + span.end,
              replacement: rootQualifiedText(target) ?? newTargetText(),
            });
          }
          break;
        }
        case "link": {
          if (!pos || typeof node.url !== "string") break;
          const via = classifyDestination(node.url);
          if (resolveTo(via.target, via.exact) === from)
            rewriteDestination(node, via);
          break; // the label is link source, never rewritten
        }
        case "linkReference": {
          if (!pos) break;
          const def = defs.get(normalizeIdentifier(node.identifier ?? ""));
          if (!def) break;
          const via = classifyDestination(def.url);
          if (resolveTo(via.target, via.exact) === from)
            rewriteDestination(def.node, via);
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

    if (!edits.length) continue;
    let rewritten = content;
    edits.sort((a, b) => b.start - a.start);
    for (const edit of edits) {
      rewritten =
        rewritten.slice(0, edit.start) + edit.replacement + rewritten.slice(edit.end);
    }
    out.push({ path: file.path, content: rewritten });
  }
  return out;
}

/** Fragment/query tail of a raw destination, preserved verbatim on rewrite. */
function destinationSuffix(raw: string): string {
  const hash = raw.indexOf("#");
  const query = raw.indexOf("?");
  const at =
    hash === -1 ? query : query === -1 ? hash : Math.min(hash, query);
  return at === -1 ? "" : raw.slice(at);
}
