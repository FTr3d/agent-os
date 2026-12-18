import type { EditorState, Range, Text } from "@codemirror/state";
import { Facet, StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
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
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { decodeString } from "micromark-util-decode-string";
import { unified } from "unified";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import type { WorkspaceLinkSettings } from "../../../shared/types";
import type { NoteAliasMap } from "../../../shared/notes/links";
import {
  EMBED_MAX_DEPTH,
  NoteEmbed,
  resolveObsidianNotePath,
} from "./NotePreview";
import {
  hideNoteHoverPreviewFrom,
  noteHoverPreviewTarget,
  scheduleHideNoteHoverPreview,
  showNoteHoverPreview,
} from "./HoverPreview";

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
 * - A standalone `![[...]]` line renders as the embed block widget (the same
 *   `NotePreview` recursion at `maxDepth`, via `noteEmbedBlocks`); the raw
 *   text is untouched underneath and stays visible on the cursor's line.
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

/** CSS classes produced here; defined in `src/styles/styles.css`. */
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
  /** Alias → note paths for the same namespace as `notes`. */
  aliases?: NoteAliasMap;
  /** Workspace-relative path of the note being edited. */
  currentPath?: string;
  /**
   * Document offset of the cursor (e.g. `state.selection.main.head`). Syntax
   * marks intersecting the cursor's line are left undimmed; omitted means no
   * active line and every mark is dimmed. The embed block widget also stands
   * down on the cursor's line so the raw source stays visible and editable.
   */
  cursorPos?: number | null;
  /** Where the embed card's `source · open` chip navigates. */
  onOpenNote?: (path: string) => void;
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
  const first = doc
    .line(1)
    .text.replace(/^\uFEFF/, "")
    .trim();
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
 * Spans where wikilink-looking text must stay untouched, derived from the
 * SAME parser stack the preview renders with (`unified` + `remark-parse` +
 * `remark-gfm`): link/image nodes and reference links (their labels render
 * literal), code and HTML (never transformed), and link reference
 * definitions (consumed by the parser, never rendered). remark is the
 * authority wherever lezer and remark disagree — `[x]()` and `[x]( )` are
 * links with empty destinations, while `[x](not a valid destination)` and
 * `[x](not\ valid)` are ordinary text. Node offsets map straight onto the
 * document offsets, so no line re-mapping is needed.
 */
const PROTECTED_MD_NODES = new Set([
  "link",
  "linkReference",
  "image",
  "imageReference",
  "code",
  "inlineCode",
  "html",
  "definition",
]);

const mdProcessor = unified().use(remarkParse).use(remarkGfm);

type MdNode = {
  type: string;
  value?: string;
  position?: { start?: { offset?: number }; end?: { offset?: number } };
  children?: MdNode[];
};

type EmbedText = Span & {
  /** The embed's inner text in raw source spelling — display only. */
  typed: string;
  /** The decoded inner text: shape checks and resolution run on it. */
  decoded: string;
  target: string;
  heading: string;
};

/**
 * `![[target#heading]]` alone on its line — the embed block shape the widget
 * renders. Inline embeds (any other content on the line) stay raw source.
 */
const EMBED_LINE = /^!\[\[([^\n[\]]{1,512})\]\]$/;

type RemarkFacts = {
  protectedSpans: Span[];
  /** Standalone `![[...]]` lines: the embed block widget lines. */
  embeds: EmbedText[];
};

/**
 * One remark parse, two derivations — link-exclusion spans and embed block
 * lines both come from the SAME tree (the parser is the authority; nothing
 * re-scans the raw text independently). A line qualifies as an embed block
 * when its whole trimmed text is one `![[...]]` and the embed sits inside
 * parser-approved text — the tree's `text` nodes outside every protected
 * span, so code, HTML and link labels stay literal, and an escape
 * (`\![[...]]`) never matches the raw line. `typed` keeps the inner text
 * EXACTLY as typed; only the resolver input is normalized.
 */
function remarkFacts(text: string): RemarkFacts {
  const protectedSpans: Span[] = [];
  const textSpans: Span[] = [];
  const walk = (node: MdNode): void => {
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (PROTECTED_MD_NODES.has(node.type)) {
      if (typeof start === "number" && typeof end === "number" && end > start) {
        protectedSpans.push({ from: start, to: end });
      }
      return;
    }
    if (
      node.type === "text" &&
      typeof start === "number" &&
      typeof end === "number" &&
      end > start
    ) {
      textSpans.push({ from: start, to: end });
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(mdProcessor.parse(text) as unknown as MdNode);

  const embeds: EmbedText[] = [];
  let lineStart = 0;
  for (const lineText of text.split("\n")) {
    const trimmed = lineText.trim();
    const match = EMBED_LINE.exec(trimmed);
    const from = lineStart + (lineText.length - lineText.trimStart().length);
    lineStart += lineText.length + 1;
    if (!match) continue;
    const to = from + trimmed.length;
    if (!textSpans.some((span) => from >= span.from && to <= span.to)) {
      continue;
    }
    const inner = match[1];
    // Display keeps the raw spelling; the decoded text drives the shape
    // checks and the resolution input (encoded `&#124;`/`&#94;` spell
    // `|`/`^` and defer exactly like literals).
    const decoded = decodeString(inner);
    const hash = decoded.indexOf("#");
    const target = (hash === -1 ? decoded : decoded.slice(0, hash)).trim();
    const heading = hash === -1 ? "" : decoded.slice(hash + 1).trim();
    embeds.push({
      from,
      to,
      typed: inner,
      decoded,
      target,
      heading,
    });
  }
  return { protectedSpans, embeds };
}

type EmbedBlock = { span: Span; embed: EmbedText };

/**
 * The whole-line spans (widget ranges) of the embed block lines that are
 * active for this build: frontmatter lines and the cursor's line stand down
 * so the raw source stays visible and editable there.
 */
function embedBlockLines(
  doc: Text,
  embeds: readonly EmbedText[],
  cursorLine: number | null,
  inFrontmatter: (span: Span) => boolean,
): EmbedBlock[] {
  const blocks: EmbedBlock[] = [];
  for (const embed of embeds) {
    const first = doc.lineAt(embed.from);
    const last = doc.lineAt(Math.max(embed.from, embed.to - 1));
    const span = { from: first.from, to: last.to };
    if (inFrontmatter(span)) continue;
    if (
      cursorLine !== null &&
      first.number <= cursorLine &&
      cursorLine <= last.number
    ) {
      continue;
    }
    blocks.push({ span, embed });
  }
  return blocks;
}
/**
 * Scan raw text for `[[target#heading|alias]]` spans. Spans protected by the
 * preview's parser (code, HTML, link labels) are excluded so literal text
 * stays literal.
 */
function findWikiLinks(
  text: string,
  excluded: readonly Span[],
): WikiLinkMatch[] {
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
    if (excluded.some((r) => from < r.to && to > r.from)) {
      cursor = close + 2;
      continue;
    }
    const pipeIndex = inner.indexOf("|");
    const targetPart = (
      pipeIndex === -1 ? inner : inner.slice(0, pipeIndex)
    ).trim();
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
        pipeIndex === -1 ? null : { from: open + 2, to: open + 2 + pipeIndex },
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
  const aliases = context.aliases;
  const currentPath = context.currentPath;

  const tree = noteParser.parse(text);

  // Wikilink-looking text stays untouched inside code/HTML and inside any
  // link the preview's own parser recognizes — labels, URLs, alts and
  // definitions render literal there (`NotePreview.tsx` `walkTree` never
  // rewrites text inside a link). remark is the link authority: it is the
  // exact stack the preview renders with. The SAME parse also yields the
  // embed block lines — no second scan of the raw text.
  const { protectedSpans, embeds } = remarkFacts(text);
  const wikilinks = findWikiLinks(text, protectedSpans);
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

  // Embed blocks: a standalone `![[...]]` line renders as the embed block
  // widget (`buildEmbedBlocks` below). The raw text is never rewritten — the
  // widget replaces the line visually only — and the widget stands down on
  // the cursor's line so the source stays visible and editable. Marks are
  // suppressed under the widgeted lines (they would decorate invisible text).
  const embedSpans = embedBlockLines(
    doc,
    embeds,
    cursorLine,
    inFrontmatter,
  ).map((block) => block.span);
  const insideEmbedBlock = (span: Span): boolean =>
    embedSpans.some((r) => span.from >= r.from && span.to <= r.to);

  // Wikilinks: the whole span is the link; the `[[`, `]]`, `|` marks and any
  // hidden target text (aliased links) are dimmed source syntax.
  for (const link of wikilinks) {
    if (inFrontmatter(link) || insideEmbedBlock(link)) continue;
    const resolved = link.target
      ? resolveObsidianNotePath(
          link.target,
          notes,
          currentPath,
          linkSettings,
          aliases,
        )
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
      // The embed block widget replaces its whole line: no marks underneath.
      if (insideEmbedBlock(span)) return false;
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
            aliases,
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

export type NoteEmbedWidgetSpec = {
  /** The embed's inner text in raw source spelling — display only. */
  typed: string;
  /** The decoded inner text: shape checks and resolution run on it. */
  decoded: string;
  target: string;
  heading: string;
  currentPath?: string;
  notes: readonly string[];
  aliases?: NoteAliasMap;
  linkSettings: WorkspaceLinkSettings | null;
  onOpenNote?: (path: string) => void;
};

/**
 * The embed block widget: one standalone `![[...]]` line renders as the same
 * embed card the preview uses — `NoteEmbed` at `maxDepth`, so any embed
 * inside the transcluded content stays an inert chip in the editor. Mounted
 * through the existing decoration plugin (`noteDecorations`) — the editor
 * needs no extra wiring. `eq` compares the stable spec fields so ordinary
 * rebuilds (cursor moves) reuse the DOM and never refetch, while a context
 * reconfiguration (fresh notes/settings/callback references) remounts.
 */
export class NoteEmbedWidget extends WidgetType {
  private root: Root | null = null;

  constructor(readonly spec: NoteEmbedWidgetSpec) {
    super();
  }

  eq(other: NoteEmbedWidget): boolean {
    return (
      other.spec.typed === this.spec.typed &&
      other.spec.decoded === this.spec.decoded &&
      other.spec.target === this.spec.target &&
      other.spec.heading === this.spec.heading &&
      other.spec.currentPath === this.spec.currentPath &&
      other.spec.notes === this.spec.notes &&
      other.spec.aliases === this.spec.aliases &&
      other.spec.linkSettings === this.spec.linkSettings &&
      other.spec.onOpenNote === this.spec.onOpenNote
    );
  }

  toDOM(): HTMLElement {
    const outer = document.createElement("div");
    outer.className = "note-cm__embed";
    const spec = this.spec;
    this.root = createRoot(outer);
    this.root.render(
      createElement(NoteEmbed, {
        typed: spec.typed,
        decoded: spec.decoded,
        target: spec.target,
        heading: spec.heading,
        currentPath: spec.currentPath,
        // The editor renders its transclusion AT maxDepth: one level, and
        // anything nested inside stays an inert chip.
        embed: {
          depth: EMBED_MAX_DEPTH - 1,
          maxDepth: EMBED_MAX_DEPTH,
          onOpenNote: spec.onOpenNote,
        },
        resolveNotePath: (target, context) =>
          resolveObsidianNotePath(
            target,
            spec.notes,
            context.currentPath ?? spec.currentPath,
            spec.linkSettings,
            spec.aliases,
          ),
      }),
    );
    return outer;
  }

  destroy(): void {
    this.root?.unmount();
    this.root = null;
  }
}

/**
 * The embed block widgets, as a directly-provided decoration set. CodeMirror
 * only allows block widgets from sets provided directly — never from a
 * ViewPlugin or a function-valued `decorations` source (those run after the
 * viewport is computed and must not change layout) — so this pure builder
 * feeds the `noteEmbedBlocks` StateField below. Pure: same inputs, same set.
 */
export function buildEmbedBlocks(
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

  const { embeds } = remarkFacts(text);
  const ranges: Range<Decoration>[] = [];
  for (const { span, embed } of embedBlockLines(
    doc,
    embeds,
    cursorLine,
    inFrontmatter,
  )) {
    ranges.push(
      Decoration.replace({
        block: true,
        widget: new NoteEmbedWidget({
          typed: embed.typed,
          decoded: embed.decoded,
          target: embed.target,
          heading: embed.heading,
          currentPath,
          notes,
          aliases: context.aliases,
          linkSettings,
          onOpenNote: context.onOpenNote,
        }),
      }).range(span.from, span.to),
    );
  }
  return Decoration.set(ranges, true);
}

/**
 * The block-widget half of `noteDecorations`, as a StateField so its
 * decorations are provided directly (the only legal source of block
 * widgets). Rebuilt on document changes, selection changes (the cursor-line
 * rule) and link-context reconfigurations; everything else keeps the same
 * set instance.
 */
export const noteEmbedBlocks = StateField.define<DecorationSet>({
  create(state: EditorState): DecorationSet {
    const config = state.facet(noteDecorationContext);
    return buildEmbedBlocks(state.doc, config.linkSettings, {
      notes: config.notes,
      aliases: config.aliases,
      currentPath: config.currentPath,
      cursorPos: state.selection.main.head,
      onOpenNote: config.onOpenNote,
    });
  },
  update(value, tr) {
    const configChanged =
      tr.startState.facet(noteDecorationContext) !==
      tr.state.facet(noteDecorationContext);
    if (!tr.docChanged && !tr.selection && !configChanged) return value;
    const config = tr.state.facet(noteDecorationContext);
    return buildEmbedBlocks(tr.state.doc, config.linkSettings, {
      notes: config.notes,
      aliases: config.aliases,
      currentPath: config.currentPath,
      cursorPos: tr.state.selection.main.head,
      onOpenNote: config.onOpenNote,
    });
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * Editor-side link context. The facet carries the caller's link settings and
 * note list into the decoration plugin; without a provider the plugin builds
 * decorations with `null` settings and an empty note list (the documented
 * "format unknown" mode: every link stays inert until real data arrives).
 */
export type NoteDecorationConfig = {
  linkSettings: WorkspaceLinkSettings | null;
  notes: readonly string[];
  /** Alias → note paths for the same namespace as `notes`. */
  aliases?: NoteAliasMap;
  currentPath?: string;
  /**
   * Where "Open" on a hover-preview card navigates. Optional: without it the
   * card's Open affordance is inert (the preview itself still shows).
   */
  onOpenNote?: (path: string) => void;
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
    // The editor hover must die with its link: when the document or the link
    // context changes and the rebuilt decorations no longer mark the hovered
    // path, the card is showing content nothing points at anymore. Harmless
    // rebuilds (cursor moves, viewport changes) don't run this check — the
    // marked span is replaced but the link survives, so the card stays.
    if (update.docChanged || contextChanged) {
      const active = noteHoverPreviewTarget();
      if (
        active !== null &&
        active.source === update.view.contentDOM &&
        !decorationsMarkPath(this.decorations, active.path)
      ) {
        hideNoteHoverPreviewFrom(update.view.contentDOM);
      }
    }
  }

  build(view: EditorView): DecorationSet {
    const config = view.state.facet(noteDecorationContext);
    return buildDecorations(view.state.doc, config.linkSettings, {
      notes: config.notes,
      aliases: config.aliases,
      currentPath: config.currentPath,
      cursorPos: view.state.selection.main.head,
      onOpenNote: config.onOpenNote,
    });
  }
}

/** The decoration half of `noteDecorations` (exported for focused mounts). */
export const noteDecorationsPlugin = ViewPlugin.fromClass(
  NoteDecorationPlugin,
  {
    decorations: (plugin) => plugin.decorations,
  },
);

/**
 * Hover-preview hook for the editor. It reads the SAME `data-wikilink-path`
 * spans `buildDecorations` derives — the remark-exclusion span model above —
 * instead of re-scanning the document: whatever the decorations resolved is
 * exactly what hover previews. Hovering the note being edited previews
 * nothing; mouse-leave and Escape dismiss the shared card.
 */
const noteHoverPreview = EditorView.domEventHandlers({
  mouseover(event, view) {
    const element = hoveredLink(event, view);
    const path = element?.getAttribute("data-wikilink-path");
    if (!element || !path) return false;
    // Moving within one link (across nested syntax marks) is the same hover —
    // it must never restart the 350ms timer.
    const from = event.relatedTarget as Element | null;
    if (from && element.contains(from)) return false;
    const config = view.state.facet(noteDecorationContext);
    showNoteHoverPreview({
      path,
      anchorRect: element.getBoundingClientRect(),
      onOpen: config.onOpenNote,
      currentPath: config.currentPath,
      // The contentDOM outlives decoration rebuilds (the span itself is
      // replaced whenever the cursor line changes), and detaches exactly when
      // the editor goes away.
      source: view.contentDOM,
    });
    return false;
  },
  mouseout(event, view) {
    const element = hoveredLink(event, view);
    if (!element) return false;
    const next = event.relatedTarget as Element | null;
    if (next && (element.contains(next) || next.closest?.(".hover-preview"))) {
      return false;
    }
    scheduleHideNoteHoverPreview();
    return false;
  },
});

/** The `data-wikilink-path` decoration span under the pointer, if any. */
function hoveredLink(event: MouseEvent, view: EditorView): HTMLElement | null {
  const element = (event.target as Element | null)?.closest?.(
    "[data-wikilink-path]",
  );
  return element instanceof HTMLElement && view.contentDOM.contains(element)
    ? element
    : null;
}

/** True when the set still marks any span with `data-wikilink-path === path`. */
function decorationsMarkPath(set: DecorationSet, path: string): boolean {
  for (let iter = set.iter(); iter.value; iter.next()) {
    const spec = iter.value.spec as { attributes?: Record<string, string> };
    if (spec.attributes?.["data-wikilink-path"] === path) return true;
  }
  return false;
}

/**
 * Mount point for the note editor's live-preview decorations plus the
 * hover-preview hook — one reference so the editor mounts both together.
 * `noteEmbedBlocks` rides along as the block-widget half (a directly
 * provided set — the only legal source of block widgets).
 */
export const noteDecorations: Extension = [
  noteDecorationsPlugin,
  noteEmbedBlocks,
  noteHoverPreview,
];
