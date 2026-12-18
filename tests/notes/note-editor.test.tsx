// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import NoteEditor, {
  noteExtensions,
} from "../../src/components/notes/NoteEditor";

afterEach(cleanup);

function editorView(): EditorView {
  const content = screen.getByLabelText("Markdown editor");
  const view = EditorView.findFromDOM(content as HTMLElement);
  expect(view).toBeTruthy();
  return view as EditorView;
}

describe("NoteEditor (CodeMirror shell)", () => {
  test("emits onChange with the BOM and CRLF preserved exactly", async () => {
    const onChange = vi.fn();
    render(<NoteEditor value={"\uFEFFa\r\nb"} onChange={onChange} />);
    const content = document.querySelector(".cm-content") as HTMLElement;
    expect(content).toBeTruthy();
    const user = userEvent.setup();
    await user.type(content, "z");
    expect(onChange).toHaveBeenCalled();
    // The full document text keeps the leading BOM and the \r\n separators.
    expect(onChange.mock.calls.at(-1)?.[0]).toBe("\uFEFFa\r\nbz");
  });

  test("keeps the Markdown editor label on the CM content element", () => {
    render(<NoteEditor value={"a"} onChange={() => {}} />);
    const content = screen.getByLabelText("Markdown editor");
    expect(content.classList.contains("cm-content")).toBe(true);
    expect(content.getAttribute("aria-label")).toBe("Markdown editor");
  });

  test("the labelled element quacks like the textarea it replaces", async () => {
    const onChange = vi.fn();
    render(<NoteEditor value={"alpha\nbeta\n"} onChange={onChange} />);
    const editor = screen.getByLabelText("Markdown editor") as unknown as {
      value: string;
    };
    expect(editor.value).toBe("alpha\nbeta\n");
    fireEvent.change(editor as unknown as HTMLElement, {
      target: { value: "replaced\n" },
    });
    expect(editor.value).toBe("replaced\n");
    expect(onChange).toHaveBeenLastCalledWith("replaced\n");
  });

  test("typing appends at the end like the textarea caret did", async () => {
    const onChange = vi.fn();
    render(<NoteEditor value={"alpha\n"} onChange={onChange} />);
    const editor = screen.getByLabelText("Markdown editor");
    const user = userEvent.setup();
    await user.type(editor, " D1");
    await user.type(editor, " D2");
    expect(onChange).toHaveBeenLastCalledWith("alpha\n D1 D2");
  });

  test("stays fully controlled: a new value replaces the document", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <NoteEditor value={"first"} onChange={onChange} />,
    );
    rerender(<NoteEditor value={"second"} onChange={onChange} />);
    const editor = screen.getByLabelText("Markdown editor") as unknown as {
      value: string;
    };
    expect(editor.value).toBe("second");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("readOnly keeps the document non-editable", () => {
    const onChange = vi.fn();
    render(<NoteEditor value={"locked"} onChange={onChange} readOnly />);
    const content = screen.getByLabelText("Markdown editor");
    expect(content.getAttribute("contenteditable")).toBe("false");
    // The legacy value mirror must not edit a read-only document either.
    fireEvent.change(content, { target: { value: "hacked" } });
    expect((content as unknown as { value: string }).value).toBe("locked");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("noteExtensions exports the composed extension set", () => {
    const extensions = noteExtensions();
    expect(Array.isArray(extensions)).toBe(true);
    expect(extensions.length).toBeGreaterThan(0);
  });
});

describe("line endings survive every transaction and undo", () => {
  test("mixed LF, CRLF and lone-CR separators are never normalized", () => {
    const onChange = vi.fn();
    const original = "\uFEFFa\r\n b\nc\rd";
    render(<NoteEditor value={original} onChange={onChange} />);
    const view = editorView();
    // A real CM transaction appending at the very end.
    view.dispatch({
      changes: { from: view.state.doc.length, insert: "z" },
      selection: { anchor: view.state.doc.length + 1 },
    });
    expect(onChange).toHaveBeenLastCalledWith("\uFEFFa\r\n b\nc\rdz");
  });

  test("deleting a newline then undoing restores the exact bytes", () => {
    const onChange = vi.fn();
    render(<NoteEditor value={"a\r\nb"} onChange={onChange} />);
    const view = editorView();
    // The document holds the exact chars "a", "\r", "\n", "b": delete the "\n".
    expect(view.state.doc.toString()).toBe("a\r\nb");
    view.dispatch({ changes: { from: 2, to: 3, insert: "" } });
    expect(onChange).toHaveBeenLastCalledWith("a\rb");
    expect(undo(view)).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith("a\r\nb");
    expect(view.state.doc.toString()).toBe("a\r\nb");
  });
});

describe("undo history is scoped to the note", () => {
  test("undo never resurrects text from before an authoritative value", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<NoteEditor value={"a"} onChange={onChange} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Markdown editor"), "x");
    expect(editorView().state.doc.toString()).toBe("ax");
    // The parent replaces the text (external edit, restore, note switch).
    rerender(<NoteEditor value={"external"} onChange={onChange} />);
    expect(editorView().state.doc.toString()).toBe("external");
    expect(undo(editorView())).toBe(false);
    expect(editorView().state.doc.toString()).toBe("external");
    // The authoritative replacement itself is not an editor change.
    expect(onChange).toHaveBeenLastCalledWith("ax");
  });

  test("switching notes resets undo: B never receives A's text", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <NoteEditor value={"A"} onChange={onChange} currentPath="notes/a.md" />,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Markdown editor"), "x");
    rerender(
      <NoteEditor value={"B"} onChange={onChange} currentPath="notes/b.md" />,
    );
    const view = editorView();
    expect(view.state.doc.toString()).toBe("B");
    expect(undo(view)).toBe(false);
    expect(view.state.doc.toString()).toBe("B");
  });
});

