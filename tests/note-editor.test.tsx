// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import NoteEditor, { noteExtensions } from "../src/components/notes/NoteEditor";

afterEach(cleanup);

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
    render(<NoteEditor value={"locked"} onChange={() => {}} readOnly />);
    const content = screen.getByLabelText("Markdown editor");
    expect(content.getAttribute("contenteditable")).toBe("false");
  });

  test("noteExtensions exports the composed extension set", () => {
    const extensions = noteExtensions();
    expect(Array.isArray(extensions)).toBe(true);
    expect(extensions.length).toBeGreaterThan(0);
  });
});
