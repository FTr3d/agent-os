// @vitest-environment jsdom
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import NoteEditor from "../../src/components/notes/NoteEditor";
import {
  dropTargetField,
  moveLines,
  setDropTarget,
} from "../../src/components/notes/gutter";

/**
 * Task 5 — hover gutter handles (`+` insert, `⋮⋮` drag).
 *
 * `moveLines` semantics pinned here (the interface fixes the name but not the
 * axis conventions; these tests are the contract):
 *
 * - `from`/`to` are document offsets (a selection range). The whole line
 *   block covering `[min(from,to), max(from,to))` moves — the lines the
 *   selection touches expand to full lines, Notion-drag style.
 * - `targetLine` is the 1-based line the block is inserted immediately
 *   AFTER (`0` = before the first line): `moveLines(doc, …, 4)` moves the
 *   block "to after line 4".
 * - The returned `selection` stays on the moved text: the same offsets
 *   within the block at its new location.
 * - Dropping a block onto a gap directly above it, inside it, or directly
 *   below it ("moving onto itself") is a no-op: `changes` is `[]` and the
 *   selection is unchanged.
 */

afterEach(cleanup);

/** 5-line doc; line N has the text `String(N)`. */
const FIVE = "1\n2\n3\n4\n5";

/** Apply a `moveLines` result to a fresh state; returns the outcome. */
function applyMove(doc: string, from: number, to: number, targetLine: number) {
  const state = EditorState.create({
    doc,
    extensions: [EditorState.lineSeparator.of("\n")],
  });
  const { changes, selection } = moveLines(state.doc, from, to, targetLine);
  const tr = state.update({ changes, selection });
  return {
    text: tr.state.doc.toString(),
    selection: tr.state.selection.main,
    moved: tr.state.sliceDoc(
      tr.state.selection.main.from,
      tr.state.selection.main.to,
    ),
  };
}

/** Mount one NoteEditor and hand back its onChange spy and CM view. */
function mount(value: string, props: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  render(createElement(NoteEditor, { value, onChange, ...props }));
  const content = document.querySelector(".cm-content") as HTMLElement;
  const view = EditorView.findFromDOM(content);
  expect(view).toBeTruthy();
  return { onChange, view: view as EditorView };
}

