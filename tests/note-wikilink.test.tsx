// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { EditorSelection, EditorState } from "@codemirror/state";
import { CompletionContext, type CompletionSource } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { insertLink, wikilinkSource } from "../src/components/notes/wikilinkComplete";
import {
  noteDecorationContext,
  type NoteDecorationConfig,
} from "../src/components/notes/decorations";
import NoteEditor from "../src/components/notes/NoteEditor";
import NotePreview, { resolveObsidianNotePath } from "../src/components/NotePreview";

/* ------------------------------------------------------------------ *
 * Fake `src/api` for the XWorkspace create-on-link flow (same pattern
 * as tests/history-wiring.test.tsx): the module-level `api` is what the
 * Notes surface talks to.
 * ------------------------------------------------------------------ */
const h = vi.hoisted(() => ({
  noteContents: {} as Record<string, string>,
  createCalls: [] as { path: string; content: string }[],
}));

vi.mock("../src/api", () => {
  const encoder = new TextEncoder();
  const readNote = async (path: string) => ({
    path,
    content: h.noteContents[path] ?? "",
    revision: `rev-${path}`,
  });
  const api = {
    entries: async () =>
      Object.keys(h.noteContents).map((path) => ({ path, kind: "file" as const })),
    trashList: async () => [],
    workspace: async () => ({
      id: "x-canonical",
      name: "Studio",
      root: "/workspace",
      excludes: [],
      dailyPattern: "Daily/YYYY-MM-DD.md",
    }),
    linkSettings: async () => ({
      workspaceId: "x-canonical",
      useMarkdownLinks: false,
      newLinkFormat: "shortest" as const,
      source: "obsidian" as const,
      detail: "Read from the workspace .obsidian/app.json settings.",
    }),
    filesPage: async () => ({ files: [], nextCursor: null, warnings: [] }),
    note: readNote,
    noteMetadata: async (path: string) => ({
      path,
      size: encoder.encode(h.noteContents[path] ?? "").length,
      revision: `rev-${path}`,
      revisionDeferred: false,
      mediaType: "text/markdown" as const,
    }),
    noteBounded: async (path: string) => readNote(path),
    create: async (path: string, content = "") => {
      h.createCalls.push({ path, content });
      h.noteContents[path] = content;
      return { path, content, revision: `rev-${path}` };
    },
    save: async (note: { path: string }, content: string) => {
      h.noteContents[note.path] = content;
      return { path: note.path, content, revision: `rev-${note.path}` };
    },
    getBacklinks: async () => ({ linked: [], unlinked: [] }),
  };
  return { api, isDemo: false };
});

import { XWorkspace } from "../src/components/XWorkspace";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  for (const key of Object.keys(h.noteContents)) delete h.noteContents[key];
  h.createCalls.length = 0;
});

/**
 * Fixture: `Plan` is a duplicated basename (so its name is shown
 * path-qualified), `Beta` lives at `Notes/Alpha/Beta.md` (so the query `al`
 * fuzzy-matches its path while its basename stays the label).
 */
const NOTES = [
  "Alpha.md",
  "Alpha/Plan.md",
  "Other/Plan.md",
  "Notes/Alpha/Beta.md",
];

const SETTINGS = {
  workspaceId: "x-canonical",
  useMarkdownLinks: false,
  newLinkFormat: "shortest" as const,
  source: "obsidian" as const,
  detail: "",
};

function completionState(
  doc: string,
  head: number,
  config: Partial<NoteDecorationConfig> = {},
): EditorState {
  return EditorState.create({
    doc,
    selection: EditorSelection.cursor(head),
    extensions: [
      noteDecorationContext.of({
        linkSettings: null,
        notes: NOTES,
        currentPath: "Daily/Today.md",
        ...config,
      }),
    ],
  });
}

