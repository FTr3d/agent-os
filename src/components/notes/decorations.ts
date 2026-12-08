import type { Range, Text } from "@codemirror/state";
import { Facet } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import {
  parser as markdownParser,
  Autolink,
  Strikethrough,
  Table,
  TaskList,
} from "@lezer/markdown";
import type { WorkspaceLinkSettings } from "../../../shared/types";
import { resolveObsidianNotePath } from "../NotePreview";

/**
 * Live-preview decorations for the note editor (Notion-look visuals as
 * overlay decorations over the raw text — the substrate is never rewritten).
 *
 * - Resolved note links (wikilinks and `.md` links) get
 *   `note-cm__wikilink--resolved` with `data-wikilink-path` set to the path
 *   `resolveObsidianNotePath` returns; unresolved links get
 *   `note-cm__wikilink--unresolved` and no path attribute. Resolution follows
 *   the documented contract in `NotePreview.tsx` verbatim, including the
 *   `null` format mode (link settings unknown → unqualified links stay inert).
 * - Markdown marks (`**`, `[[`, `]]`, backticks, `#`, link punctuation, URLs
 *   and hidden alias targets) get `note-cm__syntax` (≈40% opacity), except on
 *   the cursor's line where the raw source stays fully visible.
 * - Headings get `note-cm__heading` (chrome) with `data-heading-level`.
 * - Frontmatter gets no decorations at all.
 *
 * `buildDecorations` is pure: same inputs, same `DecorationSet`. The
 * `ViewPlugin` below re-runs it on document and selection changes (syntax
 * dimming depends on the cursor line).
 */

const noteParser = markdownParser.configure([
  Autolink,
  Strikethrough,
  Table,
  TaskList,
]);

/** CSS classes produced here; defined in `src/styles.css`. */
export const NOTE_CM_CLASSES = {
  wikilinkResolved: "note-cm__wikilink--resolved",
  wikilinkUnresolved: "note-cm__wikilink--unresolved",
  syntax: "note-cm__syntax",
  heading: "note-cm__heading",
} as const;

export type DecorationContext = {
  /**
   * Workspace-relative paths of the caller's actual note files. Resolution
   * never guesses: a link only resolves against this list.
   */
  notes?: readonly string[];
  /** Workspace-relative path of the note being edited. */
  currentPath?: string;
  /**
   * Document offset of the cursor (e.g. `state.selection.main.head`). Syntax
   * marks intersecting the cursor's line are left undimmed; omitted means no
   * active line and every mark is dimmed.
   */
  cursorPos?: number | null;
};

const syntaxDecoration = Decoration.mark({ class: NOTE_CM_CLASSES.syntax });

function headingDecoration(level: number): Decoration {
  return Decoration.mark({
    class: NOTE_CM_CLASSES.heading,
    attributes: { "data-heading-level": String(level) },
  });
}

function wikilinkDecoration(resolved: string | null): Decoration {
  return resolved
    ? Decoration.mark({
        class: NOTE_CM_CLASSES.wikilinkResolved,
        attributes: { "data-wikilink-path": resolved },
      })
    : Decoration.mark({ class: NOTE_CM_CLASSES.wikilinkUnresolved });
}

/** Leading YAML frontmatter block, or null when absent/unterminated. */
function frontmatterRange(doc: Text): { from: number; to: number } | null {
  const first = doc.line(1).text.replace(/^\uFEFF/, "").trim();
  if (first !== "---") return null;
  for (let n = 2; n <= doc.lines; n++) {
    const line = doc.line(n);
    const text = line.text.trim();
    if (text === "---" || text === "...") return { from: 0, to: line.to };
  }
  return null;
}

type Span = { from: number; to: number };

type WikiLinkMatch = Span & {
  /** `[[` mark. */
  open: Span;
  /** `]]` mark. */
  close: Span;
  /** `|` mark, when an alias is present. */
  pipe: Span | null;
  /** Hidden target text before `|`, when an alias is present. */
  hidden: Span | null;
  target: string;
  heading: string;
};

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let k = index - 1; k >= 0 && text[k] !== "\n"; k--) {
    if (text[k] === "\\") backslashes += 1;
    else break;
  }
  return backslashes % 2 === 1;
}