describe("moveLines (pure)", () => {
  test("moves line 2 to after line 4 on a 5-line doc, selection lands on the moved line", () => {
    const state = EditorState.create({ doc: FIVE });
    const line2 = state.doc.line(2);
    const result = applyMove(FIVE, line2.from, line2.to, 4);
    expect(result.text).toBe("1\n3\n4\n2\n5");
    // "returns a selection landing on the moved line"
    const after = EditorState.create({ doc: result.text });
    expect(after.doc.lineAt(result.selection.head).text).toBe("2");
    expect(result.moved).toBe("2");
  });

  test("moving onto itself is a no-op", () => {
    const state = EditorState.create({ doc: FIVE });
    const line2 = state.doc.line(2);
    // Gaps directly above (after line 1), on (after line 2) and — for the
    // whole-block case — inside (after line 2 of a 2..3 block) all no-op.
    for (const target of [1, 2]) {
      const { changes, selection } = moveLines(
        state.doc,
        line2.from,
        line2.to,
        target,
      );
      expect(changes).toEqual([]);
      const tr = state.update({ changes, selection });
      expect(tr.state.doc.toString()).toBe(FIVE);
      expect(tr.state.selection.main.from).toBe(line2.from);
      expect(tr.state.selection.main.to).toBe(line2.to);
    }
    // A multi-line block dropped on a gap inside itself is a no-op too.
    const blockFrom = state.doc.line(2).from;
    const blockTo = state.doc.line(3).to;
    for (const target of [1, 2, 3]) {
      const { changes } = moveLines(state.doc, blockFrom, blockTo, target);
      expect(changes).toEqual([]);
    }
  });

  test("a multi-line selection moves as a block", () => {
    const state = EditorState.create({ doc: FIVE });
    const from = state.doc.line(2).from;
    const to = state.doc.line(3).to;
    const result = applyMove(FIVE, from, to, 5);
    expect(result.text).toBe("1\n4\n5\n2\n3");
    expect(result.moved).toBe("2\n3");
  });

  test("moves up as well as down (target 0 = before the first line)", () => {
    // Lines 3-4 to the very top.
    const state = EditorState.create({ doc: FIVE });
    const from = state.doc.line(3).from;
    const to = state.doc.line(4).to;
    const result = applyMove(FIVE, from, to, 0);
    expect(result.text).toBe("3\n4\n1\n2\n5");
    expect(result.moved).toBe("3\n4");
  });

  test("keeps the selection on the moved text (caret keeps its column)", () => {
    const doc = "alpha\nbeta\ngamma";
    const state = EditorState.create({ doc });
    const line2 = state.doc.line(2); // "beta"
    const caret = line2.from + 2; // "be|ta"
    const result = applyMove(doc, caret, caret, 3); // after line 3
    expect(result.text).toBe("alpha\ngamma\nbeta");
    const after = EditorState.create({ doc: result.text });
    expect(after.doc.lineAt(result.selection.head).text).toBe("beta");
    expect(result.selection.head - after.doc.line(3).from).toBe(2);
  });

  // Round-1 regression: [2, 4) selects "2\n" — the block's trailing line
  // break is inside the selection, and it must map with the block instead of
  // being counted twice.
  test("a selection swallowing the block's trailing newline keeps exactly it", () => {
    const result = applyMove(FIVE, 2, 4, 4);
    expect(result.text).toBe("1\n3\n4\n2\n5");
    expect(result.moved).toBe("2\n");
    expect(result.selection.anchor).toBe(6);
    expect(result.selection.head).toBe(8);
  });

  // Round-1 regression: the same selection taken backwards must map its
  // endpoints the same way (only the direction differs).
  test("a reversed selection with a trailing newline maps symmetrically", () => {
    const result = applyMove(FIVE, 4, 2, 4);
    expect(result.text).toBe("1\n3\n4\n2\n5");
    expect(result.moved).toBe("2\n");
    expect(result.selection.anchor).toBe(8);
    expect(result.selection.head).toBe(6);
  });

  test("swallowed newline clamps when the block lands at a newline-less end", () => {
    const result = applyMove("1\n2\n3", 0, 2, 3); // "1\n" to after line 3
    expect(result.text).toBe("2\n3\n1");
    expect(result.moved).toBe("1");
  });
});

/**
 * Final-review regressions (repair 1): whole-line moves preserve every line
 * separator byte-exactly and keep a document BOM at byte zero.
 *
 * Under `EditorState.lineSeparator.of("\n")` (NoteEditor) the "\r" of a
 * CRLF break is ordinary line text, so a naive line-text rotation inserts a
 * bare "\n" and strands the "\r" at the document end (the reviewed bug:
 * moving line 1 of "a\r\nb\r\nc" after line 3 produced "b\r\nc\na\r").
 * A move must instead rotate byte-pieces: the block, the middle, and the
 * single break between them — no separator byte is ever synthesized, torn
 * (\r must stay with its \n), or dropped. The document BOM is fixed at
 * byte zero and is never part of the movable content.
 */