describe("wikilinkSource (CM6 autocompletion after [[)", () => {
  test('the source returns Alpha, Alpha/Plan, Beta for query "al"', () => {
    const state = completionState("[[al", 4);
    const result = wikilinkSource(new CompletionContext(state, 4, false));
    expect(result).toBeTruthy();
    expect(result!.options.map((option) => option.label)).toEqual([
      "Alpha",
      "Alpha/Plan",
      "Beta",
    ]);
    // Completes the text after the `[[` trigger.
    expect(result!.from).toBe(2);
  });

  test("fuzzy matches on the basename and shows the relative path when the basename is duplicated", () => {
    // Query "plan" matches the duplicated basename `Plan`; both notes are
    // shown path-qualified so they can be told apart.
    const state = completionState("[[plan", 6);
    const result = wikilinkSource(new CompletionContext(state, 6, false));
    expect(result!.options.map((option) => option.label)).toEqual([
      "Alpha/Plan",
      "Other/Plan",
    ]);
    // A unique basename is shown bare, with the path as detail.
    const beta = wikilinkSource(
      new CompletionContext(completionState("[[bet", 5), 5, false),
    );
    expect(beta!.options.map((option) => option.label)).toEqual(["Beta"]);
    expect(beta!.options[0].detail).toBe("Notes/Alpha/Beta");
  });

  test("returns nothing outside a [[ trigger or for a completed [[link]]", () => {
    expect(
      wikilinkSource(new CompletionContext(completionState("al", 2), 2, false)),
    ).toBeNull();
    expect(
      wikilinkSource(new CompletionContext(completionState("[[al]]", 6), 6, false)),
    ).toBeNull();
    expect(
      wikilinkSource(new CompletionContext(completionState("See [[", 6), 6, false)),
    ).toBeTruthy();
  });

  test("picking an option applies a full link on pick (wikilink form)", () => {
    const state = completionState("[[al", 4, { linkSettings: SETTINGS });
    const result = wikilinkSource(new CompletionContext(state, 4, false))!;
    const picked = result.options.find((o) => o.label === "Alpha/Plan")!;
    const view = new EditorView({ state, parent: document.body });
    (picked.apply as (v: EditorView, c: unknown, f: number, t: number) => void)(
      view,
      picked,
      result.from,
      4,
    );
    // The typed `[[al` is replaced by the complete link — never doubled.
    expect(view.state.doc.toString()).toBe("[[Alpha/Plan]]");
    view.destroy();
  });

  test("picking with markdown-link settings replaces the wikilink trigger and eats an auto-closed ]]", () => {
    const settings = { ...SETTINGS, useMarkdownLinks: true };
    const state = completionState("[[al]]", 4, { linkSettings: settings });
    const result = wikilinkSource(new CompletionContext(state, 4, false))!;
    const picked = result.options.find((o) => o.label === "Alpha/Plan")!;
    const view = new EditorView({ state, parent: document.body });
    (picked.apply as (v: EditorView, c: unknown, f: number, t: number) => void)(
      view,
      picked,
      result.from,
      4,
    );
    expect(view.state.doc.toString()).toBe("[Plan](Alpha/Plan.md)");
    view.destroy();
  });
});

describe("insertLink (linkFor producer rules)", () => {
  test('insertLink("Plan", { useMarkdownLinks: false, newLinkFormat: "shortest" }) is [[Plan]]', () => {
    expect(
      insertLink("Plan", { useMarkdownLinks: false, newLinkFormat: "shortest" }),
    ).toBe("[[Plan]]");
  });

  test("with useMarkdownLinks it is [Plan](Alpha/Plan.md) — path-qualified when basename duplicated", () => {
    expect(
      insertLink("Plan", { useMarkdownLinks: true, newLinkFormat: "shortest" }, NOTES),
    ).toBe("[Plan](Alpha/Plan.md)");
    // The completion passes the path-qualified name directly; same output.
    expect(
      insertLink("Alpha/Plan", { useMarkdownLinks: true, newLinkFormat: "shortest" }),
    ).toBe("[Plan](Alpha/Plan.md)");
  });

  test("shortest-unique text follows the linkFor rules", () => {
    expect(
      insertLink("Notes/Alpha/Beta", {
        useMarkdownLinks: false,
        newLinkFormat: "shortest",
      }, NOTES),
    ).toBe("[[Beta]]");
    expect(
      insertLink("Alpha/Plan", {
        useMarkdownLinks: false,
        newLinkFormat: "absolute",
      }),
    ).toBe("[[Alpha/Plan]]");
  });
});

