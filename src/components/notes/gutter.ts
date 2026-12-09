import {
  EditorSelection,
  StateEffect,
  StateField,
  type ChangeSpec,
  type Extension,
  type SelectionRange,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutter,
  ViewPlugin,
  type BlockInfo,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

/**
 * Hover gutter handles for the note editor (Task 5): hovering a line's
 * gutter slot reveals `+` (insert a blank line below) and `⋮⋮` (native
 * HTML5 drag handle that moves whole lines).
 *
 * The extension is additive and gutter-only: it registers one `gutter()`
 * extension, one drop-indicator state field, and drag event handlers on the
 * two surfaces that own drag events (contentDOM via `EditorView.domEventHandlers`,
 * the gutter via the gutter's own handlers). It claims NO keymap bindings,
 * so the slash menu's `Prec.highest` keymap (T4) and the wikilink
 * autocompletion keymap (T11) are untouched.
 *
 * `moveLines` is the pure core of the drag: given the drag selection and a
 * target gap it returns the transaction spec that moves the whole line
 * block while keeping the selection on the moved text.
 *
 * CSS classes produced here; defined in `src/styles.css`:
 * `note-gutter`, `note-gutter__handles`, `note-gutter__add`,
 * `note-gutter__drag`, `note-gutter__drop-target`,
 * `note-gutter__drop-target--end`.
 */

/** Result of {@link moveLines}: ready to `view.dispatch(...)` verbatim. */
export interface MoveLinesResult {
  changes: ChangeSpec;
  selection: SelectionRange;
}

/**
 * Move the whole line block touched by the selection `[from, to)` (document
 * offsets; order-insensitive) to the gap immediately AFTER line `targetLine`
 * (`0` = before the first line) — `moveLines(doc, …, 4)` puts the block "to
 * after line 4". Pure: no state, no dispatch.
 *
 * - The block is the full lines covering the selection (Notion-drag style:
 *   a partial-line selection still moves whole lines).
 * - The returned `selection` stays on the moved text: the caller's `[from,
 *   to)` range re-anchored at the block's new location (a caret keeps its
 *   column; a selection that swallowed the block's trailing line break
 *   still swallows it after the move).
 * - Dropping onto a gap directly above the block, inside it, or directly
 *   below it ("moving onto itself") is a no-op: `changes` is `[]` and the
 *   selection is unchanged.
 * - Out-of-range inputs clamp: offsets to `[0, doc.length]`, `targetLine`
 *   to `[0, doc.lines]`.
 */
export function moveLines(
  doc: Text,
  from: number,
  to: number,
  targetLine: number,
): MoveLinesResult {
  const start = clamp(Math.min(from, to), 0, doc.length);
  const end = clamp(Math.max(from, to), 0, doc.length);
  // Lines the selection touches. A range's last character is at `end - 1`,
  // so a range ending exactly at a line start doesn't touch that line.
  const startLine = doc.lineAt(start).number;
  const endLine = doc.lineAt(end > start ? end - 1 : start).number;
  const target = clamp(Math.floor(targetLine), 0, doc.lines);

  const anchor = from <= to ? start : end;
  const head = from <= to ? end : start;

  // The block is already at the target gap: nothing moves.
  if (target >= startLine - 1 && target <= endLine) {
    return { changes: [], selection: EditorSelection.range(anchor, head) };
  }

  const blockStart = doc.line(startLine).from;
  const blockEnd = doc.line(endLine).to;
  const blockText = doc.slice(blockStart, blockEnd);

  let spanFrom: number;
  let spanTo: number;
  let insert: string;
  // Where the block's first character ends up, as `blockStart + delta`.
  let delta: number;

  if (target > endLine) {
    // Down: the span covers the block, its trailing line break, and the
    // lines up to `target`. Rotation: [block, middle] → [middle, block].
    const middle = doc.slice(
      doc.line(endLine + 1).from,
      doc.line(target).to,
    );
    spanFrom = blockStart;
    spanTo = doc.line(target).to;
    insert = `${middle}\n${blockText}`;
    delta = middle.length + 1;
  } else {
    // Up: the span covers the lines after `target`, their trailing line
    // break, and the block. Rotation: [middle, block] → [block, middle].
    // `target >= 0` here, so `line(target + 1)` always exists.
    const gapPos = doc.line(target + 1).from;
    const middle = doc.slice(gapPos, doc.line(startLine - 1).to);
    spanFrom = gapPos;
    spanTo = blockEnd;
    insert = `${blockText}\n${middle}`;
    delta = gapPos - blockStart;
  }

  // Both endpoints map rigidly with the block: a selection that swallowed
  // the block's trailing line break already includes that break inside
  // `head - blockStart`, so it lands on the break after the block in its new
  // spot without any extra adjustment. The only exception is a block that
  // lands at the very end of a document without a trailing break — then the
  // clamps trim the endpoint to the document.
  return {
    changes: [{ from: spanFrom, to: spanTo, insert }],
    selection: EditorSelection.range(
      clamp(anchor + delta, 0, doc.length),
      clamp(head + delta, 0, doc.length),
    ),
  };
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/** Drag payload: the line block's text range in the source document. */
interface DragBlock {
  from: number;
  to: number;
}

/** Native-dnd MIME type carrying a `DragBlock` between editors. */
const DRAG_MIME = "application/x-agent-os-note-lines";

/** The in-flight drag's source block, per view (a drag starts in one view). */
const pendingDrag = new WeakMap<EditorView, DragBlock>();

/** Effect: set (or clear, with `null`) the drop gap — "insert after line N". */
export const setDropTarget = StateEffect.define<number | null>();

function gapDecorations(doc: Text, gap: number): DecorationSet {
  const at = clamp(Math.floor(gap), 0, doc.lines);
  if (at >= doc.lines) {
    // Below the last line: the bar hangs under it.
    return Decoration.set([
      Decoration.line({ class: "note-gutter__drop-target note-gutter__drop-target--end" }).range(
        doc.line(doc.lines).from,
      ),
    ]);
  }
  // The gap is between lines, so the bar sits on the top edge of the line
  // below it.
  return Decoration.set([
    Decoration.line({ class: "note-gutter__drop-target" }).range(
      doc.line(at + 1).from,
    ),
  ]);
}

/**
 * The drop target gap ("insert after line N"), `null` while no gutter drag
 * is over the editor. The visible indicator is derived from it below.
 */
export const dropTargetField = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setDropTarget)) return effect.value;
    }
    return value;
  },
});

