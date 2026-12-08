import {
  pickedCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import type { WorkspaceLinkSettings } from "../../../shared/types";
import { isSafeNotePath } from "../../navigation";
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

/**
 * Documented fallback while the vault's settings are still unknown: the
 * server assumes shortest wikilinks for a missing `.obsidian/app.json`, so a
 * pick during the brief loading window writes the same default rather than
 * nothing.
 */
const DEFAULT_WRITE: LinkWriteSettings = {
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
};

function stripNoteExt(path: string): string {
  return path.replace(NOTE_EXTENSION, "");
}

function noteBasename(path: string): string {
  return stripNoteExt(path).split("/").pop() ?? "";
}

/**
 * The shortest path suffix naming exactly one note — a behavior-identical
 * mirror of `shortestUnique` in `server/links.ts` (the producer and the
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

/** `linkFor`'s Markdown destination: `.md`, %20 spaces, `<…>` when needed. */
function markdownHref(text: string): string {
  return /[\s()]/.test(text)
    ? `<${text.replace(/ /g, "%20")}.md>`
    : `${text}.md`;
}

/**
 * Emit the link for a note, mirroring `linkFor` (server/links.ts) and the
 * resolution contract in NotePreview.tsx so the emitted link always reads
 * back as the same note.
 *
 * `name` is the note's workspace-relative path (with or without the `.md`
 * suffix) or a link text the caller already chose. A bare name is resolved
 * against `notes` when one is given — the emitted link is then always backed
 * by a real path and stays path-qualified when the basename is duplicated
 * (`[Plan](Alpha/Plan.md)`, never an ambiguous `Plan.md`). `from` is the
 * workspace-relative path of the note being written to, needed only by the
 * `relative` format.
 */
export function insertLink(
  name: string,
  settings: LinkSettingsLike,
  notes: readonly string[] = [],
  from?: string,
): string {
  const write: LinkWriteSettings = settings ?? DEFAULT_WRITE;
  let target = stripNoteExt(name.trim());
  if (!target) return "";
  if (notes.length && !target.includes("/")) {
    const candidates = notes
      .filter((note) => isSafeNotePath(note))
      .map(stripNoteExt)
      .filter((note) => noteBasename(note) === target);
    if (candidates.length > 0) target = candidates[0];
  }
  let text: string;
  if (write.newLinkFormat === "absolute") {
    text = target;
  } else if (write.newLinkFormat === "relative" && from) {
    text = relativeText(from, target) || noteBasename(target);
  } else {
    text = notes.length ? shortestUnique(target, notes) : target;
  }
  if (!text) text = noteBasename(target);
  return write.useMarkdownLinks
    ? `[${noteBasename(text)}](${markdownHref(text)})`
    : `[[${text}]]`;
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

function noteOptions(
  query: string,
  notes: readonly string[],
): NoteOption[] {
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
 */
export function wikilinkSource(
  context: CompletionContext,
): CompletionResult | null {
  const trigger = wikilinkTriggerAt(context.state, context.pos);
  if (!trigger) return null;
  const config = context.state.facet(noteDecorationContext);
  const notes = config.notes ?? [];
  const settings = config.linkSettings ?? DEFAULT_WRITE;
  const options: Completion[] = noteOptions(trigger.query, notes).map(
    (option) => ({
      label: option.label,
      detail:
        option.path === option.label ? undefined : option.path,
      type: "text",
      apply: (view: EditorView, completion: Completion, from: number, to: number) => {
        const link = insertLink(option.path, settings, notes, config.currentPath);
        const end =
          view.state.sliceDoc(to, to + 2) === "]]" ? to + 2 : to;
        view.dispatch({
          changes: { from: from - 2, to: end, insert: link },
          selection: { anchor: from - 2 + link.length },
          annotations: pickedCompletion.of(completion),
        });
      },
    }),
  );
  if (!options.length) return null;
  return { from: trigger.from, to: trigger.to, options, filter: false };
}