describe("NotePreview unresolved wikilink → create prompt", () => {
  test('clicking an unresolved wikilink asks "Create note?" and triggers the create flow with the typed name', () => {
    const onCreateNote = vi.fn();
    const { container } = render(
      <NotePreview
        content={"See [[Foo]] and [[Alpha/Plan|the plan]]."}
        onCreateNote={onCreateNote}
      />,
    );
    const unresolved = container.querySelectorAll(
      '[data-unresolved="true"][data-wikilink-target]',
    );
    expect(unresolved.length).toBe(2);
    expect(unresolved[0].getAttribute("title")).toBe(
      "Unresolved note: Foo — Create note?",
    );
    fireEvent.click(unresolved[0]);
    expect(onCreateNote).toHaveBeenCalledWith("Foo");
    // The typed target is handed over, never the alias.
    fireEvent.click(unresolved[1]);
    expect(onCreateNote).toHaveBeenCalledWith("Alpha/Plan");
    expect(onCreateNote).toHaveBeenCalledTimes(2);
  });

  test("keyboard activation triggers the create flow too", () => {
    const onCreateNote = vi.fn();
    const { container } = render(
      <NotePreview content={"[[Foo]]"} onCreateNote={onCreateNote} />,
    );
    const unresolved = container.querySelector(
      '[data-unresolved="true"][data-wikilink-target]',
    ) as HTMLElement;
    expect(unresolved.getAttribute("role")).toBe("button");
    fireEvent.keyDown(unresolved, { key: "Enter" });
    expect(onCreateNote).toHaveBeenCalledWith("Foo");
  });

  test("resolved links open notes and never trigger the create flow", () => {
    const onCreateNote = vi.fn();
    const onOpenNote = vi.fn();
    const { container } = render(
      <NotePreview
        content={"[[Alpha]]"}
        currentPath="Daily/Today.md"
        onOpenNote={onOpenNote}
        onCreateNote={onCreateNote}
        resolveNotePath={(target) =>
          resolveObsidianNotePath(target, NOTES, "Daily/Today.md", SETTINGS)
        }
      />,
    );
    const link = container.querySelector("a[data-wikilink-path]") as HTMLElement;
    expect(link.getAttribute("data-wikilink-path")).toBe("Alpha.md");
    fireEvent.click(link);
    expect(onOpenNote).toHaveBeenCalledWith("Alpha.md");
    expect(onCreateNote).not.toHaveBeenCalled();
  });
});

describe("NoteEditor mounts the completion (and keeps T4's slash menu)", () => {
  function editorView(): EditorView {
    const content = screen.getByLabelText("Markdown editor");
    const view = EditorView.findFromDOM(content as HTMLElement);
    expect(view).toBeTruthy();
    return view as EditorView;
  }

  function type(view: EditorView, text: string) {
    const from = view.state.selection.main.head;
    view.dispatch({
      changes: { from, insert: text },
      selection: EditorSelection.cursor(from + text.length),
    });
  }

  test("noteExtensions exposes wikilinkSource as completion language data", () => {
    render(
      <NoteEditor
        value=""
        onChange={() => {}}
        noteNames={NOTES}
        linkSettings={SETTINGS}
      />,
    );
    const view = editorView();
    expect(
      view.state.languageDataAt<CompletionSource>(
        "autocomplete",
        view.state.selection.main.head,
      ),
    ).toContain(wikilinkSource);
  });

  test("typing `[[al` in the editor completes from the workspace note list", () => {
    render(
      <NoteEditor
        value=""
        onChange={() => {}}
        noteNames={NOTES}
        linkSettings={SETTINGS}
      />,
    );
    const view = editorView();
    type(view, "[[al");
    const result = wikilinkSource(
      new CompletionContext(view.state, view.state.selection.main.head, false),
    );
    expect(result!.options.map((option) => option.label)).toEqual([
      "Alpha",
      "Alpha/Plan",
      "Beta",
    ]);
  });

  test("the slash menu still opens and applies (keymap coexistence)", async () => {
    render(
      <NoteEditor
        value=""
        onChange={() => {}}
        noteNames={NOTES}
        linkSettings={SETTINGS}
      />,
    );
    const view = editorView();
    const content = screen.getByLabelText("Markdown editor");
    type(view, "/h2");
    await screen.findByRole("listbox", { name: "Slash commands" });
    fireEvent.keyDown(content, { key: "Enter" });
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(view.state.doc.toString()).toBe("## ");
  });
});

describe("XWorkspace create-on-link flow", () => {
  test("unresolved click opens the create-note form pre-filled, then navigates", async () => {
    h.noteContents["Bar.md"] = "See [[Foo]].";
    render(<XWorkspace reportDirty={() => {}} requestedPath="Bar.md" />);
    await screen.findByRole("heading", { level: 2, name: "Bar.md" });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const unresolved = await screen.findByTitle(/— Create note\?$/);
    expect(unresolved.getAttribute("data-wikilink-target")).toBe("Foo");
    fireEvent.click(unresolved);
    // The existing create-note form, pre-filled with the typed name.
    const input = screen.getByPlaceholderText(
      "Projects/note.md",
    ) as HTMLInputElement;
    expect(input.value).toBe("Foo.md");
    fireEvent.click(screen.getByRole("button", { name: "Create note" }));
    await waitFor(() => {
      expect(h.createCalls).toEqual([{ path: "Foo.md", content: "" }]);
    });
    // …then navigates to the created note.
    await screen.findByRole("heading", { level: 2, name: "Foo.md" });
    // The backlink already points back: the clicked `[[Foo]]` in the source
    // note resolves to the created note with no rewrite of the source text.
    expect(h.noteContents["Bar.md"]).toBe("See [[Foo]].");
    expect(
      resolveObsidianNotePath("Foo", ["Bar.md", "Foo.md"], "Bar.md", SETTINGS),
    ).toBe("Foo.md");
  });
});