/**
 * The drop indicator: a line decoration (`.note-gutter__drop-target`) drawn
 * at the gap a drop would land on. Rebuilt on document changes and target
 * moves so the bar never pins to stale offsets.
 */
const dropIndicatorPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.startState.field(dropTargetField) !==
          update.state.field(dropTargetField)
      ) {
        this.decorations = this.build(update.view);
      }
    }

    build(view: EditorView): DecorationSet {
      const gap = view.state.field(dropTargetField);
      return gap == null ? Decoration.none : gapDecorations(view.state.doc, gap);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/**
 * The gutter marker for one line: a `+` and a `⋮⋮` handle (revealed on
 * gutter hover through CSS). `eq` compares the line number so a DOM rebuild
 * only happens where numbers actually shifted (see `lineMarkerChange`).
 */
class NoteGutterMarker extends GutterMarker {
  constructor(readonly lineNumber: number) {
    super();
  }

  eq(other: NoteGutterMarker): boolean {
    return other instanceof NoteGutterMarker && other.lineNumber === this.lineNumber;
  }

  toDOM(view: EditorView): Node {
    const line = this.lineNumber;
    const handles = document.createElement("span");
    handles.className = "note-gutter__handles";

    const add = document.createElement("button");
    add.type = "button";
    add.className = "note-gutter__add";
    add.dataset.line = String(line);
    add.textContent = "+";
    add.setAttribute("aria-label", `Insert blank line below line ${line}`);
    // Keep the editor's focus where it is; the click does the work.
    add.addEventListener("mousedown", (event) => event.preventDefault());
    add.addEventListener("click", (event) => {
      event.preventDefault();
      insertBlankBelow(view, line);
    });

    const drag = document.createElement("span");
    drag.className = "note-gutter__drag";
    drag.dataset.line = String(line);
    drag.textContent = "⋮⋮";
    drag.draggable = true;
    drag.setAttribute("role", "button");
    drag.setAttribute("aria-label", `Drag to move line ${line}`);
    drag.addEventListener("dragstart", (event) => {
      startLineDrag(view, line, event as DragEvent);
    });
    drag.addEventListener("dragend", () => {
      endLineDrag(view);
    });

    handles.append(add, drag);
    return handles;
  }
}

/** Insert a blank line below `lineNumber` (1-based) and land the caret on it. */
function insertBlankBelow(view: EditorView, lineNumber: number): void {
  const { state } = view;
  if (state.readOnly || lineNumber < 1 || lineNumber > state.doc.lines) return;
  const line = state.doc.line(lineNumber);
  view.dispatch({
    changes: { from: line.to, insert: "\n" },
    selection: EditorSelection.cursor(line.to + 1),
    userEvent: "input",
  });
}

/**
 * The line block a drag of line `lineNumber` moves: the selection's full
 * lines when a multi-line selection includes the handle's line (a block drag
 * moves as a unit), otherwise the handle's line alone.
 */
function dragBlockFor(view: EditorView, lineNumber: number): DragBlock {
  const doc = view.state.doc;
  const sel = view.state.selection.main;
  if (!sel.empty) {
    const first = doc.lineAt(sel.from).number;
    const last = doc.lineAt(sel.to > sel.from ? sel.to - 1 : sel.to).number;
    if (lineNumber >= first && lineNumber <= last) {
      return { from: doc.line(first).from, to: doc.line(last).to };
    }
  }
  return { from: doc.line(lineNumber).from, to: doc.line(lineNumber).to };
}

/**
 * Origin stamp for drag payloads: a per-view identity, so a drop carrying
 * another editor's payload is rejected and the feature stays scoped to its
 * originating view (an actual cross-editor move contract is a possible
 * future feature, deliberately out of scope here).
 */
let viewCounter = 0;
const viewIds = new WeakMap<EditorView, string>();

function viewId(view: EditorView): string {
  let id = viewIds.get(view);
  if (!id) {
    id = `note-gutter-view-${++viewCounter}`;
    viewIds.set(view, id);
  }
  return id;
}

/** The drag payload: the source block plus the originating view's identity. */
interface DragPayload extends DragBlock {
  origin: string;
}

function startLineDrag(
  view: EditorView,
  lineNumber: number,
  event: DragEvent,
): void {
  if (view.state.readOnly) {
    event.preventDefault();
    return;
  }
  const block = dragBlockFor(view, lineNumber);
  pendingDrag.set(view, block);
  // The stamped payload also covers drops landing over another editor view
  // — where it is rejected as foreign (see `classifyDrag`).
  try {
    event.dataTransfer?.setData(
      DRAG_MIME,
      JSON.stringify({ ...block, origin: viewId(view) }),
    );
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  } catch {
    // Some browsers throw on unusual payload types; the in-view WeakMap
    // still carries the drag.
  }
}

function endLineDrag(view: EditorView): void {
  pendingDrag.delete(view);
  if (view.state.field(dropTargetField, false) != null) {
    view.dispatch({ effects: setDropTarget.of(null) });
  }
}

function parseDragPayload(data: DataTransfer | null): DragPayload | null {
  const raw = data?.getData(DRAG_MIME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DragPayload>;
    if (
      typeof parsed.from === "number" &&
      typeof parsed.to === "number" &&
      typeof parsed.origin === "string"
    ) {
      return { from: parsed.from, to: parsed.to, origin: parsed.origin };
    }
  } catch {
    // Malformed payload: classified by MIME type below.
  }
  return null;
}

/** What kind of gutter drag is over this view. */
type DragKind =
  /** Not a gutter drag: the event stays with CodeMirror/browser defaults. */
  | "none"
  /** Started in THIS view: show the drop target, move on drop. */
  | "local"
  /**
   * Our drag but from another editor view (or a malformed payload carrying
   * our MIME type): claim and swallow it, so nothing moves in either editor.
   */
  | "foreign";

function classifyDrag(view: EditorView, event: DragEvent): DragKind {
  const payload = parseDragPayload(event.dataTransfer);
  if (payload) return payload.origin === viewId(view) ? "local" : "foreign";
  // No readable payload: a same-view drag whose `setData` was refused is
  // still tracked in `pendingDrag`; anything else carrying our MIME type is
  // treated as foreign so it can never move text.
  if (pendingDrag.has(view)) return "local";
  return Array.from(event.dataTransfer?.types ?? []).includes(DRAG_MIME)
    ? "foreign"
    : "none";
}

/**
 * The gap under `clientY`: "insert after line N" (`0..doc.lines`), split at
 * the hovered line's vertical midpoint — top half targets the gap above it,
 * bottom half the gap below.
 */
function gapAtY(view: EditorView, clientY: number): number {
  const doc = view.state.doc;
  const y = clientY - view.documentTop;
  const block = view.lineBlockAtHeight(Math.max(0, y));
  const line = doc.lineAt(block.from);
  const gap = y < (block.top + block.bottom) / 2 ? line.number - 1 : line.number;
  return clamp(gap, 0, doc.lines);
}

/**
 * The shared drop pipeline, reached from two surfaces: the content-level
 * `EditorView.domEventHandlers` below (CodeMirror attaches those to
 * `contentDOM` only) and the gutter's own `domEventHandlers` (the gutter
 * sits outside `contentDOM`, where content-level handlers never see it).
 */
function handleDragOver(view: EditorView, event: DragEvent): boolean {
  const kind = classifyDrag(view, event);
  if (kind === "none") return false;
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = kind === "local" ? "move" : "none";
  }
  if (kind === "foreign") return true; // rejected: no indicator, no drop
  const gap = gapAtY(view, event.clientY);
  if (view.state.field(dropTargetField, false) !== gap) {
    view.dispatch({ effects: setDropTarget.of(gap) });
  }
  return true;
}