describe("CRLF and BOM preservation (final-review regressions)", () => {
  /** Sorted characters: a move is a byte permutation of the document. */
  function bytes(doc: string): string {
    return [...doc].sort().join("");
  }

  test("forward move in a CRLF doc keeps every separator byte-exact", () => {
    // The reviewed repro: line 1 of "a\r\nb\r\nc" after line 3.
    const doc = "a\r\nb\r\nc";
    const result = applyMove(doc, 0, 2, 3);
    expect(result.text).toBe("b\r\nc\r\na");
    expect(bytes(result.text)).toBe(bytes(doc));
  });

  test("backward move in a CRLF doc keeps every separator byte-exact", () => {
    const doc = "a\r\nb\r\nc";
    const result = applyMove(doc, 6, 7, 0); // line 3 to the top
    expect(result.text).toBe("c\r\na\r\nb");
    expect(bytes(result.text)).toBe(bytes(doc));
  });

  test("a multi-line CRLF block moves byte-exact in both directions", () => {
    const doc = "a\r\nb\r\nc\r\nd";
    // Lines 2-3 after line 4…
    const down = applyMove(doc, 3, 8, 4);
    expect(down.text).toBe("a\r\nd\r\nb\r\nc");
    expect(bytes(down.text)).toBe(bytes(doc));
    // …and the same block to the top: the block keeps its internal "\r\n".
    const up = applyMove(doc, 3, 8, 0);
    expect(up.text).toBe("b\r\nc\r\na\r\nd");
    expect(bytes(up.text)).toBe(bytes(doc));
  });

  test("a CRLF move lands the selection on the moved line", () => {
    // Caret in "b" ("b|"), moved after line 3. The verifying state pins
    // `lineSeparator: "\n"` like NoteEditor — without it CM re-splits on
    // "\r\n" and rewrites the bytes this test exists to protect.
    const result = applyMove("a\r\nb\r\nc", 4, 4, 3);
    expect(result.text).toBe("a\r\nc\r\nb");
    const after = EditorState.create({
      doc: result.text,
      extensions: [EditorState.lineSeparator.of("\n")],
    });
    expect(after.doc.lineAt(result.selection.head).text).toBe("b");
  });

  test("a BOM stays at byte zero when the first line moves away", () => {
    const doc = "\uFEFFa\r\nb\r\nc";
    const result = applyMove(doc, 0, 2, 3); // line 1 after line 3
    expect(result.text).toBe("\uFEFFb\r\nc\r\na");
    expect(result.text.startsWith("\uFEFF")).toBe(true);
  });

  test("a BOM stays at byte zero when another line moves above line 1", () => {
    const doc = "\uFEFFa\r\nb\r\nc";
    const result = applyMove(doc, 7, 8, 0); // line 3 to the top
    expect(result.text).toBe("\uFEFFc\r\na\r\nb");
    expect(result.text.startsWith("\uFEFF")).toBe(true);
  });

  test("a BOM stays at byte zero in a plain LF document", () => {
    const doc = "\uFEFFa\nb\nc";
    const result = applyMove(doc, 1, 2, 3); // line 1 after line 3
    expect(result.text).toBe("\uFEFFb\nc\na");
  });

  test("BOM+CRLF with a final newline stays byte-exact", () => {
    const doc = "\uFEFFa\r\nb\r\nc\r\n";
    const result = applyMove(doc, 0, 2, 3);
    expect(result.text).toBe("\uFEFFb\r\nc\r\na\r\n");
    expect(bytes(result.text)).toBe(bytes(doc));
  });

  test("BOM+CRLF without a final newline stays byte-exact", () => {
    const doc = "\uFEFFa\r\nb\r\nc";
    const down = applyMove(doc, 0, 2, 3);
    expect(down.text).toBe("\uFEFFb\r\nc\r\na");
    const up = applyMove(doc, 7, 8, 0);
    expect(up.text).toBe("\uFEFFc\r\na\r\nb");
    expect(bytes(down.text)).toBe(bytes(doc));
    expect(bytes(up.text)).toBe(bytes(doc));
  });

  test("a mixed CRLF/LF doc never tears a \\r from its \\n", () => {
    // The break between the block and the jumped lines stays between them;
    // every break keeps its own bytes wherever it lands.
    const doc = "a\r\nb\nc";
    const result = applyMove(doc, 0, 2, 3); // line 1 after line 3
    expect(result.text).toBe("b\nc\r\na");
    expect(bytes(result.text)).toBe(bytes(doc));
  });
});

