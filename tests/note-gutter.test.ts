// @vitest-environment jsdom
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import NoteEditor from "../src/components/notes/NoteEditor";
import {
  dropTargetField,
  moveLines,
  setDropTarget,
} from "../src/components/notes/gutter";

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
});

describe("gutter DOM (smoke)", () => {
  function mount(value: string, props: Record<string, unknown> = {}) {
    const onChange = vi.fn();
    render(createElement(NoteEditor, { value, onChange, ...props }));
    const content = document.querySelector(".cm-content") as HTMLElement;
    const view = EditorView.findFromDOM(content);
    expect(view).toBeTruthy();
    return { onChange, view: view as EditorView };
  }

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
