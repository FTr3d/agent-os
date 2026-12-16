// @vitest-environment jsdom
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Compartment, EditorSelection, EditorState } from "@codemirror/state";
import {
  CompletionContext,
  currentCompletions,
  setSelectedCompletion,
  startCompletion,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import NoteEditor, {
  noteExtensions,
} from "../../src/components/notes/NoteEditor";
import SlashMenu from "../../src/components/notes/SlashMenu";
import {
  SLASH_ITEMS,
  applySlash,
  applySlashPick,
  closeSlash,
  flatSlash,
  matchSlash,
  pickSlash,
  setSlashIndex,
  slashKeymap,
  slashMenu,
  slashMenuState,
  slashTriggerAt,
  type SLASH_ITEM,
} from "../../src/components/notes/slash";

afterEach(cleanup);

function item(name: string): SLASH_ITEM {
  const found = SLASH_ITEMS.find((entry) => entry.name === name);
  expect(found, `SLASH_ITEMS contains ${name}`).toBeTruthy();
  return found as SLASH_ITEM;
}

function editorView(): EditorView {
  const content = screen.getByLabelText("Markdown editor");
  const view = EditorView.findFromDOM(content as HTMLElement);
  expect(view).toBeTruthy();
  return view as EditorView;
}

/** Simulated typing: a caret-collapsed insert, exactly what input produces. */
function type(view: EditorView, text: string) {
  const from = view.state.selection.main.head;
  view.dispatch({
    changes: { from, insert: text },
    selection: EditorSelection.cursor(from + text.length),
  });
}

/** Editor state with a single caret, as the slash flow always has. */
function caretState(doc: string, head: number): EditorState {
  return EditorState.create({
    doc,
    selection: EditorSelection.cursor(head),
    extensions: [slashMenu],
  });
}

describe("slash matching (fuzzy, grouped)", () => {
  test('pickSlash("h2") returns the heading-2 item', () => {
    expect(pickSlash("h2")?.name).toBe("Heading 2");
  });

  test('pickSlash("call") returns the callout item', () => {
    expect(pickSlash("call")?.name).toBe("Callout");
  });

  test('pickSlash("zzz") returns null', () => {
    expect(pickSlash("zzz")).toBeNull();
  });

  test("an empty query picks nothing (the menu lists instead)", () => {
    expect(pickSlash("")).toBeNull();
  });

  test("the callout snippet is Obsidian syntax, never HTML", () => {
    const callout = item("Callout");
    expect(callout.snippet).toBe("> [!note] ");
    expect(callout.snippet).not.toContain("<");
  });

  test("SLASH_ITEMS covers the required minimum set", () => {
    for (const keyword of [
      "h1",
      "h2",
      "h3",
      "todo",
      "bullet",
      "callout",
      "divider",
      "code",
      "table",
      "quote",
      "link",
    ]) {
      const hit = SLASH_ITEMS.some((entry) => entry.keywords.includes(keyword));
      expect(hit, `an item advertises the keyword "${keyword}"`).toBe(true);
    }
  });

  test("matchSlash groups every item under Basic or Advanced", () => {
    const groups = matchSlash("");
    expect(groups.map((group) => group.group)).toEqual(["Basic", "Advanced"]);
    const seen = groups.flatMap((group) => group.items);
    expect(seen.map((entry) => entry.name).sort()).toEqual(
      SLASH_ITEMS.map((entry) => entry.name).sort(),
    );
    // Every item appears exactly once across the groups.
    expect(new Set(seen.map((entry) => entry.name)).size).toBe(
      SLASH_ITEMS.length,
    );
  });

  test("matching filters and keeps canonical order for equal scores", () => {
    const groups = matchSlash("h");
    const names = groups.flatMap((group) =>
      group.items.map((entry) => entry.name),
    );
    // The `h1/h2/h3` keywords tie, so canonical order decides the top.
    expect(names.slice(0, 3)).toEqual(["Heading 1", "Heading 2", "Heading 3"]);
    expect(matchSlash("zzz")).toEqual([]);
    expect(flatSlash("call").map((entry) => entry.name)).toEqual(["Callout"]);
  });
});

describe("slash trigger detection", () => {
  test("a slash on an empty line opens with an empty query", () => {
    expect(slashTriggerAt(caretState("/", 1))).toEqual({
      from: 0,
      to: 1,
      query: "",
    });
  });

  test("a slash after whitespace opens with the typed query", () => {
    // "text /h2" — '/' at offset 5, caret after "h2".
    expect(slashTriggerAt(caretState("text /h2", 8))).toEqual({
      from: 5,
      to: 8,
      query: "h2",
    });
  });

  test("a slash inside a word never opens (http://host, a/b)", () => {
    expect(slashTriggerAt(caretState("a/b", 3))).toBeNull();
    expect(slashTriggerAt(caretState("see http://x", 12))).toBeNull();
  });

  test("the trigger only reads text before the caret on its own line", () => {
    // "prev\n/c" with the caret after "c" (offset 7).
    expect(slashTriggerAt(caretState("prev\n/c", 7))).toEqual({
      from: 5,
      to: 7,
      query: "c",
    });
    expect(slashTriggerAt(caretState("prev\n/c", 4))).toBeNull();
    expect(slashTriggerAt(caretState("prev\n/c\n", 8))).toBeNull();
  });
});

describe("applySlash", () => {
  test("heading 2 on an empty doc produces `## ` with the cursor after it", () => {
    const state = caretState("", 0);
    const spec = applySlash(item("Heading 2"), state);
    const transaction = state.update(spec);
    expect(transaction.state.doc.toString()).toBe("## ");
    expect(transaction.state.selection.main.head).toBe(3);
  });

  test("it replaces the typed `/query` trigger with the snippet", () => {
    const state = caretState("/h2", 3);
    const transaction = state.update(applySlash(item("Heading 2"), state));
    expect(transaction.state.doc.toString()).toBe("## ");
    expect(transaction.state.selection.main.head).toBe(3);
  });

  test("a mid-document trigger is replaced without touching the line before it", () => {
    const state = caretState("prev\n/call", 10);
    const transaction = state.update(applySlash(item("Callout"), state));
    expect(transaction.state.doc.toString()).toBe("prev\n> [!note] ");
    expect(transaction.state.selection.main.head).toBe(15);
  });

  test("snippets with interior cursorOffset park the caret inside", () => {
    const code = item("Code block");
    const state = caretState("/code", 5);
    const transaction = state.update(applySlash(code, state));
    expect(transaction.state.doc.toString()).toBe("```\n\n```");
    // Cursor between the fences: after the opening "```" and its newline.
    expect(transaction.state.doc.sliceString(0, 3)).toBe("```");
    expect(transaction.state.selection.main.head).toBe(code.cursorOffset);
  });

  test("every snippet is markdown text only (no HTML tags)", () => {
    for (const entry of SLASH_ITEMS) {
      expect(entry.snippet, entry.name).not.toMatch(/<[a-zA-Z/!]/);
    }
  });
});

describe("slash menu editor state", () => {
  test("typing `/` opens the menu; the query tracks the caret", () => {
    let state = caretState("", 0);
    state = state.update({
      changes: { from: 0, insert: "/" },
      selection: EditorSelection.cursor(1),
    }).state;
    expect(state.field(slashMenuState)).toEqual({
      query: "",
      index: 0,
      from: 0,
    });

    state = state.update({
      changes: { from: 1, insert: "h2" },
      selection: EditorSelection.cursor(3),
    }).state;
    expect(state.field(slashMenuState)).toEqual({
      query: "h2",
      index: 0,
      from: 0,
    });
  });

  test("removing the trigger or matching nothing closes the menu", () => {
    const open = caretState("/h2", 3).update({
      changes: { from: 3, insert: "z" },
      selection: EditorSelection.cursor(4),
    }).state;
    // "/h2z" matches nothing.
    expect(open.field(slashMenuState)).toBeNull();

    const closed = caretState("/h2", 3).update({
      changes: { from: 2, to: 3, insert: "" },
      selection: EditorSelection.cursor(2),
    }).state;
    expect(closed.field(slashMenuState)).toEqual({
      query: "h",
      index: 0,
      from: 0,
    });
  });

  test("setSlashIndex moves the highlight and closeSlash dismisses", () => {
    // The menu only ever exists as the result of an update (typing) — it is
    // never created open, so a state replacement can never inherit one.
    let state = caretState("", 0);
    state = state.update({
      changes: { from: 0, insert: "/" },
      selection: EditorSelection.cursor(1),
    }).state;
    expect(state.field(slashMenuState)).not.toBeNull();
    const moved = state.update({ effects: setSlashIndex.of(2) }).state;
    expect(moved.field(slashMenuState)?.index).toBe(2);
    // Out-of-range indices clamp to the last item.
    const clamped = state.update({ effects: setSlashIndex.of(999) }).state;
    expect(clamped.field(slashMenuState)?.index).toBe(flatSlash("").length - 1);
    const dismissed = state.update({ effects: closeSlash.of(null) }).state;
    expect(dismissed.field(slashMenuState)).toBeNull();
  });

  test("a read-only editor never opens the menu", () => {
    const state = EditorState.create({
      doc: "/h2",
      selection: EditorSelection.cursor(3),
      extensions: [slashMenu, EditorState.readOnly.of(true)],
    });
    expect(state.field(slashMenuState)).toBeNull();
  });
});

describe("SlashMenu overlay", () => {
  const groups = matchSlash("");

  test("renders Basic/Advanced groups and marks the active option", () => {
    render(
      createElement(SlashMenu, {
        groups,
        index: 0,
        position: { left: 12, top: 34 },
        onPick: () => {},
      }),
    );
    const listbox = screen.getByRole("listbox", { name: "Slash commands" });
    expect(listbox).toBeTruthy();
    expect(screen.getByText("Basic")).toBeTruthy();
    expect(screen.getByText("Advanced")).toBeTruthy();
    const options = screen.getAllByRole("option");
    expect(options.length).toBe(SLASH_ITEMS.length);
    expect(options[0].getAttribute("aria-selected")).toBe("true");
    expect(options[1].getAttribute("aria-selected")).toBe("false");
    expect(options[0].id).toBe("slash-option-0");
    // Absolutely positioned at the given caret coordinates.
    const style = (listbox as HTMLElement).style;
    expect(style.left).toBe("12px");
    expect(style.top).toBe("34px");
  });

  test("options never take keyboard focus; clicks pick an item", () => {
    const onPick = vi.fn();
    render(
      createElement(SlashMenu, {
        groups,
        index: 0,
        position: { left: 0, top: 0 },
        onPick,
      }),
    );
    const options = screen.getAllByRole("option");
    // Keyboard navigation runs through the editor keymap, so options must not
    // enter the tab order (listbox pattern).
    for (const option of options) {
      expect(option.getAttribute("tabindex")).toBe("-1");
    }
    fireEvent.click(options[1]);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0][0]).toBe(groups[0].items[1]);
  });
});