describe("gutter DOM (smoke)", () => {
  /** The rendered `+` handle for `line` (1-based), by `data-line`. */
  function addHandle(line: number): HTMLElement | null {
    return document.querySelector(
      `.note-gutter__add[data-line="${line}"]`,
    ) as HTMLElement | null;
  }

  test("hover handles render per line: `+` and a natively draggable `⋮⋮`", () => {
    mount(FIVE);
    const adds = Array.from(
      document.querySelectorAll<HTMLElement>(".note-gutter__add"),
    );
    const drags = Array.from(
      document.querySelectorAll<HTMLElement>(".note-gutter__drag"),
    );
    expect(adds.length).toBeGreaterThan(0);
    expect(drags.length).toBe(adds.length);
    // Every rendered line carries both handles with its line number.
    for (const add of adds) {
      expect(Number(add.dataset.line)).toBeGreaterThan(0);
      expect(add.textContent).toBe("+");
    }
    for (const drag of drags) {
      expect(drag.getAttribute("draggable")).toBe("true");
      expect(drag.textContent).toBe("⋮⋮");
    }
  });

  test("`+` inserts a blank line below its line and lands the caret there", () => {
    const { onChange, view } = mount(FIVE);
    const add = addHandle(2);
    expect(add).toBeTruthy();
    fireEvent.click(add as HTMLElement);
    expect(onChange).toHaveBeenCalledWith("1\n2\n\n3\n4\n5");
    const blank = view.state.doc.line(3);
    expect(blank.text).toBe("");
    expect(view.state.selection.main.head).toBe(blank.from);
  });

  test("read-only renders no handles and inserts nothing", () => {
    const { onChange } = mount(FIVE, { readOnly: true });
    expect(document.querySelector(".note-gutter__add")).toBeNull();
    expect(document.querySelector(".note-gutter__drag")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  test("drop indicator renders as a line decoration at the target gap", () => {
    const { view } = mount(FIVE);
    // Gap "after line 2" → the bar sits on the line below the gap (line 3).
    view.dispatch({ effects: setDropTarget.of(2) });
    const marked = document.querySelector(".note-gutter__drop-target");
    expect(marked).toBeTruthy();
    expect(marked?.textContent).toBe("3");
    expect(view.state.field(dropTargetField)).toBe(2);
    // Clearing removes the indicator.
    view.dispatch({ effects: setDropTarget.of(null) });
    expect(document.querySelector(".note-gutter__drop-target")).toBeNull();
    expect(view.state.field(dropTargetField)).toBeNull();
  });

  test("dropping below the last line marks the last line's bottom edge", () => {
    const { view } = mount(FIVE);
    view.dispatch({ effects: setDropTarget.of(5) });
    const marked = document.querySelector(".note-gutter__drop-target--end");
    expect(marked).toBeTruthy();
    expect(marked?.textContent).toBe("5");
    view.dispatch({ effects: setDropTarget.of(null) });
  });

  test("drag start on `⋮⋮` arms the editor drop pipeline without crashing", () => {
    const { view } = mount(FIVE);
    const drag = document.querySelector(
      '.note-gutter__drag[data-line="3"]',
    ) as HTMLElement | null;
    expect(drag).toBeTruthy();
    fireEvent.dragStart(drag as HTMLElement);
    fireEvent.dragEnd(drag as HTMLElement);
    expect(view.state.doc.toString()).toBe(FIVE);
    expect(view.state.field(dropTargetField)).toBeNull();
  });
});

/** Minimal DataTransfer stand-in (jsdom has no drag data store). */
function fakeDataTransfer() {
  const store = new Map<string, string>();
  return {
    types: [] as string[],
    effectAllowed: "uninitialized",
    dropEffect: "none",
    setData(type: string, value: string) {
      store.set(type, value);
      if (!this.types.includes(type)) this.types.push(type);
    },
    getData(type: string) {
      return store.get(type) ?? "";
    },
  };
}

/** A drag event carrying `dataTransfer` (jsdom cannot build DragEvent). */
function dragEvent(
  type: string,
  dataTransfer: unknown,
  clientY = 0,
): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientY,
  });
  Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
  return event;
}