describe("input is left to CodeMirror on the native (trusted) path", () => {
  // jsdom cannot produce isTrusted events; the legacy test adapter claims
  // untrusted input only, and this switch turns even that off so the editor
  // behaves exactly as it does for real keystrokes.
  function withNativeInput(fn: () => void) {
    const g = globalThis as { __noteEditorNativeInput?: boolean };
    g.__noteEditorNativeInput = true;
    try {
      fn();
    } finally {
      delete g.__noteEditorNativeInput;
    }
  }

  test("a key never moves the caret and beforeinput is never intercepted", () => {
    withNativeInput(() => {
      const onChange = vi.fn();
      render(<NoteEditor value={"abc"} onChange={onChange} />);
      const content = screen.getByLabelText("Markdown editor");
      const view = editorView();
      // The user clicked at char 1 (CodeMirror owns the caret).
      view.dispatch({ selection: { anchor: 1 } });

      const keydown = new KeyboardEvent("keydown", {
        key: "z",
        bubbles: true,
        cancelable: true,
      });
      content.dispatchEvent(keydown);
      expect(view.state.selection.main.head).toBe(1);
      expect(keydown.defaultPrevented).toBe(false);

      const beforeInput = new InputEvent("beforeinput", {
        inputType: "insertText",
        data: "z",
        bubbles: true,
        cancelable: true,
      });
      const proceeded = content.dispatchEvent(beforeInput);
      expect(proceeded).toBe(true);
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  test("Tab is not claimed by the keymap and keeps moving focus", () => {
    withNativeInput(() => {
      render(<NoteEditor value={"abc"} onChange={() => {}} />);
      const content = screen.getByLabelText("Markdown editor");
      const tab = new KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
      });
      content.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(false);
    });
  });
});

describe("emissions distinguish editor changes from prop syncs", () => {
  test("two rapid edits both emit; the prop echo resolves to the final text", () => {
    const onChange = vi.fn();
    const { rerender } = render(<NoteEditor value={"a"} onChange={onChange} />);
    const view = editorView();
    // Two transactions before any React echo: a -> ab -> a.
    view.dispatch({
      changes: { from: 1, insert: "b" },
      selection: { anchor: 2 },
    });
    view.dispatch({
      changes: { from: 1, to: 2, insert: "" },
      selection: { anchor: 1 },
    });
    expect(onChange.mock.calls.map((call) => call[0])).toEqual(["ab", "a"]);
    expect(view.state.doc.toString()).toBe("a");

    // The parent echoes the final text: no document change, no emission.
    rerender(<NoteEditor value={"a"} onChange={onChange} />);
    expect(editorView().state.doc.toString()).toBe("a");
    expect(onChange.mock.calls.map((call) => call[0])).toEqual(["ab", "a"]);

    // An external value replaces the document without emitting.
    rerender(<NoteEditor value={"external"} onChange={onChange} />);
    expect(editorView().state.doc.toString()).toBe("external");
    expect(onChange.mock.calls.map((call) => call[0])).toEqual(["ab", "a"]);
  });
});