describe("NoteEditor mounts the slash menu at the caret", () => {
  test("typing `/h2` opens the menu; Enter applies the snippet", async () => {
    const onChange = vi.fn();
    render(createElement(NoteEditor, { value: "", onChange }));
    const view = editorView();
    const content = screen.getByLabelText("Markdown editor");

    type(view, "/h2");
    const listbox = await screen.findByRole("listbox", {
      name: "Slash commands",
    });
    expect(listbox).toBeTruthy();
    await waitFor(() => {
      expect(
        screen
          .getByRole("option", { name: "Heading 2" })
          ?.getAttribute("aria-selected"),
      ).toBe("true");
    });
    // The editor carries the active descendant for screen readers.
    expect(content.getAttribute("aria-activedescendant")).toBe(
      "slash-option-0",
    );

    fireEvent.keyDown(content, { key: "Enter" });
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(view.state.doc.toString()).toBe("## ");
    expect(view.state.selection.main.head).toBe(3);
    expect(onChange).toHaveBeenLastCalledWith("## ");
  });

  test("arrow keys navigate the menu before Enter applies", async () => {
    const onChange = vi.fn();
    render(createElement(NoteEditor, { value: "", onChange }));
    const view = editorView();
    const content = screen.getByLabelText("Markdown editor");

    type(view, "/h");
    await screen.findByRole("listbox", { name: "Slash commands" });
    // Query "h" lists Heading 1..3; start on Heading 1.
    fireEvent.keyDown(content, { key: "ArrowDown" });
    await waitFor(() => {
      expect(
        screen
          .getByRole("option", { name: "Heading 2" })
          ?.getAttribute("aria-selected"),
      ).toBe("true");
    });
    fireEvent.keyDown(content, { key: "ArrowUp" });
    await waitFor(() => {
      expect(
        screen
          .getByRole("option", { name: "Heading 1" })
          ?.getAttribute("aria-selected"),
      ).toBe("true");
    });
    fireEvent.keyDown(content, { key: "Enter" });
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(view.state.doc.toString()).toBe("# ");
    expect(onChange).toHaveBeenLastCalledWith("# ");
  });

  test("Escape closes the menu and leaves the typed text", async () => {
    render(createElement(NoteEditor, { value: "", onChange: () => {} }));
    const view = editorView();
    const content = screen.getByLabelText("Markdown editor");

    type(view, "/h2");
    await screen.findByRole("listbox", { name: "Slash commands" });
    fireEvent.keyDown(content, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(view.state.doc.toString()).toBe("/h2");
  });

  test("the menu only opens after whitespace, and closes on outside focus", async () => {
    render(createElement(NoteEditor, { value: "", onChange: () => {} }));
    const view = editorView();

    type(view, "a/b");
    expect(screen.queryByRole("listbox")).toBeNull();

    type(view, " /h2");
    await screen.findByRole("listbox", { name: "Slash commands" });

    fireEvent.focusIn(document.body);
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
  });
});

describe("fix round 1 regressions", () => {
  /** A completion source that answers everywhere, with top boost. */
  const injected: CompletionSource = (context: CompletionContext) => ({
    from: context.pos,
    options: [{ label: "zz-injected", boost: 99 }],
  });

  function completionView(): EditorView {
    return new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: "",
        extensions: [
          ...noteExtensions(),
          EditorState.languageData.of(() => [{ autocomplete: injected }]),
        ],
      }),
    });
  }

  /**
   * Open the injected completion and bring it to a genuinely accept-ready
   * state: an option selected, past the `interactionDelay` guard — so Enter
   * would be accepted if the completion keymap gets to claim it first.
   */
  async function completionReady(view: EditorView) {
    startCompletion(view);
    await waitFor(() => {
      expect(currentCompletions(view.state).length).toBeGreaterThan(0);
    });
    view.dispatch({ effects: setSelectedCompletion(0) });
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  test("authoritative value replacement while the menu is open closes it", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      createElement(NoteEditor, { value: "", onChange }),
    );
    const view = editorView();
    type(view, "/h2");
    await screen.findByRole("listbox", { name: "Slash commands" });

    // Controlled-value replacement (note switch / external sync): the menu
    // must die with the document it was opened against.
    rerender(createElement(NoteEditor, { value: "fresh note", onChange }));
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(view.state.doc.toString()).toBe("fresh note");
    // A pick from a stale overlay is inert: no live menu in the current
    // editor state, no injection into the replacement document.
    expect(applySlashPick(view, pickSlash("h2") as SLASH_ITEM)).toBe(false);
    expect(view.state.doc.toString()).toBe("fresh note");
  });

  test("toggling read-only closes an open menu and defers the keymap", () => {
    const readOnlyCompartment = new Compartment();
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: "",
        selection: EditorSelection.cursor(0),
        extensions: [slashMenu, readOnlyCompartment.of([])],
      }),
    });
    try {
      type(view, "/h2");
      expect(view.state.field(slashMenuState, false)).not.toBeNull();
      // Read-only arrives as a compartment reconfiguration: no document or
      // selection change, but the menu must drop all the same.
      view.dispatch({
        effects: readOnlyCompartment.reconfigure(EditorState.readOnly.of(true)),
      });
      expect(view.state.field(slashMenuState, false)).toBeNull();
      // No slash handler claims navigation in read-only mode.
      for (const binding of slashKeymap) {
        expect(binding.run?.(view)).toBe(false);
      }
    } finally {
      view.destroy();
    }
  });

  test("switching NoteEditor to read-only dismisses the menu", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      createElement(NoteEditor, { value: "", onChange }),
    );
    const view = editorView();
    type(view, "/h2");
    await screen.findByRole("listbox", { name: "Slash commands" });

    rerender(
      createElement(NoteEditor, { value: "", onChange, readOnly: true }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(view.state.field(slashMenuState, false)).toBeNull();
  });

  test("Enter belongs to the slash command while both menus are open", async () => {
    const view = completionView();
    try {
      type(view, "/h2");
      expect(view.state.field(slashMenuState, false)).not.toBeNull();
      await completionReady(view);
      fireEvent.keyDown(view.contentDOM, { key: "Enter" });
      expect(view.state.doc.toString()).toBe("## ");
    } finally {
      view.destroy();
    }
  });

  test("Enter still accepts a completion while the slash menu is closed", async () => {
    const view = completionView();
    try {
      type(view, "[[");
      expect(view.state.field(slashMenuState, false)).toBeNull();
      await completionReady(view);
      fireEvent.keyDown(view.contentDOM, { key: "Enter" });
      expect(view.state.doc.toString()).toBe("[[zz-injected");
    } finally {
      view.destroy();
    }
  });

  test("editor scroll re-anchors the overlay instead of detaching it", async () => {
    render(createElement(NoteEditor, { value: "", onChange: () => {} }));
    const view = editorView();
    type(view, "/h2");
    const listbox = await screen.findByRole("listbox", {
      name: "Slash commands",
    });
    fireEvent.scroll(view.scrollDOM);
    // Still anchored to the same menu (repositioned, not orphaned).
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBe(listbox);
    });
    fireEvent.keyDown(screen.getByLabelText("Markdown editor"), {
      key: "Enter",
    });
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(view.state.doc.toString()).toBe("## ");
  });
});