/**
 * Expected document after moving lines `from..to` to the gap after `gap` —
 * a plain string rotation, deliberately independent of `moveLines`.
 */
function rotated(doc: string, from: number, to: number, gap: number): string {
  if (gap >= from - 1 && gap <= to) return doc; // onto itself: no-op
  const lines = doc.split("\n");
  const block = lines.splice(from - 1, to - from + 1);
  const insertAt = gap > to ? gap - (to - from + 1) : gap;
  lines.splice(insertAt, 0, ...block);
  return lines.join("\n");
}

describe("gutter drag pipeline (round-1 regressions)", () => {
  test("a drop targeted at the gutter moves the line", () => {
    const { onChange, view } = mount(FIVE);
    const handle = document.querySelector(
      '.note-gutter__drag[data-line="3"]',
    ) as HTMLElement;
    const dt = fakeDataTransfer();
    handle.dispatchEvent(dragEvent("dragstart", dt));
    // The gutter is outside contentDOM, where `EditorView.domEventHandlers`
    // attach — the gutter's own handlers must forward these.
    const gutterEl = document.querySelector(
      ".cm-gutter.note-gutter",
    ) as HTMLElement;
    gutterEl.dispatchEvent(dragEvent("dragover", dt, 0));
    const gap = view.state.field(dropTargetField);
    expect(gap).not.toBeNull();
    gutterEl.dispatchEvent(dragEvent("drop", dt, 0));
    expect(onChange).toHaveBeenCalledWith(rotated(FIVE, 3, 3, gap as number));
    expect(view.state.doc.toString()).toBe(rotated(FIVE, 3, 3, gap as number));
    expect(view.state.field(dropTargetField)).toBeNull();
  });

  test("a drop carrying a foreign editor's payload is a no-op on both editors", () => {
    const onChangeA = vi.fn();
    const onChangeB = vi.fn();
    const a = render(
      createElement(NoteEditor, { value: FIVE, onChange: onChangeA }),
    );
    const b = render(
      createElement(NoteEditor, {
        value: "ONE\nTWO\nTHREE",
        onChange: onChangeB,
      }),
    );
    const viewA = EditorView.findFromDOM(
      a.container.querySelector(".cm-content") as HTMLElement,
    ) as EditorView;
    const viewB = EditorView.findFromDOM(
      b.container.querySelector(".cm-content") as HTMLElement,
    ) as EditorView;

    // Drag starts in editor A.
    const handle = a.container.querySelector(
      '.note-gutter__drag[data-line="2"]',
    ) as HTMLElement;
    const dtA = fakeDataTransfer();
    handle.dispatchEvent(dragEvent("dragstart", dtA));

    // Editor B receives A's payload (a different origin identity) over its
    // content — the surface where the content-level handlers fire — and then
    // over its gutter.
    const dtB = fakeDataTransfer();
    for (const type of dtA.types) dtB.setData(type, dtA.getData(type));
    const contentB = b.container.querySelector(".cm-content") as HTMLElement;
    contentB.dispatchEvent(dragEvent("dragover", dtB, 0));
    expect(viewB.state.field(dropTargetField)).toBeNull(); // no foreign target
    contentB.dispatchEvent(dragEvent("drop", dtB, 0));
    const gutterB = b.container.querySelector(
      ".cm-gutter.note-gutter",
    ) as HTMLElement;
    gutterB.dispatchEvent(dragEvent("dragover", dtB, 0));
    expect(viewB.state.field(dropTargetField)).toBeNull();
    gutterB.dispatchEvent(dragEvent("drop", dtB, 0));

    expect(onChangeB).not.toHaveBeenCalled();
    expect(viewB.state.doc.toString()).toBe("ONE\nTWO\nTHREE");
    expect(onChangeA).not.toHaveBeenCalled();
    expect(viewA.state.doc.toString()).toBe(FIVE);
  });
});
