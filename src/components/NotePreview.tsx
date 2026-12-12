import {
  createContext,
  useContext,
  createElement,
  isValidElement,
  useEffect,
  useMemo,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { decodeString } from "micromark-util-decode-string";
import { unified } from "unified";
import { isSafeNotePath } from "../navigation";
import {
  scheduleHideNoteHoverPreview,
  showNoteHoverPreview,
} from "./notes/HoverPreview";
import "./note-preview.css";

/**
 * Context passed to the optional resolvers. `currentPath` is the workspace-
 * relative path of the note being previewed, when the caller knows it.
 */
export type NotePreviewContext = {
  currentPath?: string;
};

/**
 * Recursion contract for `![[...]]` embeds (read-only transclusion). An
 * embed renders the target note's content via `NotePreview` at `depth + 1`;
 * `maxDepth` is pinned at 2 — an embed that would render past it is an inert
 * chip, never a guess. `ancestors` threads the transclusion chain
 * (outermost first) so self-embeds and cycles also stay inert.
 */
export type EmbedOptions = {
  /** Depth of the preview the embeds render inside; the root is 0. */
  depth: number;
  maxDepth: 2;
  /** The embed card's `source · open` chip hands the resolved path here. */
  onOpenNote?: (path: string) => void;
  /** Internal: note paths already on the transclusion chain. */
  ancestors?: readonly string[];
};

/** Pinned recursion bound for embeds. */
export const EMBED_MAX_DEPTH = 2;

export type NotePreviewProps = {
  content: string;
  /** Workspace-relative path of the open note, used for relative `.md` links. */
  currentPath?: string;
  /** Safe navigation callback. The preview never changes the URL itself. */
  onOpenNote?: (path: string) => void;
  /**
   * Maps an Obsidian wikilink target (`[[target]]`, without `#heading`) to a
   * workspace-relative Markdown path. Return `null` to render it as
   * explicitly unresolved instead of guessing a path.
   */
  resolveNotePath?: (
    target: string,
    context: NotePreviewContext,
  ) => string | null | undefined;
  /**
   * Maps a local attachment reference to an authenticated, browsable URL.
   * Relative attachment paths are never guessed or inlined as bytes.
   */
  resolveAssetUrl?: (
    src: string,
    context: NotePreviewContext,
  ) => string | null | undefined;
  /**
   * Create-note flow for unresolved wikilinks. When provided, clicking (or
   * Enter/Space on) an unresolved wikilink asks "Create note?" and hands the
   * target exactly as typed to this callback; without it the link stays a
   * static span. The callback is handed the typed target — never the alias
   * of `[[target|alias]]` — so the created note lands where the source's
   * link already points.
   */
  onCreateNote?: (target: string) => void;
  /**
   * Embed recursion options (`![[...]]` transclusion). Optional: omitted,
   * embeds still render with root defaults (`depth: 0`, `maxDepth: 2`, the
   * preview's own `onOpenNote`) so every caller gets transclusion without
   * prop changes; pass it explicitly to control the recursion depth. An
   * embed renders the target note's content via `NotePreview` recursively at
   * `depth + 1`, read-only, wrapped in a card with a source chip — while a
   * self-embed, a cycle, a depth overflow or an unresolved target renders an
   * inert chip labeled `embed: <target>`.
   */
  embed?: EmbedOptions;
};

type MdNode = {
  type: string;
  value?: string;
  url?: string;
  title?: string | null;
  /** Heading level (ATX and setext share the `heading` type). */
  depth?: number;
  children?: MdNode[];
  data?: Record<string, unknown>;
  position?: {
    start?: { offset?: number };
    end?: { offset?: number };
  };
};

type WikiOptions = {
  currentPath?: string;
  onOpenNote?: (path: string) => void;
  resolveNotePath?: NotePreviewProps["resolveNotePath"];
  onCreateNote?: NotePreviewProps["onCreateNote"];
  /** Presence switches `![[...]]` from wikilink fallback to embed rendering. */
  embed?: EmbedOptions;
};

const NOTE_SCHEME = "note:";

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** Reject control bytes, backslashes and protocol-relative URLs. */
function hasUnsafeCharacters(value: string): boolean {
  return (
    !value ||
    /[\u0000-\u001f\u007f]/.test(value) ||
    value.includes("\\")
  );
}

function schemeOf(value: string): string | null {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Allow only navigation that cannot execute script or embed active content.
 * Relative paths are kept for the anchor component, which decides whether
 * they can be resolved to a note; everything else is dropped.
 */
export function sanitizeMarkdownUrl(url: string): string {
  const value = url.trim();
  if (hasUnsafeCharacters(value)) return "";
  if (value.startsWith("#")) return value;
  if (value.startsWith(NOTE_SCHEME)) {
    const target = safeDecode(value.slice(NOTE_SCHEME.length));
    return target && isSafeNotePath(target) ? value : "";
  }
  if (value.startsWith("//")) return "";
  const scheme = schemeOf(value);
  if (scheme) {
    return ["http", "https", "mailto", "tel"].includes(scheme) ? value : "";
  }
  return value;
}

/**
 * Resolve `./b.md` / `../shared/c.md` against the current note path.
 * Traversal that would escape the workspace root is rejected.
 */
export function resolveRelativeNotePath(
  href: string,
  currentPath?: string,
): string | null {
  const withoutHash = href.split("#")[0].split("?")[0];
  if (!/\.(md|markdown)$/i.test(withoutHash)) return null;
  const decoded = safeDecode(withoutHash);
  return decoded === null ? null : relativeJoin(currentPath, decoded);
}

/**
 * Workspace-relative join with `..` rejection at the root boundary. `target`
 * must already carry its one `safeDecode` result: every caller decodes
 * exactly once, so what the reader resolves and what create-on-link derives
 * (`deriveCreatePath`) are always the same path — a doubly-encoded spelling
 * (`A%2520B`) means the one-encoded file (`A%20B.md`) on both sides.
 */
function relativeJoin(currentPath: string | undefined, target: string): string | null {
  if (!currentPath || !isSafeNotePath(currentPath)) return null;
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

/** Authoritative Obsidian link format for the current reader. */
export type ObsidianLinkFormat = "shortest" | "relative" | "absolute";

export type ObsidianResolution = {
  /** Workspace-relative Markdown path, or null when unresolved. */
  path: string | null;
  /** Why a null result is null; ambiguity is never silently guessed. */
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

/**
 * One documented Obsidian resolution contract for both the `linkFor` producer
 * and every reader (wikilinks, Markdown note links, tests). `linkFor` can
 * emit shortest-unique suffixes (`Alpha/Plan`), source-relative paths
 * (`../Projects/Alpha/Plan`) or vault-root paths (`Projects/Alpha/Plan`).
 *
 * When the caller supplies the workspace's authoritative `.obsidian` link
 * format, an unqualified target is read with that format only: `relative`
 * means source-relative, `absolute` means vault-root and `shortest` keeps the
 * unique-suffix search. Without it, an unqualified target that is valid both
 * source-relative and vault-root is treated as ambiguous and left unresolved
 * rather than silently opening the wrong existing note. A caller that could not
 * read the settings passes `null`: the format is then unknown, so only explicit
 * `./`, `../` and leading `/` forms resolve. Omitted (undefined) keeps the
 * legacy conservative-uniqueness mode for callers that have no settings
 * contract at all; the Notes surface never uses it. Exact-case matches win;
 * case-insensitive matches must be unique, and a bare target whose basename is
 * not unique never resolves. Every resolved path came from the caller's actual
 * file list.
 */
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

/** Convenience form used by the reader; null covers every unresolved reason. */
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

/** Stable heading ids so `[[#Heading]]` and `[x](#heading)` stay local. */
export function headingSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[`*_~[\](){}]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function childrenText(children: ReactNode): string {
  if (typeof children === "string" || typeof children === "number") {
    return String(children);
  }
  if (Array.isArray(children)) return children.map(childrenText).join("");
  if (isValidElement(children)) {
    return childrenText((children.props as { children?: ReactNode }).children);
  }
  return "";
}

function headingComponent(tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6") {
  return function Heading({
    children,
    node: _node,
    ...props
  }: ComponentPropsWithoutRef<"h2"> & { node?: unknown }) {
    return createElement(
      tag,
      { ...props, id: headingSlug(childrenText(children)) },
      children,
    );
  };
}

const headingComponents = {
  h1: headingComponent("h1"),
  h2: headingComponent("h2"),
  h3: headingComponent("h3"),
  h4: headingComponent("h4"),
  h5: headingComponent("h5"),
  h6: headingComponent("h6"),
} as unknown as Partial<Components>;

/**
 * True when the `[` at `valueIndex` in the parsed text node was escaped in
 * the source. Markdown consumes the backslash, and character references shift
 * the value-to-source offsets, so the check runs on the decoder's own tiling
 * (`valueSourceChunks`): the char is escaped exactly when its source spelling
 * is a backslash escape. The shared extraction in `shared/links.ts` applies
 * the same rule — renderer and index must recognize the same links.
 */
function isEscapedOccurrence(
  node: MdNode,
  valueIndex: number,
  source: string,
): boolean {
  const start = node.position?.start?.offset;
  const end = node.position?.end?.offset;
  const value = node.value;
  if (typeof start !== "number" || typeof end !== "number" || !value) {
    return false;
  }
  const raw = source.slice(start, end);
  const chunks = valueSourceChunks(value, raw);
  if (chunks) {
    for (const chunk of chunks) {
      if (chunk.vs <= valueIndex && valueIndex < chunk.vs + chunk.vl) {
        return chunk.rl === 2 && chunk.vl === 1 && raw[chunk.rs] === "\\";
      }
    }
    return false;
  }
  // Tiling lost (the decoder disagrees with the source): realign with the
  // raw walk rather than guessing.
  let src = start;
  let index = 0;
  while (index < valueIndex && src < end) {
    if (source[src] === "\\" && source[src + 1] === value[index]) {
      src += 2;
      index += 1;
    } else {
      src += 1;
      index += 1;
    }
  }
  if (source[src] === "\\" && source[src + 1] === value[valueIndex]) {
    return true;
  }
  let backslashes = 0;
  for (let cursor = src - 1; cursor >= start && source[cursor] === "\\"; cursor--) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

/**
 * Character-reference spelling: `&#123;`, `&#x1F600;` or `&amp;`-style.
 * Recognition is the decoder's job — this only bounds the candidate.
 */
const REF_SPELLING = /&(?:#\d{1,7}|#[Xx][\dA-Fa-f]{1,6}|[A-Za-z][\dA-Za-z]{1,31});/y;

const ASCII_PUNCT = /[!-/:-@[-`{-~]/;

type ValueChunk = { vs: number; rs: number; vl: number; rl: number };

/**
 * Tile a text node's decoded `value` against its raw source slice exactly the
 * way the decoder walks it (`decodeString` is the decoder the remark pipeline
 * itself applies): backslash escapes, RECOGNIZED character references —
 * decoded length taken from the decoder, so astral named references like
 * `&Afr;` need no assumptions — and unrecognized spellings (`&bogus;`) kept
 * verbatim one-for-one. Every chunk's decode is checked against `value`; any
 * mismatch returns null and the caller falls back to the decoded text.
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
 * The raw source spelling of `value.slice(valueFrom, valueTo)` of a text
 * node — what the author literally typed, escapes and character references
 * included. Display-only: shape checks and resolution always use the decoded
 * value. `null` when the value-to-source mapping cannot be recovered (the
 * caller then shows the decoded text rather than guessing).
 */
function rawSourceSliceOf(
  node: MdNode,
  source: string,
  valueFrom: number,
  valueTo: number,
): string | null {
  const start = node.position?.start?.offset;
  const end = node.position?.end?.offset;
  const value = node.value;
  if (
    typeof start !== "number" ||
    typeof end !== "number" ||
    typeof value !== "string"
  ) {
    return null;
  }
  const raw = source.slice(start, end);
  const chunks = valueSourceChunks(value, raw);
  if (!chunks) return null;
  const boundaryAt = (target: number): number | null => {
    for (const chunk of chunks) {
      if (chunk.vs === target) return chunk.rs;
      if (chunk.vs + chunk.vl === target) return chunk.rs + chunk.rl;
    }
    return target === value.length ? raw.length : null;
  };
  const from = boundaryAt(valueFrom);
  const to = boundaryAt(valueTo);
  return from !== null && to !== null && to > from
    ? source.slice(start + from, start + to)
    : null;
}

function parseWikiInner(inner: string): {
  target: string;
  label: string;
  heading: string;
} | null {
  if (!inner || inner.length > 512 || /[\n\r[\]]/.test(inner)) return null;
  const pipe = inner.indexOf("|");
  const targetPart = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
  const rawLabel = pipe === -1 ? "" : inner.slice(pipe + 1).trim();
  const hash = targetPart.indexOf("#");
  const target = (hash === -1 ? targetPart : targetPart.slice(0, hash)).trim();
  const heading = hash === -1 ? "" : targetPart.slice(hash + 1).trim();
  if (!target && !heading) return null;
  return {
    target,
    label: rawLabel || target || heading,
    heading,
  };
}

function wikiLinkNode(
  label: string,
  target: string,
  resolvedPath: string | null,
  heading: string,
  options: WikiOptions,
): MdNode {
  if (resolvedPath && options.onOpenNote) {
    const encoded = encodeURIComponent(resolvedPath);
    return {
      type: "link",
      url: `${NOTE_SCHEME}${encoded}`,
      title: heading
        ? `Open ${resolvedPath} — ${heading}`
        : `Open ${resolvedPath}`,
      data: {
        hProperties: {
          className: [
            "note-preview__wikilink",
            "note-preview__wikilink--resolved",
          ],
          "data-wikilink-path": resolvedPath,
          ...(heading ? { "data-wikilink-heading": heading } : {}),
        },
      },
      children: [{ type: "text", value: label }],
    };
  }
  const unresolved = !resolvedPath;
  // Unresolved wikilinks with a typed target become the "Create note?" prompt
  // when the caller runs a create flow; the typed target rides along so the
  // created note lands exactly where this link already points.
  const creatable = unresolved && !!target && !!options.onCreateNote;
  return {
    type: "wikiLink",
    children: [{ type: "text", value: label }],
    data: {
      hName: "span",
      hProperties: {
        className: [
          "note-preview__wikilink",
          unresolved
            ? "note-preview__wikilink--unresolved"
            : "note-preview__wikilink--static",
        ],
        ...(unresolved ? { "data-unresolved": "true" } : {}),
        ...(resolvedPath ? { "data-wikilink-path": resolvedPath } : {}),
        ...(creatable
          ? {
              role: "button",
              tabIndex: 0,
              "aria-label": `Create note? ${label}`,
              "data-wikilink-target": target,
            }
          : {}),
        title: creatable
          ? `Unresolved note: ${label} — Create note?`
          : unresolved
            ? `Unresolved note: ${label}`
            : undefined,
      },
    },
  };
}

function headingLinkNode(label: string, heading: string): MdNode {
  return {
    type: "link",
    url: `#${headingSlug(heading)}`,
    title: `Go to ${heading}`,
    data: {
      hProperties: {
        className: [
          "note-preview__wikilink",
          "note-preview__wikilink--local",
        ],
        "data-heading-anchor": headingSlug(heading),
      },
    },
    children: [{ type: "text", value: label }],
  };
}

/**
 * `![[target#heading]]` becomes a custom element handled by the `note-embed`
 * component (the embed card / inert chip). `typed` is the raw source spelling
 * (display only); `decoded` is the parser's decoded inner text — every shape
 * check and the resolution input run on it, so encoded delimiters
 * (`&#124;` → `|`, `&#94;` → `^`) defer exactly like literal ones.
 */
function noteEmbedNode(
  typed: string,
  decoded: string,
  target: string,
  heading: string,
): MdNode {
  return {
    type: "noteEmbed",
    children: [{ type: "text", value: typed }],
    data: {
      hName: "note-embed",
      hProperties: {
        "data-embed-typed": typed,
        "data-embed-decoded": decoded,
        "data-embed-target": target,
        "data-embed-heading": heading,
      },
    },
  };
}

/** Split one text node into text and wiki-link nodes without touching code. */
function splitTextNode(
  node: MdNode,
  source: string,
  options: WikiOptions,
  allowEmbed = true,
): MdNode[] {
  const value = node.value ?? "";
  const out: MdNode[] = [];
  let cursor = 0;
  let emitted = 0;
  while (cursor < value.length) {
    const open = value.indexOf("[[", cursor);
    if (open === -1) break;
    if (isEscapedOccurrence(node, open, source)) {
      cursor = open + 2;
      continue;
    }
    const close = value.indexOf("]]", open + 2);
    if (close === -1) break;
    const inner = value.slice(open + 2, close);
    const parsed = parseWikiInner(inner);
    if (!parsed) {
      cursor = open + 2;
      continue;
    }
    // `![[...]]` is an embed when the `!` immediately before `[[` was not
    // escaped. The `!` is consumed into the embed node so the rendered
    // output never shows it. Display (`typed`) recovers the inner text from
    // SOURCE OFFSETS — exactly as typed — while shape checks and the resolver
    // input (`decoded`, `parsed`) use the decoded value; the two concerns
    // never mix (`![[No\!pe]]` shows `No\!pe` but checks `No!pe`).
    const marker = open - 1;
    const isEmbed =
      allowEmbed &&
      options.embed !== undefined &&
      marker >= 0 &&
      value[marker] === "!" &&
      !isEscapedOccurrence(node, marker, source);
    const textEnd = isEmbed ? marker : open;
    if (textEnd > emitted) {
      out.push({ type: "text", value: value.slice(emitted, textEnd) });
    }
    if (isEmbed) {
      const typed = rawSourceSliceOf(node, source, open + 2, close) ?? inner;
      out.push(noteEmbedNode(typed, inner, parsed.target, parsed.heading));
      cursor = close + 2;
      emitted = cursor;
      continue;
    }
    const target = parsed.target;
    let resolved: string | null = null;
    if (!target) {
      if (parsed.heading) {
        out.push(headingLinkNode(parsed.label, parsed.heading));
        cursor = close + 2;
        emitted = cursor;
        continue;
      }
      resolved =
        options.currentPath && isSafeNotePath(options.currentPath)
          ? options.currentPath
          : null;
    } else if (options.resolveNotePath) {
      const candidate = options.resolveNotePath(target, {
        currentPath: options.currentPath,
      });
      resolved =
        typeof candidate === "string" && isSafeNotePath(candidate)
          ? candidate
          : null;
    }
    out.push(wikiLinkNode(parsed.label, target, resolved, parsed.heading, options));
    cursor = close + 2;
    emitted = cursor;
  }
  if (emitted === 0) return [node];
  if (emitted < value.length) {
    out.push({ type: "text", value: value.slice(emitted) });
  }
  return out;
}

/**
 * Embed nodes are block content: inside a link label, a link reference or a
 * heading they must never be created (a card cannot nest there and the
 * container cannot be split) — those spots keep the plain wikilink fallback.
 */
const EMBED_BLOCKED_NODES = new Set(["heading", "link", "linkReference"]);

function walkTree(
  parent: MdNode,
  source: string,
  options: WikiOptions,
  insideLink = false,
  embedBlocked = false,
): void {
  if (!parent.children) return;
  const next: MdNode[] = [];
  for (const child of parent.children) {
    if (
      child.type === "text" &&
      typeof child.value === "string" &&
      !insideLink
    ) {
      next.push(...splitTextNode(child, source, options, !embedBlocked));
      continue;
    }
    if (
      child.children &&
      child.type !== "code" &&
      child.type !== "inlineCode" &&
      child.type !== "html"
    ) {
      walkTree(
        child,
        source,
        options,
        // A defined-reference label is rendered inside its anchor exactly
        // like a `link` label: wikilink text there would produce a second,
        // contradictory link (final-review fix 6) — it stays literal.
        insideLink || child.type === "link" || child.type === "linkReference",
        embedBlocked || EMBED_BLOCKED_NODES.has(child.type),
      );
    }
    next.push(child);
  }
  parent.children = next;
}

/** Inline hosts that can be split around a lifted embed node. */
const EMBED_SPLITTABLE_NODES = new Set(["paragraph", "emphasis", "strong", "delete"]);

/**
 * Lift embed nodes out of inline content. An embed card is block content, so
 * a paragraph (or inline wrapper) containing one splits into pieces — each
 * run re-wrapped in a node of the same type, embeds passed through at block
 * level. This keeps the cards (and the block content they render) out of
 * `<p>`-shaped content models instead of nesting blocks inside them.
 */
function liftEmbeds(node: MdNode): MdNode[] {
  if (node.type === "noteEmbed" || !node.children) return [node];
  const pieces = node.children.flatMap(liftEmbeds);
  const splittable = EMBED_SPLITTABLE_NODES.has(node.type);
  if (!splittable || !pieces.some((piece) => piece.type === "noteEmbed")) {
    node.children = pieces;
    return [node];
  }
  const out: MdNode[] = [];
  let run: MdNode[] = [];
  const flush = (): void => {
    if (run.length) {
      out.push({ ...node, children: run });
      run = [];
    }
  };
  for (const piece of pieces) {
    if (piece.type === "noteEmbed") {
      flush();
      out.push(piece);
    } else {
      run.push(piece);
    }
  }
  flush();
  return out;
}

/**
 * Obsidian-compatible `[[note|label]]` / `[[note#heading]]` support as a real
 * mdast transform. Only text nodes are examined, so fenced and inline code
 * stay literal, and resolution goes through the caller's configured resolver.
 * Embed nodes are lifted out of their inline containers afterwards so the
 * embed card always renders as a sibling block, never inside a `<p>`.
 */
function remarkWikiLinks(options: WikiOptions) {
  return () => (tree: MdNode, file?: { value?: unknown }): void => {
    const source = typeof file?.value === "string" ? file.value : "";
    walkTree(tree, source, options);
    if (tree.children) {
      tree.children = tree.children.flatMap(liftEmbeds);
    }
  };
}

type AnchorProps = ComponentPropsWithoutRef<"a"> & {
  node?: unknown;
  currentPath?: string;
  onOpenNote?: (path: string) => void;
  resolveNotePath?: NotePreviewProps["resolveNotePath"];
};

/**
 * Per-render runtime values the stable `previewComponents` handlers below
 * read through context. A context (not props) is required because
 * `react-markdown` derives the rendered element TYPE from this map: a map
 * recreated per render handed React a new function component for `a`/`img`
 * each time, so EVERY re-render of a preview unmounted and remounted every
 * rendered Markdown node — a wikilink anchor the pointer was about to click
 * was regularly REPLACED mid-click, and the click dispatched on the dead
 * node (React's root delegate never saw it; the raw `note:` href navigation
 * attempt did). Stable components + context keep the same DOM nodes across
 * re-renders: the handlers update in place, and a click can never land on a
 * node the app removed under it.
 */
type PreviewRuntime = {
  currentPath?: string;
  onOpenNote?: (path: string) => void;
  resolveNotePath?: NotePreviewProps["resolveNotePath"];
  resolveAssetUrl?: NotePreviewProps["resolveAssetUrl"];
  onCreateNote?: NotePreviewProps["onCreateNote"];
  embed?: EmbedOptions;
};

const PreviewRuntimeContext = createContext<PreviewRuntime>({});

const previewComponents = {
  ...headingComponents,
  "note-embed": function NoteEmbedNode(
    props: Record<string, unknown> & { node?: unknown },
  ) {
    const runtime = useContext(PreviewRuntimeContext);
    return (
      <NoteEmbed
        typed={String(props["data-embed-typed"] ?? "")}
        decoded={String(props["data-embed-decoded"] ?? "")}
        target={String(props["data-embed-target"] ?? "")}
        heading={String(props["data-embed-heading"] ?? "")}
        currentPath={runtime.currentPath}
        embed={runtime.embed ?? {
          depth: 0,
          maxDepth: EMBED_MAX_DEPTH,
          ancestors: [],
        }}
        resolveNotePath={runtime.resolveNotePath}
        resolveAssetUrl={runtime.resolveAssetUrl}
      />
    );
  },
  a: function PreviewAnchor(
    props: ComponentPropsWithoutRef<"a"> & { node?: unknown },
  ) {
    const runtime = useContext(PreviewRuntimeContext);
    return (
      <NoteAnchor
        {...props}
        currentPath={runtime.currentPath}
        onOpenNote={runtime.onOpenNote}
        resolveNotePath={runtime.resolveNotePath}
      />
    );
  },
  img: function PreviewImage(props: ImageProps) {
    const runtime = useContext(PreviewRuntimeContext);
    return (
      <NoteImage
        {...props}
        currentPath={runtime.currentPath}
        resolveAssetUrl={runtime.resolveAssetUrl}
      />
    );
  },
  table: NoteTable,
} as unknown as Components;

function scrollToHeading(hash: string): void {
  if (typeof document === "undefined") return;
  const id = safeDecode(hash.replace(/^#/, ""));
  if (!id) return;
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView({ block: "start" });
  if (target instanceof HTMLElement) {
    target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  }
}

function NoteAnchor({
  href,
  children,
  className,
  currentPath,
  onOpenNote,
  resolveNotePath,
}: AnchorProps) {
  const raw = typeof href === "string" ? href : "";

  if (raw.startsWith(NOTE_SCHEME)) {
    const path = safeDecode(raw.slice(NOTE_SCHEME.length));
    if (path && isSafeNotePath(path)) {
      return (
        <a
          href={raw}
          className={className || "note-preview__wikilink"}
          data-wikilink-path={path}
          onClick={(event) => {
            event.preventDefault();
            onOpenNote?.(path);
          }}
        >
          {children}
        </a>
      );
    }
    return <span className="note-preview__wikilink--unresolved">{children}</span>;
  }

  if (raw.startsWith("#")) {
    return (
      <a
        href={raw}
        className={className}
        onClick={(event) => {
          event.preventDefault();
          scrollToHeading(raw);
        }}
      >
        {children}
      </a>
    );
  }

  const scheme = schemeOf(raw);
  if (scheme === "http" || scheme === "https") {
    return (
      <a
        href={raw}
        className={className}
        target="_blank"
        rel="noopener noreferrer"
      >
        {children}
      </a>
    );
  }
  if (scheme === "mailto" || scheme === "tel") {
    return (
      <a href={raw} className={className} rel="noopener noreferrer">
        {children}
      </a>
    );
  }
  if (scheme) {
    return <span className="note-preview__link--blocked">{children}</span>;
  }

  const localTarget = safeDecode(raw.split("#")[0].split("?")[0]);
  const resolvedTarget =
    resolveNotePath && localTarget
      ? resolveNotePath(localTarget, { currentPath })
      : null;
  const relativePath =
    resolvedTarget && isSafeNotePath(resolvedTarget)
      ? resolvedTarget
      : !resolveNotePath && onOpenNote
        ? resolveRelativeNotePath(raw, currentPath)
        : null;
  if (relativePath) {
    const path = relativePath;
    return (
      <a
        href={`${NOTE_SCHEME}${encodeURIComponent(path)}`}
        className={[
          "note-preview__wikilink",
          // Resolved `.md` links share the resolved marker (and therefore the
          // hover contract) with resolved wikilinks; only the unresolved
          // shapes stay visually distinct.
          "note-preview__wikilink--resolved",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        data-wikilink-path={path}
        onClick={(event) => {
          event.preventDefault();
          onOpenNote?.(path);
        }}
      >
        {children}
      </a>
    );
  }
  if (
    resolveNotePath &&
    localTarget &&
    /\.(md|markdown)$/i.test(localTarget)
  ) {
    return (
      <span
        className="note-preview__wikilink--unresolved"
        data-unresolved="true"
        title="Unresolved note link"
      >
        {children}
      </span>
    );
  }
  if (/\.(md|markdown)$/i.test(raw.split("#")[0].split("?")[0])) {
    return (
      <span
        className="note-preview__wikilink--unresolved"
        data-unresolved="true"
        title="Unresolved note link"
      >
        {children}
      </span>
    );
  }
  if (!raw) {
    return <span className="note-preview__link--blocked">{children}</span>;
  }
  return (
    <a href={raw} className={className} rel="noopener noreferrer">
      {children}
    </a>
  );
}

type ImageProps = ComponentPropsWithoutRef<"img"> & { node?: unknown };

function safeAssetUrl(value: string, allowResolvedObjectUrl = false): string | null {
  if (hasUnsafeCharacters(value)) return null;
  const scheme = schemeOf(value);
  if (!scheme && value.startsWith("//")) return null;
  if (scheme === "data") {
    return allowResolvedObjectUrl &&
      /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(value)
      ? value
      : null;
  }
  if (scheme === "blob") {
    return allowResolvedObjectUrl && /^blob:/.test(value) ? value : null;
  }
  if (scheme && !["http", "https"].includes(scheme)) return null;
  return value;
}

function NoteImage({
  src,
  alt,
  resolveAssetUrl,
  currentPath,
}: ImageProps & Pick<NotePreviewProps, "resolveAssetUrl" | "currentPath">) {
  const raw = typeof src === "string" ? src : "";
  const external = /^https?:/i.test(raw) ? safeAssetUrl(raw) : null;
  const local =
    !external && raw && !schemeOf(raw) && resolveAssetUrl
      ? safeAssetUrl(resolveAssetUrl(raw, { currentPath }) ?? "", true)
      : null;
  const url = external ?? local;
  const label = alt || raw;
  if (!url) {
    return (
      <span className="note-preview__asset-missing" data-missing-asset="true">
        Image unavailable: {label}
      </span>
    );
  }
  return (
    <img
      src={url}
      alt={alt ?? ""}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
    />
  );
}

function NoteTable({ children }: { children?: ReactNode }) {
  return (
    <div className="note-preview__table-wrap">
      <table>{children}</table>
    </div>
  );
}

/** The remark stack for heading-section extraction (same as the renderer). */
const sectionProcessor = unified().use(remarkParse).use(remarkGfm);

/**
 * The plain text of a node and its children (`text` / `inlineCode` values).
 */
function nodeText(node: MdNode): string {
  if (typeof node.value === "string") return node.value;
  return (node.children ?? []).map(nodeText).join("");
}

/**
 * The section under `heading` — the heading's own block through the block
 * before the next heading of the same or a higher level — or `null` when the
 * note has no such heading. Derived from the SAME remark stack the preview
 * renders with (never a raw-text re-scan): ATX and setext headings are
 * `heading` nodes (both resolve), while `# ...` lines inside fenced code are
 * `code` nodes and never match. A missing section is never guessed.
 */
export function extractHeadingSection(
  content: string,
  heading: string,
): string | null {
  const slug = headingSlug(heading);
  if (!slug) return null;
  const root = sectionProcessor.parse(content) as unknown as MdNode;
  let start: number | null = null;
  let level = 0;
  for (const block of root.children ?? []) {
    const from = block.position?.start?.offset;
    if (typeof from !== "number") continue;
    const isHeading = block.type === "heading";
    if (start === null) {
      if (isHeading && headingSlug(nodeText(block)) === slug) {
        start = from;
        level = block.depth ?? 1;
      }
      continue;
    }
    if (isHeading && (block.depth ?? 1) <= level) {
      return content.slice(start, from);
    }
  }
  return start === null ? null : content.slice(start);
}

/**
 * The one inert fallback for every embed that must not render: self-embeds,
 * cycles, depth overflow, deferred block-ID (`^id`) shapes and unresolved
 * targets (or a target whose bytes could not be read). Labeled with the
 * target exactly as typed — never a guess at what it might have meant.
 */
function inertEmbedChip(typed: string, depth: number): ReactNode {
  return (
    <span
      className="note-preview__embed-chip"
      data-testid="embed-chip"
      data-embed-target={typed}
      data-embed-depth={String(depth)}
      title={`Embed not rendered: ${typed}`}
    >
      embed: {typed}
    </span>
  );
}

export type NoteEmbedProps = {
  /** The embed's inner text in raw source spelling — display only. */
  typed: string;
  /**
   * The parser's decoded inner text. Shape checks (`^`/`|` deferral) and the
   * resolution input run on THIS, so encoded delimiters (`&#124;`, `&#94;`)
   * defer exactly like literal ones.
   */
  decoded: string;
  /** Target note part (before `#`), decoded and normalized; empty for `![[#heading]]`. */
  target: string;
  /** Heading part (after `#`), decoded and normalized; empty for whole-note embeds. */
  heading: string;
  currentPath?: string;
  /** The containing preview's embed options; the target renders at depth + 1. */
  embed: EmbedOptions;
  resolveNotePath?: NotePreviewProps["resolveNotePath"];
  resolveAssetUrl?: NotePreviewProps["resolveAssetUrl"];
};

/**
 * `![[note]]` / `![[note#heading]]` transclusion: resolves the target through
 * the caller's `resolveNotePath` (never guessing), refuses self-embeds,
 * cycles and depth overflow, then renders the target's content read-only
 * inside a card with a source chip (`<path> · open` → `onOpenNote`). Block-ID
 * (`^id`) embeds stay deferred and alias shapes stay out of scope — both
 * render the inert chip. Content bytes come from the existing read API on
 * render (no cache until proven slow), the same call the note page uses, so
 * the demo keeps working.
 */
export function NoteEmbed({
  typed,
  decoded,
  target,
  heading,
  currentPath,
  embed,
  resolveNotePath,
  resolveAssetUrl,
}: NoteEmbedProps) {
  const targetDepth = embed.depth + 1;

  // Deferred shapes are never resolved — a note literally named `note^id.md`
  // must not stand in for a block embed of `note`. Checked on the DECODED
  // text: `&#94;`/`&#124;` spell `^`/`|` and defer just like literals.
  const deferred = decoded.includes("^") || decoded.includes("|");

  let resolvedPath: string | null = null;
  if (!deferred) {
    if (!target) {
      // `![[#heading]]` transcludes the current note: a self-embed.
      resolvedPath =
        currentPath && isSafeNotePath(currentPath) ? currentPath : null;
    } else if (resolveNotePath) {
      const candidate = resolveNotePath(target, { currentPath });
      resolvedPath =
        typeof candidate === "string" && isSafeNotePath(candidate)
          ? candidate
          : null;
    }
  }

  // The transclusion chain is the ancestors plus the note being previewed
  // here — a target already on it is a self-embed or a cycle.
  const chain = [
    ...(embed.ancestors ?? []),
    ...(currentPath ? [currentPath] : []),
  ];
  const overflow = targetDepth > embed.maxDepth;
  const cycle = resolvedPath !== null && chain.includes(resolvedPath);

  if (deferred || resolvedPath === null || overflow || cycle) {
    return inertEmbedChip(typed, targetDepth);
  }
  return (
    <NoteEmbedCard
      typed={typed}
      resolvedPath={resolvedPath}
      heading={heading}
      targetDepth={targetDepth}
      ancestors={chain}
      embed={embed}
      resolveNotePath={resolveNotePath}
      resolveAssetUrl={resolveAssetUrl}
    />
  );
}

type NoteEmbedCardProps = {
  typed: string;
  resolvedPath: string;
  heading: string;
  targetDepth: number;
  ancestors: readonly string[];
  embed: EmbedOptions;
  resolveNotePath?: NotePreviewProps["resolveNotePath"];
  resolveAssetUrl?: NotePreviewProps["resolveAssetUrl"];
};

function NoteEmbedCard({
  typed,
  resolvedPath,
  heading,
  targetDepth,
  ancestors,
  embed,
  resolveNotePath,
  resolveAssetUrl,
}: NoteEmbedCardProps) {
  const [state, setState] = useState<{
    content: string | null;
    failed: boolean;
  }>({ content: null, failed: false });

  useEffect(() => {
    let cancelled = false;
    setState({ content: null, failed: false });
    // The read API is imported lazily: `src/api` must not join this module's
    // static import graph (`demo.ts` already imports `NotePreview`, so a
    // static edge here would evaluate `isDemo` before test env stubs land).
    void (async () => {
      try {
        const { api } = await import("../api");
        const note = await api.note(resolvedPath);
        if (!cancelled) setState({ content: note.content, failed: false });
      } catch {
        if (!cancelled) setState({ content: null, failed: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [resolvedPath]);

  if (state.failed) return inertEmbedChip(typed, targetDepth);
  const section =
    heading && state.content !== null
      ? extractHeadingSection(state.content, heading)
      : state.content;
  // A missing heading section is an unresolved target: the chip, not a guess.
  if (state.content !== null && section === null) {
    return inertEmbedChip(typed, targetDepth);
  }

  return (
    <div
      className="note-preview__embed"
      data-testid="note-embed"
      data-embed-target={typed}
      data-embed-path={resolvedPath}
      data-embed-depth={String(targetDepth)}
    >
      {typeof embed.onOpenNote === "function" ? (
        <button
          type="button"
          className="note-preview__embed-source"
          data-testid="embed-source"
          onClick={() => embed.onOpenNote?.(resolvedPath)}
        >
          {resolvedPath} · open
        </button>
      ) : (
        <span
          className="note-preview__embed-source note-preview__embed-source--disabled"
          title="Open not wired"
        >
          {resolvedPath} · open
        </span>
      )}
      {section === null ? null : (
        <NotePreview
          content={section}
          currentPath={resolvedPath}
          onOpenNote={embed.onOpenNote}
          resolveNotePath={resolveNotePath}
          resolveAssetUrl={resolveAssetUrl}
          embed={{
            depth: targetDepth,
            maxDepth: embed.maxDepth,
            onOpenNote: embed.onOpenNote,
            ancestors,
          }}
        />
      )}
    </div>
  );
}

export function NotePreview({
  content,
  currentPath,
  onOpenNote,
  resolveNotePath,
  resolveAssetUrl,
  onCreateNote,
  embed,
}: NotePreviewProps) {
  // Root embed options live here so EVERY caller (XWorkspace's preview, the
  // hover card, the demo) gets transclusion without threading props: an
  // explicit `embed` overrides the defaults for recursion tests.
  const embedOptions: EmbedOptions = useMemo(
    () => embed ?? { depth: 0, maxDepth: EMBED_MAX_DEPTH, onOpenNote, ancestors: [] },
    [embed, onOpenNote],
  );

  const remarkPlugins = useMemo(
    () => [
      remarkGfm,
      remarkWikiLinks({
        currentPath,
        onOpenNote,
        resolveNotePath,
        onCreateNote,
        embed: embedOptions,
      }),
    ],
    [currentPath, onOpenNote, resolveNotePath, onCreateNote, embedOptions],
  );

  const runtime = useMemo<PreviewRuntime>(
    () => ({
      currentPath,
      onOpenNote,
      resolveNotePath,
      resolveAssetUrl,
      onCreateNote,
      embed: embedOptions,
    }),
    [
      currentPath,
      onOpenNote,
      resolveNotePath,
      resolveAssetUrl,
      onCreateNote,
      embedOptions,
    ],
  );

  /**
   * Delegated hover hooks for the rendered links: every element carrying
   * `data-wikilink-path` (resolved wikilinks and `.md` note links) starts the
   * shared 350ms hover timer for its target note. Unresolved links carry no
   * path and stay inert, and the note being previewed never previews itself.
   * The popover is the single shared `HoverPreview` card; mouse-leave and
   * Escape dismiss it.
   */
  function previewLinkHover(event: ReactMouseEvent<HTMLDivElement>) {
    const element = (event.target as HTMLElement | null)?.closest?.(
      "[data-wikilink-path]",
    );
    if (
      !(element instanceof HTMLElement) ||
      !event.currentTarget.contains(element)
    ) {
      return;
    }
    const path = element.getAttribute("data-wikilink-path");
    if (!path) return;
    // Moving inside one link (formatted inner text, nested marks) is the same
    // hover — it must never restart the 350ms timer.
    const from = event.relatedTarget as Element | null;
    if (from && element.contains(from)) return;
    showNoteHoverPreview({
      path,
      anchorRect: element.getBoundingClientRect(),
      onOpen: onOpenNote,
      currentPath,
      source: element,
    });
  }

  /** Leaving a hovered link (or the card itself) dismisses via the grace. */
  function dismissLinkHover(event: ReactMouseEvent<HTMLDivElement>) {
    const element = (event.target as HTMLElement | null)?.closest?.(
      "[data-wikilink-path]",
    );
    if (!element) return;
    const next = event.relatedTarget as Element | null;
    if (
      next &&
      (element.contains(next) || next.closest?.(".hover-preview"))
    ) {
      return;
    }
    scheduleHideNoteHoverPreview();
  }

  /**
   * One delegated activation path for the "Create note?" prompt rendered on
   * unresolved wikilinks: pointer click, Enter and Space all hand the target
   * exactly as typed to the create flow. Delegation keeps the rendered
   * markdown untouched — the prompt is attributes on the existing span.
   */
  function activateCreatePrompt(
    event: ReactMouseEvent<HTMLDivElement> | ReactKeyboardEvent<HTMLDivElement>,
  ) {
    if (!onCreateNote) return;
    if ("key" in event && event.key !== "Enter" && event.key !== " ") return;
    const element = (event.target as HTMLElement | null)?.closest?.(
      '[data-unresolved="true"][data-wikilink-target]',
    );
    const target = element?.getAttribute("data-wikilink-target");
    if (!target) return;
    event.preventDefault();
    onCreateNote(target);
  }

  /**
   * `components` is the module-level STABLE map: it must never be recreated
   * per render (see `PreviewRuntimeContext`), or react-markdown hands React
   * new element types and every re-render remounts the rendered Markdown —
   * detaching exactly the wikilink anchors users (and tests) are clicking.
   */
  return (
    <PreviewRuntimeContext.Provider value={runtime}>
      <div
        className="note-preview note-preview--rich"
        data-testid="note-preview"
        onClick={activateCreatePrompt}
        onKeyDown={activateCreatePrompt}
        onMouseOver={previewLinkHover}
        onMouseOut={dismissLinkHover}
      >
        <Markdown
          remarkPlugins={remarkPlugins}
          components={previewComponents}
          urlTransform={sanitizeMarkdownUrl}
        >
          {content}
        </Markdown>
      </div>
    </PreviewRuntimeContext.Provider>
  );
}

export default NotePreview;