function handleDrop(view: EditorView, event: DragEvent): boolean {
  const kind = classifyDrag(view, event);
  if (kind === "none") return false;
  event.preventDefault();
  // The drag is ours: claim it even when nothing may move, so a foreign
  // payload can never fall through to CodeMirror's default text dropping.
  view.dispatch({ effects: setDropTarget.of(null) });
  const block =
    kind === "local"
      ? (pendingDrag.get(view) ?? parseDragPayload(event.dataTransfer))
      : null;
  pendingDrag.delete(view);
  if (!block || view.state.readOnly) return true;
  const { changes, selection } = moveLines(
    view.state.doc,
    block.from,
    block.to,
    gapAtY(view, event.clientY),
  );
  view.dispatch({ changes, selection, userEvent: "move.drop" });
  return true;
}

/** Content-surface handlers: `EditorView.domEventHandlers` binds to contentDOM. */
const contentDragHandlers = EditorView.domEventHandlers({
  dragover(event: DragEvent, view: EditorView) {
    return handleDragOver(view, event);
  },
  drop(event: DragEvent, view: EditorView) {
    return handleDrop(view, event);
  },
  dragend(_event: DragEvent, view: EditorView) {
    endLineDrag(view);
  },
});

/**
 * The hover gutter extension: marker-per-line handles (hidden until the
 * gutter slot is hovered), the drop-indicator field, and the drag handlers.
 * Mount it in `noteExtensions()` (NoteEditor.tsx).
 */
export const noteGutter: Extension = [
  dropTargetField,
  dropIndicatorPlugin,
  gutter({
    class: "note-gutter",
    // The gutter sits outside `contentDOM`, where `EditorView.domEventHandlers`
    // attach, so its events need their own forwarders into the same pipeline.
    domEventHandlers: {
      dragover: (view, _line, event) => handleDragOver(view, event as DragEvent),
      drop: (view, _line, event) => handleDrop(view, event as DragEvent),
      dragend: (view) => {
        endLineDrag(view);
        return false;
      },
    },
    lineMarker(view, line: BlockInfo) {
      // Read-only renders nothing: no handles, no gutter width. Markers
      // re-run on doc changes and read-only flips (see `lineMarkerChange`),
      // so the captured line number is never stale.
      if (view.state.readOnly) return null;
      return new NoteGutterMarker(view.state.doc.lineAt(line.from).number);
    },
    lineMarkerChange(update) {
      return (
        update.docChanged ||
        update.startState.readOnly !== update.state.readOnly
      );
    },
  }),
  contentDragHandlers,
];
