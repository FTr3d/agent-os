import { promises as fs } from "node:fs";
import { join, posix } from "node:path";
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
  const settings = options.settings ?? DEFAULT_LINKS;
  const targetPath = strip(target);
  let text: string;
  if (settings.newLinkFormat === "absolute") text = targetPath;
  else if (settings.newLinkFormat === "relative" && options.from)
    text =
      posix.relative(posix.dirname(options.from), targetPath) ||
      posix.basename(targetPath);
  else text = shortestUnique(targetPath, options.notes);
  if (!text) text = posix.basename(targetPath);

  const alias = options.alias;
  if (settings.useMarkdownLinks) {
    const href = /[\s()]/.test(text)
      ? `<${text.replace(/ /g, "%20")}.md>`
      : `${text}.md`;
    return `[${alias ?? posix.basename(text)}](${href})`;
  }
  return alias && alias !== text
    ? `[[${text}|${alias}]]`
    : `[[${text}]]`;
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
  const decoded = safeDecode(target);
  if (!decoded || decoded.startsWith("/") || decoded.includes("\\")) {
    return null;
  }
  const parts = currentPath.split("/").slice(0, -1);
  for (const segment of decoded.split("/")) {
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

const WIKILINK = /(!?)\[\[([^\[\]\n\r]*)\]\]/g;
const MARKDOWN_LINK =
  /(!?)\[([^\[\]\n\r]*)\]\(\s*(<[^<>\n\r]*>|[^()\s]*)\s*(?:"[^"\n\r]*"|'[^'\n\r]*'|\([^()\n\r]*\))?\s*\)/g;
const CODE_SPAN = /(`+)[^`]*?\1(?!`)/g;
const FENCE = /^(`{3,}|~{3,})(.*)$/;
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

/**
 * Markdown link URL to its bare note target, mirroring the reader's anchor:
 * `#heading` stays local, real schemes are never notes (except the reader's
 * own `note:` form), and everything else is decoded and split at `#` / `?`.
 */
function markdownLinkTarget(raw: string): string | null {
  let value = raw.trim();
  if (value.startsWith("<") && value.endsWith(">")) value = value.slice(1, -1);
  value = value.trim();
  if (!value || value.startsWith("#")) return null;
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value);
  if (scheme) {
    if (scheme[1].toLowerCase() !== NOTE_SCHEME.slice(0, -1)) return null;
    const decoded = safeDecode(value.slice(NOTE_SCHEME.length));
    return decoded && isSafeNotePath(decoded) ? decoded : null;
  }
  if (value.startsWith("//")) return null;
  return safeDecode(value.split("#")[0].split("?")[0]) || null;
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
 * contract; `unlinked` holds plain-text occurrences of the target's basename
 * outside code fences, inline code and link source. A mention is classified
 * as one or the other, never both. Unlinked mentions are name-based: every
 * note sharing the target's basename sees them, and only the note's own file
 * is excluded (a note mentioning itself is not a backlink). Every file gets an
 * entry, hits sorted by source then line. Link-shaped text that resolves to
 * nothing is left inert — neither linked nor a plain-text mention — exactly as
 * the reader renders it.
 */
export function buildBacklinkIndex(
  files: { path: string; content: string }[],
  settings: WorkspaceLinkSettings,
): Map<string, BacklinksResult> {
  const notes = Array.from(new Set(files.map((file) => file.path))).sort();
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
    const lines = file.content.split("\n");
    let fence: { char: string; length: number } | null = null;
    for (let i = 0; i < lines.length; i++) {
      const text = lines[i].replace(/\r$/, "");
      const trimmed = text.trim();
      const fenceMatch = FENCE.exec(trimmed);
      if (fence) {
        if (
          fenceMatch &&
          fenceMatch[1][0] === fence.char &&
          fenceMatch[1].length >= fence.length &&
          fenceMatch[2].trim() === ""
        ) {
          fence = null;
        }
        continue;
      }
      if (fenceMatch) {
        fence = { char: fenceMatch[1][0], length: fenceMatch[1].length };
        continue;
      }
      const line = i + 1;

      // Link source and code are never plain text: collect their spans first,
      // then resolve the link targets and scan the prose around them.
      const spans: [number, number][] = [];
      for (const m of text.matchAll(CODE_SPAN)) {
        spans.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
      }
      const tokens: { at: number; target: string | null }[] = [];
      for (const m of text.matchAll(WIKILINK)) {
        const start = m.index ?? 0;
        const end = start + m[0].length;
        if (overlapsAny(spans, start, end) || isEscaped(text, start)) continue;
        spans.push([start, end]);
        tokens.push({ at: start, target: parseWikiTarget(m[2]) });
      }
      for (const m of text.matchAll(MARKDOWN_LINK)) {
        const start = m.index ?? 0;
        const end = start + m[0].length;
        if (overlapsAny(spans, start, end) || isEscaped(text, start)) continue;
        spans.push([start, end]);
        tokens.push({ at: start, target: markdownLinkTarget(m[3]) });
      }

      const linkedThisLine = new Set<string>();
      for (const token of tokens) {
        if (!token.target) continue;
        const resolved = resolveObsidianNote(
          token.target,
          notes,
          file.path,
          settings,
        ).path;
        if (!resolved || resolved === file.path) continue;
        if (linkedThisLine.has(resolved)) continue;
        linkedThisLine.add(resolved);
        index.get(resolved)?.linked.push({
          source: file.path,
          line,
          context: oneLineContext(text, token.at),
        });
      }

      for (const [, owners] of byBasename) {
        const base = posix
          .basename(owners[0].replace(NOTE_EXTENSION, ""));
        const targets = owners.filter((path) => path !== file.path);
        if (!targets.length) continue;
        let at: number | null = null;
        for (const m of text.matchAll(new RegExp(escapeRegExp(base), "gi"))) {
          const start = m.index ?? 0;
          const end = start + m[0].length;
          if (start > 0 && WORD_CHAR.test(text[start - 1])) continue;
          if (end < text.length && WORD_CHAR.test(text[end])) continue;
          if (overlapsAny(spans, start, end)) continue;
          at = start;
          break;
        }
        if (at === null) continue;
        for (const path of targets) {
          index.get(path)?.unlinked.push({
            source: file.path,
            line,
            context: oneLineContext(text, at),
          });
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
