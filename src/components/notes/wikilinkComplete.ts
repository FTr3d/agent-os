import {
  pickedCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import type { WorkspaceLinkSettings } from "../../../shared/types";
import type { NoteAliasMap } from "../../../shared/notes/links";
import { isSafeNotePath } from "../../app/navigation";
import { resolveObsidianNote } from "./NotePreview";
import { noteDecorationContext } from "./decorations";

/**
 * `[[` note-name completion and link production for the note editor.
 *
 * `wikilinkSource` is a CodeMirror `autocompletion` source mounted by
 * `noteExtensions()` (NoteEditor.tsx) through language data. It activates
 * after an unescaped `[[` trigger and completes from the workspace's actual
 * note list — the same listing the tree uses, carried in the
 * `noteDecorationContext` facet together with the vault's link settings and
 * the current note path. Matching is fuzzy on the note's basename and its
 * workspace-relative path; the label is the basename, or the relative path
 * when the basename is duplicated so the options can be told apart.
 *
 * `insertLink` is the producer half of the documented `linkFor` rules
 * (NotePreview.tsx's resolution contract): `[[Name]]` or `[Name](path)` per
 * `useMarkdownLinks`/`newLinkFormat`, with shortest-unique text when the
 * basename is not unique. Everything here is pure except the completion's
 * `apply`, which performs one editor transaction.
 */

export type LinkWriteSettings = {
  useMarkdownLinks: boolean;
  newLinkFormat: "shortest" | "relative" | "absolute";
};

/** `WorkspaceLinkSettings` is structurally this shape plus provenance. */
export type LinkSettingsLike =
  | LinkWriteSettings
  | Pick<WorkspaceLinkSettings, "useMarkdownLinks" | "newLinkFormat">
  | null
  | undefined;

const NOTE_EXTENSION = /\.(md|markdown)$/i;

function stripNoteExt(path: string): string {
  return path.replace(NOTE_EXTENSION, "");
}

function noteBasename(path: string): string {
  return stripNoteExt(path).split("/").pop() ?? "";
}

/**
 * The shortest path suffix naming exactly one note — a behavior-identical
 * mirror of `shortestUnique` in `domain/workspace/links.ts` (the producer and the
 * server must agree on every link they emit).
 */
export function shortestUnique(
  target: string,
  notes: readonly string[],
): string {
  const cleaned = stripNoteExt(target);
  const base = noteBasename(cleaned);
  const sameName = notes
    .map(stripNoteExt)
    .filter((note) => noteBasename(note) === base);
  if (sameName.length <= 1) return base;
  const parts = cleaned.split("/");
  for (let take = 2; take <= parts.length; take++) {
    const candidate = parts.slice(-take).join("/");
    const matches = sameName.filter(
      (note) => note === candidate || note.endsWith("/" + candidate),
    );
    if (matches.length === 1) return candidate;
  }
  return cleaned;
}

/** Source-relative path text, `..` at the root boundary included. */
function relativeText(from: string, target: string): string {
  const fromParts = stripNoteExt(from).split("/").slice(0, -1);
  const toParts = target.split("/");
  const toDirs = toParts.slice(0, -1);
  let common = 0;
  while (
    common < fromParts.length &&
    common < toDirs.length &&
    fromParts[common] === toDirs[common]
  ) {
    common += 1;
  }
  const up = fromParts.length - common;
  return [...Array<string>(up).fill(".."), ...toParts.slice(common)].join("/");
}

/**
 * A shortest-unique text that is bare while the basename names several notes
 * cannot be written as-is: `[[Plan]]` then reads back as ambiguous. A
 * root-level duplicate (`Plan.md` vs `Folder/Plan.md` — the one case
 * `shortestUnique` cannot suffix) is qualified with the explicit root form
 * (`/Plan`); any other degenerate case falls back to the full path. Both
 * read back through the resolution contract's explicit forms and resolve to
 * the picked note in every link format.
 */
function qualifyRootDuplicate(
  text: string,
  target: string,
  notes: readonly string[],
): string {
  if (text.includes("/")) return text;
  const matches = notes.filter((note) => noteBasename(note) === text);
  if (matches.length <= 1) return text;
  return target.includes("/") ? target : "/" + text;
}

/** `linkFor`'s Markdown destination: `.md`, %20 spaces, `<…>` when needed. */
function markdownHref(text: string): string {
  return /[\s()]/.test(text)
    ? `<${text.replace(/ /g, "%20")}.md>`
    : `${text}.md`;
}

/**
 * Emit the link for a note, mirroring `linkFor` (domain/workspace/links.ts) and the
 * resolution contract in NotePreview.tsx so the emitted link always reads
 * back as the same note.
 *
 * `name` is the note's workspace-relative path (with or without the `.md`
 * suffix) or a link text the caller already chose. A concrete note path is
 * always used as given — a selection is never re-derived from a (possibly
 * duplicated) basename. Only a bare name that matches no note path is
 * resolved by basename against `notes`; when several notes share it the
 * first listed one is used and the emitted link is path-qualified, so the
 * output itself is never ambiguous. Root-level duplicates are explicitly
 * qualified (`[[/Plan]]`) — see `qualifyRootDuplicate`. `from` is the
 * workspace-relative path of the note being written to, needed only by the
 * `relative` format.
 *
 * Unknown settings (`null`/`undefined`) select nothing: the returned string
 * is empty and the caller must not insert — guessing a write format can
 * point the link at a different real note once the vault's actual
 * `newLinkFormat` arrives.
 */
export function insertLink(
  name: string,
  settings: LinkSettingsLike,
  notes: readonly string[] = [],
  from?: string,
): string {
  if (!settings) return "";
  let target = stripNoteExt(name.trim());
  if (!target) return "";
  if (notes.length) {
    const stripped = notes
      .filter((note) => isSafeNotePath(note))
      .map(stripNoteExt);
    if (!stripped.includes(target) && !target.includes("/")) {
      const candidates = stripped.filter(
        (note) => noteBasename(note) === target,
      );
      if (candidates.length > 0) target = candidates[0];
    }
  }
  let text: string;
  if (settings.newLinkFormat === "absolute") {
    text = target;
  } else if (settings.newLinkFormat === "relative" && from) {
    text = relativeText(from, target) || noteBasename(target);
  } else {
    text = notes.length ? shortestUnique(target, notes) : target;
    text = qualifyRootDuplicate(text, target, notes);
  }
  if (!text) text = noteBasename(target);
  // Round-trip validation (final-review fix 3): the emitted text must read
  // back as the picked note through the SAME resolution contract the reader
  // runs, against the workspace's note list and the writing note's path. A
  // spelling the reader finds ambiguous or unresolved (`Folder/New` from
  // inside `Folder/` while `Folder/Folder/New.md` exists) gets the explicit
  // root form, which selects the vault-root interpretation in every link
  // format. With no note list to validate against the text is emitted as
  // derived — there is nothing honest to check it against.
  if (notes.length) {
    const readsBack = (candidate: string): boolean => {
      // The reader hands Wikilink targets and Markdown destinations to the
      // same resolver; Markdown destinations arrive with their `.md` suffix
      // and one percent-decode already applied by the anchor.
      const readerInput = settings.useMarkdownLinks
        ? (safeDecode(`${candidate}.md`) ?? `${candidate}.md`)
        : candidate;
      const resolved = resolveObsidianNote(
        readerInput,
        notes,
        from,
        settings,
      ).path;
      return resolved !== null && stripNoteExt(resolved) === target;
    };
    if (!readsBack(text)) text = "/" + target;
  }
  return settings.useMarkdownLinks
    ? `[${noteBasename(text)}](${markdownHref(text)})`
    : `[[${text}]]`;
}

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * Workspace-relative join with `..` rejection at the root boundary — the
 * same containment rule as the reader's `relativeJoin` (NotePreview.tsx).
 * Traversal that would escape the workspace root is refused, never clamped.
 */
function containedJoin(
  currentPath: string | undefined,
  target: string,
): string | null {
  if (!currentPath || !isSafeNotePath(currentPath)) return null;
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
  return resolved && isSafeNotePath(resolved) ? resolved : null;
}

/**
 * Where a clicked unresolved wikilink should be created: a workspace-relative
 * Markdown path derived from the target **exactly as typed**, the source
 * note's path and the vault's authoritative link settings — never a
 * substitute pick among existing notes.
 *
 * Ambiguity is not absence: a typed target that already matches several
 * notes (or resolves to one) under the current settings is refused — creating
 * anything would leave the original link unresolved or pointing at the wrong
 * note. Only a genuinely missing target derives a destination, checked
 * through the same `resolveObsidianNote` contract the reader uses, so the
 * created path is exactly where the link points.
 *
 * - Explicit `./`, `../` targets join against the source note's folder with
 *   root containment (`../Foo` from `Folder/Bar.md` → `Foo.md`; a target that
 *   would escape the workspace is refused).
 * - Explicit `/` targets are vault-root paths.
 * - Unqualified targets follow `newLinkFormat`: `relative` means
 *   source-relative (so `[[Foo]]` in `Folder/Bar.md` under relative settings
 *   creates `Folder/Foo.md`, where the link actually points), `absolute` and
 *   `shortest` anchor at the vault root (both read back to the created note).
 * - Unknown settings (`null`) derive nothing for unqualified targets: the
 *   format decides whether the link means root or source-relative, and a
 *   guess would create a note the link still does not resolve to.
 *
 * Percent-encoding is decoded exactly once here and once in the reader, so a
 * doubly-encoded target (`../A%2520B`) creates `A%20B.md` — the same path the
 * reader resolves it to. Returns `null` when no contained destination can be
 * derived.
 */
export function deriveCreatePath(
  target: string,
  currentPath: string | undefined,
  settings: LinkSettingsLike,
  notes: readonly string[] = [],
  aliases?: NoteAliasMap,
): string | null {
  const raw = target.trim();
  if (
    !raw ||
    raw.length > 1024 ||
    /[\u0000-\u001f\u007f]/.test(raw) ||
    raw.includes("\\")
  ) {
    return null;
  }
  // The typed target must be absent, not merely unresolved: an ambiguous or
  // already-resolved name cannot be fixed by creating another note. An alias
  // that already names a note resolves here too, so create-on-link never
  // forks a note that the alias was already pointing at.
  const resolution = resolveObsidianNote(
    raw,
    notes,
    currentPath,
    settings,
    aliases,
  );
  if (resolution.reason !== "missing") return null;
  const decoded = safeDecode(raw);
  if (!decoded) return null;
  const cleaned = decoded.replace(/^<|>$/g, "");
  if (!cleaned) return null;
  const cleanedBase = noteBasename(cleaned);
  if (!cleanedBase || /^\.+$/.test(cleanedBase)) return null;
  const withExt = NOTE_EXTENSION.test(cleaned) ? cleaned : `${cleaned}.md`;
  if (cleaned.startsWith("/")) {
    const rootRelative = withExt.slice(1);
    return isSafeNotePath(rootRelative) ? rootRelative : null;
  }
  if (cleaned.startsWith("./") || cleaned.startsWith("../")) {
    return containedJoin(currentPath, withExt);
  }
  if (!settings) return null;
  if (settings.newLinkFormat === "relative") {
    return containedJoin(currentPath, withExt);
  }
  return isSafeNotePath(withExt) ? withExt : null;
}

/**
 * Scores, best first (the local matcher pattern shared with slash.ts and
 * deliberately separate from the command palette's `src/lib/fuzzy.ts`):
 * exact (1000) > prefix (800) > word-prefix (600) > subsequence (300), each
 * biased toward shorter texts and earlier matches. `null` = no match.
 */
function fuzzyScore(query: string, text: string): number | null {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 0;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - t.length;
  for (const word of t.split(/[^a-z0-9#]+/)) {
    if (word.startsWith(q)) return 600 - t.length;
  }
  let scan = 0;
  let gaps = 0;
  let first = -1;
  let prev = -1;
  for (const char of q) {
    const at = t.indexOf(char, scan);
    if (at < 0) return null;
    if (first < 0) first = at;
    else gaps += at - prev - 1;
    prev = at;
    scan = at + 1;
  }
  return 300 - gaps * 2 - Math.min(first, 20) * 2 - t.length;
}

/** The `[[…` trigger before the caret: query text and its document span. */
const WIKILINK_QUERY = /\[\[([^\[\]\]|]*)$/;
const MAX_QUERY = 256;

export type WikilinkTrigger = { query: string; from: number; to: number };

export function wikilinkTriggerAt(
  state: CompletionContext["state"],
  pos: number,
): WikilinkTrigger | null {
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from);
  const match = WIKILINK_QUERY.exec(before);
  if (!match) return null;
  // `\[[` is a literal bracket pair, never a trigger: an odd run of
  // backslashes immediately before the `[[` escapes it.
  let backslashes = 0;
  for (let i = match.index - 1; i >= 0 && before[i] === "\\"; i--) {
    backslashes += 1;
  }
  if (backslashes % 2 === 1) return null;
  const query = match[1];
  if (query.length > MAX_QUERY) return null;
  return { query, from: pos - query.length, to: pos };
}

type NoteOption = {
  path: string;
  label: string;
  score: number;
};

/** Label = basename; the relative path when the basename is duplicated. */
function labelFor(path: string, notes: readonly string[]): string {
  const base = noteBasename(path);
  const duplicated = notes.some(
    (other) => other !== path && noteBasename(other) === base,
  );
  return duplicated ? stripNoteExt(path) : base;
}

function noteOptions(query: string, notes: readonly string[]): NoteOption[] {
  const seen = new Set<string>();
  const options: NoteOption[] = [];
  for (const note of notes) {
    if (!isSafeNotePath(note) || !NOTE_EXTENSION.test(note)) continue;
    const path = stripNoteExt(note);
    if (seen.has(path)) continue;
    seen.add(path);
    const base = noteBasename(path);
    const pathScore = fuzzyScore(query, path);
    const baseScore = fuzzyScore(query, base);
    const score =
      pathScore === null
        ? baseScore
        : baseScore === null
          ? pathScore
          : Math.max(pathScore, baseScore);
    if (score === null) continue;
    options.push({ path, label: labelFor(note, notes), score });
  }
  // Best score first; the note's own path breaks ties.
  options.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return options;
}

/**
 * CM6 autocompletion source for `[[note` triggers. Options carry an `apply`
 * that replaces the whole `[[query` span with the finished link — a wikilink
 * or a Markdown link per the vault's settings — and consumes one auto-closed
 * `]]` immediately after the caret (closeBrackets pairs `[`).
 *
 * With unknown link settings (loading, failed or unsupported) no options are
 * offered at all: both the link syntax and the path text depend on the
 * format, so inserting anything would be a silent guess that can point at a
 * different real note once the authoritative settings arrive.
 */
export function wikilinkSource(
  context: CompletionContext,
): CompletionResult | null {
  const trigger = wikilinkTriggerAt(context.state, context.pos);
  if (!trigger) return null;
  const config = context.state.facet(noteDecorationContext);
  const settings = config.linkSettings;
  if (!settings) return null;
  const notes = config.notes ?? [];
  const options: Completion[] = noteOptions(trigger.query, notes).map(
    (option) => ({
      label: option.label,
      detail: option.path === option.label ? undefined : option.path,
      type: "text",
      apply: (
        view: EditorView,
        completion: Completion,
        from: number,
        to: number,
      ) => {
        // Revalidate at acceptance: the note context can be reconfigured
        // (settings arriving, vanishing or changing) while the menu is open,
        // and the query-time values must never decide what gets inserted.
        // Unknown settings insert nothing rather than a link the vault's
        // real format would read elsewhere.
        const current = view.state.facet(noteDecorationContext);
        const currentSettings = current.linkSettings;
        if (!currentSettings) return;
        const link = insertLink(
          option.path,
          currentSettings,
          current.notes ?? [],
          current.currentPath,
        );
        if (!link) return;
        const end = view.state.sliceDoc(to, to + 2) === "]]" ? to + 2 : to;
        view.dispatch({
          changes: { from: from - 2, to: end, insert: link },
          selection: { anchor: from - 2 + link.length },
          annotations: pickedCompletion.of(completion),
        });
      },
    }),
  );
  if (!options.length) return null;
  const builtFor = { from: trigger.from, to: trigger.to, query: trigger.query };
  return {
    from: trigger.from,
    to: trigger.to,
    options,
    filter: false,
    // Settings gone: the cached result is invalid — acceptance would have
    // nothing to insert (the source also refuses to offer anything while
    // the format is unknown). Otherwise the result survives only while the
    // trigger is identical: any query or range change returns null so
    // CodeMirror re-queries this source fresh. Returning the old result on a
    // change would re-adopt its stale `from`/`to` — a typed character left
    // outside the replaced span (`[[Alpha]]p`) — and its stale options.
    update: (current, _from, _to, updateContext) => {
      if (!updateContext.state.facet(noteDecorationContext).linkSettings) {
        return null;
      }
      const next = wikilinkTriggerAt(updateContext.state, updateContext.pos);
      return next &&
        next.from === builtFor.from &&
        next.to === builtFor.to &&
        next.query === builtFor.query
        ? current
        : null;
    },
  };
}