/** Index after the `]` matching the `[` at `open`, or -1 (bracket-balanced). */
function matchBracket(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i += 1;
    else if (c === "[") depth += 1;
    else if (c === "]") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/** Index after the `)` matching the `(` at `open`, or -1 (paren-balanced). */
function matchParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i += 1;
    else if (c === "(") depth += 1;
    else if (c === ")") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * Spans of existing Markdown links — `[label](destination)` and
 * `[label][ref]` with bracket-balanced labels. The lezer tree under-reports
 * these (a label containing `[[wikilinks]]` yields no `Link` node at all),
 * while the preview's micromark parser treats the whole construct as one link
 * whose label is literal text. This scan mirrors the preview's recognition so
 * link labels are never wikilink-decorated.
 *
 * Shape alone is not enough — a balanced `[label][ref]` or `[label](…)` is
 * only a link when micromark would accept it: a reference must be defined
 * (`defined` holds normalized labels from the parser's `LinkReference` nodes)
 * and an inline destination must be a valid CommonMark destination + title.
 * `[[Alpha]][[Beta]]`, `[x][missing]` and `[x](not a valid destination)` are
 * ordinary text to the preview and must stay wikilink-decorated here too.
 */
function findMarkdownLinks(
  text: string,
  defined: ReadonlySet<string>,
): Span[] {
  const spans: Span[] = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf("[", i);
    if (open === -1) break;
    if (isEscaped(text, open)) {
      i = open + 1;
      continue;
    }
    const labelEnd = matchBracket(text, open);
    if (labelEnd === -1) break;
    let end = -1;
    if (text[labelEnd] === "(") {
      end = matchParen(text, labelEnd);
      if (end !== -1 && !isValidLinkTail(text.slice(labelEnd + 1, end - 1))) {
        end = -1;
      }
    } else if (text[labelEnd] === "[") {
      end = matchBracket(text, labelEnd);
      if (end !== -1) {
        // Full reference `[label][ref]`; a collapsed `[label][]` refers to
        // its own label. The reference must actually be defined.
        const ref =
          labelEnd + 1 === end - 1
            ? text.slice(open + 1, labelEnd - 1)
            : text.slice(labelEnd + 1, end - 1);
        if (!defined.has(normalizeLinkLabel(ref))) end = -1;
      }
    }
    if (end !== -1) {
      spans.push({ from: open, to: end });
      i = end;
    } else {
      i = open + 1;
    }
  }
  return spans;
}

/** CommonMark link-label matching: trim, collapse whitespace, case-fold. */
function normalizeLinkLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

function isLinkWhitespace(c: string): boolean {
  return c === " " || c === "\t" || c === "\n" || c === "\r";
}

/**
 * CommonMark inline-link tail validation: the text between `(` and `)` must
 * be a destination (angle-bracketed or bare, no ASCII control/space, balanced
 * parens) plus an optional whitespace-separated title, then nothing else.
 */
function isValidLinkTail(inner: string): boolean {
  let i = 0;
  while (i < inner.length && isLinkWhitespace(inner[i])) i += 1;
  if (i >= inner.length) return false;
  if (inner[i] === "<") {
    i += 1;
    let closed = false;
    while (i < inner.length) {
      const c = inner[i];
      if (c === "\n") return false;
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === ">") {
        closed = true;
        i += 1;
        break;
      }
      if (c === "<") return false;
      i += 1;
    }
    if (!closed) return false;
  } else {
    const start = i;
    let depth = 0;
    while (i < inner.length) {
      const c = inner[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (isLinkWhitespace(c) || c.charCodeAt(0) < 0x20 || c === "\u007f") {
        break;
      }
      if (c === "(") depth += 1;
      else if (c === ")") {
        if (depth === 0) break;
        depth -= 1;
      }
      i += 1;
    }
    if (i === start || depth !== 0) return false;
  }
  const wsStart = i;
  while (i < inner.length && isLinkWhitespace(inner[i])) i += 1;
  const hadWhitespace = i > wsStart;
  if (i < inner.length) {
    const quote = inner[i];
    if (!hadWhitespace || (quote !== '"' && quote !== "'" && quote !== "(")) {
      return false;
    }
    const close = quote === "(" ? ")" : quote;
    i += 1;
    let closed = false;
    while (i < inner.length) {
      const c = inner[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === close) {
        closed = true;
        i += 1;
        break;
      }
      if (c === "\n" && inner[i + 1] === "\n") return false;
      i += 1;
    }
    if (!closed) return false;
  }
  while (i < inner.length && isLinkWhitespace(inner[i])) i += 1;
  return i === inner.length;
}

/**
 * Scan raw text for `[[target#heading|alias]]` spans. Code, HTML and URL
 * spans are excluded so fenced/inline code and link URLs stay literal.
 */
function findWikiLinks(text: string, literals: readonly Span[]): WikiLinkMatch[] {
  const out: WikiLinkMatch[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf("[[", cursor);
    if (open === -1) break;
    if (isEscaped(text, open)) {
      cursor = open + 2;
      continue;
    }
    const close = text.indexOf("]]", open + 2);
    if (close === -1) break;
    const inner = text.slice(open + 2, close);
    const from = open;
    const to = close + 2;
    cursor = open + 2;
    if (!inner || inner.length > 512 || /[\n\r[\]]/.test(inner)) continue;
    if (literals.some((r) => from < r.to && to > r.from)) {
      cursor = close + 2;
      continue;
    }
    const pipeIndex = inner.indexOf("|");
    const targetPart = (pipeIndex === -1 ? inner : inner.slice(0, pipeIndex)).trim();
    const hashIndex = targetPart.indexOf("#");
    const target = (
      hashIndex === -1 ? targetPart : targetPart.slice(0, hashIndex)
    ).trim();
    const heading =
      hashIndex === -1 ? "" : targetPart.slice(hashIndex + 1).trim();
    if (!target && !heading) continue;
    out.push({
      from,
      to,
      open: { from, to: open + 2 },
      close: { from: close, to },
      pipe:
        pipeIndex === -1
          ? null
          : { from: open + 2 + pipeIndex, to: open + 2 + pipeIndex + 1 },
      hidden:
        pipeIndex === -1
          ? null
          : { from: open + 2, to: open + 2 + pipeIndex },
      target,
      heading,
    });
    cursor = close + 2;
  }
  return out;
}

const MARK_NODES = new Set([
  "EmphasisMark",
  "HeaderMark",
  "CodeMark",
  "StrikethroughMark",
  "LinkMark",
]);
const LITERAL_NODES = new Set([
  "InlineCode",
  "CodeBlock",
  "FencedCode",
  "HTMLBlock",
  "HTMLTag",
  "Comment",
]);

const HEADING_LEVEL = /^ATXHeading([1-6])$|^SetextHeading([1-2])$/;

const NOTE_LINK = /\.(md|markdown)$/i;

export function buildDecorations(
  doc: Text,
  linkSettings: WorkspaceLinkSettings | null,
  context: DecorationContext = {},
): DecorationSet {
  const text = doc.toString();
  const frontmatter = frontmatterRange(doc);
  const inFrontmatter = (span: Span): boolean =>
    frontmatter !== null && span.from < frontmatter.to && span.to > 0;
  const cursorLine =
    typeof context.cursorPos === "number"
      ? doc.lineAt(Math.max(0, Math.min(context.cursorPos, doc.length))).number
      : null;
  const notes = context.notes ?? [];
  const currentPath = context.currentPath;

  const tree = noteParser.parse(text);

  // Pass 1: spans where wikilink-looking text must stay untouched — code,
  // HTML and URL text, plus existing Markdown links and images. The preview's
  // tree walk never rewrites text inside a link either (`NotePreview.tsx`
  // `walkTree` passes `insideLink`), so `[see [[Alpha]]](url)` keeps its
  // label literal. Bare `[text]` shortcut nodes have no URL/Ref child — that
  // includes the artifact lezer builds inside `[[wikilinks]]`, which must
  // stay scannable. Reference definitions are collected here too, so
  // `[label][ref]` shapes are only links when the reference is defined.
  const excluded: Span[] = [];
  const definedLabels = new Set<string>();
  tree.iterate({
    enter(node) {
      if (LITERAL_NODES.has(node.name) || node.name === "URL") {
        excluded.push({ from: node.from, to: node.to });
      } else if (node.name === "LinkReference") {
        const label = node.node.getChild("LinkLabel");
        if (label) {
          definedLabels.add(
            normalizeLinkLabel(text.slice(label.from + 1, label.to - 1)),
          );
        }
      } else if (node.name === "Image") {
        excluded.push({ from: node.from, to: node.to });
      } else if (node.name === "Link") {
        const inner = node.node;
        if (inner.getChild("URL") || inner.getChild("Ref")) {
          excluded.push({ from: node.from, to: node.to });
        }
      }
    },
  });

  const wikilinks = findWikiLinks(text, [
    ...excluded,
    // Existing Markdown links (bracket-balanced labels, validated the way
    // micromark validates them) — the preview keeps their labels literal.
    ...findMarkdownLinks(text, definedLabels),
  ]);
  const insideWikilink = (span: Span): boolean =>
    wikilinks.some((w) => span.from >= w.from && span.to <= w.to);

  const ranges: Range<Decoration>[] = [];

  const addSyntax = (span: Span): void => {
    if (span.to <= span.from || inFrontmatter(span)) return;
    if (cursorLine !== null) {
      // Hidden on the cursor line: the raw source stays visible there.
      const first = doc.lineAt(span.from).number;
      const last = doc.lineAt(span.to - 1).number;
      if (first <= cursorLine && cursorLine <= last) return;
    }
    ranges.push(syntaxDecoration.range(span.from, span.to));
  };

  // Wikilinks: the whole span is the link; the `[[`, `]]`, `|` marks and any
  // hidden target text (aliased links) are dimmed source syntax.
  for (const link of wikilinks) {
    if (inFrontmatter(link)) continue;
    const resolved = link.target
      ? resolveObsidianNotePath(link.target, notes, currentPath, linkSettings)
      : // `[[#heading]]` is a local anchor on the note being edited.
        (currentPath ?? null);
    ranges.push(wikilinkDecoration(resolved).range(link.from, link.to));
    addSyntax(link.open);
    addSyntax(link.close);
    if (link.pipe) addSyntax(link.pipe);
    if (link.hidden) addSyntax(link.hidden);
  }

  // Pass 2: the lezer markdown tree walk.
  tree.iterate({
    enter(node): boolean | void {
      const span = { from: node.from, to: node.to };
      // Frontmatter parses as thematic breaks / setext headings; skip it
      // entirely so it gets no decorations. A node fully inside the block is
      // pruned; one straddling the boundary (the document root) just emits
      // nothing itself while its outside children still decorate.
      if (
        frontmatter !== null &&
        span.from >= frontmatter.from &&
        span.to <= frontmatter.to
      ) {
        return false;
      }
      // Inside a wikilink everything is handled by the scan above (the parser
      // reads `[[Alpha]]` as a plain-text `[` around a shortcut link).
      if (insideWikilink(span)) return false;
      if (inFrontmatter(span)) return;

      const heading = HEADING_LEVEL.exec(node.name);
      if (heading) {
        ranges.push(
          headingDecoration(Number(heading[1] ?? heading[2])).range(
            span.from,
            span.to,
          ),
        );
        return;
      }

      if (node.name === "Link") {
        const url = node.node.getChild("URL");
        const href = url ? text.slice(url.from, url.to) : "";
        const localTarget = href.split("#")[0].split("?")[0];
        if (NOTE_LINK.test(localTarget)) {
          const resolved = resolveObsidianNotePath(
            localTarget,
            notes,
            currentPath,
            linkSettings,
          );
          ranges.push(wikilinkDecoration(resolved).range(span.from, span.to));
        }
        return;
      }

      if (node.name === "LinkMark") {
        // Brackets of a bare `[text]` shortcut node are literal text: lezer
        // fabricates those nodes inside `[[wikilinks]]` and link labels
        // alike, and the preview renders them literally (no URL/Ref → no
        // link). Real links keep their marks dimmed.
        const parent = node.node.parent;
        const bare =
          parent !== null &&
          parent.name === "Link" &&
          parent.getChild("URL") === null &&
          parent.getChild("Ref") === null;
        if (!bare) addSyntax(span);
        return;
      }

      if (MARK_NODES.has(node.name) || node.name === "URL") addSyntax(span);
    },
  });

  return Decoration.set(ranges, true);
}

/**
 * Editor-side link context. The facet carries the caller's link settings and
 * note list into the decoration plugin; without a provider the plugin builds
 * decorations with `null` settings and an empty note list (the documented
 * "format unknown" mode: every link stays inert until real data arrives).
 */
export type NoteDecorationConfig = {
  linkSettings: WorkspaceLinkSettings | null;
  notes: readonly string[];
  currentPath?: string;
};

const DEFAULT_NOTE_DECORATION_CONFIG: NoteDecorationConfig = {
  linkSettings: null,
  notes: [],
};

export const noteDecorationContext = Facet.define<
  NoteDecorationConfig,
  NoteDecorationConfig
>({
  combine: (values) => values[0] ?? DEFAULT_NOTE_DECORATION_CONFIG,
});

class NoteDecorationPlugin {
  decorations: DecorationSet;

  constructor(view: EditorView) {
    this.decorations = this.build(view);
  }

  update(update: ViewUpdate): void {
    // Syntax dimming follows the cursor line, so selection changes rebuild
    // too; a compartment reconfiguration of `noteDecorationContext` changes
    // the facet value (fresh object per configuration) without touching the
    // document, so compare the values explicitly or the decorations go stale.
    const contextChanged =
      update.startState.facet(noteDecorationContext) !==
      update.state.facet(noteDecorationContext);
    if (
      update.docChanged ||
      update.selectionSet ||
      update.viewportChanged ||
      contextChanged
    ) {
      this.decorations = this.build(update.view);
    }
  }

  build(view: EditorView): DecorationSet {
    const config = view.state.facet(noteDecorationContext);
    return buildDecorations(view.state.doc, config.linkSettings, {
      notes: config.notes,
      currentPath: config.currentPath,
      cursorPos: view.state.selection.main.head,
    });
  }
}

/** Mount point for the note editor's live-preview decorations. */
export const noteDecorations = ViewPlugin.fromClass(NoteDecorationPlugin, {
  decorations: (plugin) => plugin.decorations,
});
