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

  // Pass 1: literal spans (code/HTML) and URL spans, where wikilink-looking
  // text must stay untouched.
  const literals: Span[] = [];
  tree.iterate({
    enter(node) {
      if (LITERAL_NODES.has(node.name) || node.name === "URL") {
        literals.push({ from: node.from, to: node.to });
      }
    },
  });

  const wikilinks = findWikiLinks(text, literals);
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

export const noteDecorationContext = Facet.define<
  NoteDecorationConfig,
  NoteDecorationConfig
>({
  combine: (values) => values[0] ?? { linkSettings: null, notes: [] },
});

class NoteDecorationPlugin {
  decorations: DecorationSet;

  constructor(view: EditorView) {
    this.decorations = this.build(view);
  }

  update(update: ViewUpdate): void {
    // Syntax dimming follows the cursor line, so selection changes rebuild too.
    if (update.docChanged || update.selectionSet || update.viewportChanged) {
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
