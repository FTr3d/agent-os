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
import userEvent from "@testing-library/user-event";
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import {
  CompletionContext,
  acceptCompletion,
  currentCompletions,
  startCompletion,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import {
  deriveCreatePath,
  insertLink,
  wikilinkSource,
} from "../../src/components/notes/wikilinkComplete";
import {
  noteDecorationContext,
  type NoteDecorationConfig,
} from "../../src/components/notes/decorations";
import NoteEditor from "../../src/components/notes/NoteEditor";
import NotePreview, {
  resolveObsidianNotePath,
} from "../../src/components/notes/NotePreview";
import { buildBacklinkIndex, rewriteLinks } from "../../shared/notes/links";

/* ------------------------------------------------------------------ *
 * Fake `src/client/api` for the XWorkspace create-on-link flow (same pattern
 * as tests/workspace/history-wiring.test.tsx): the module-level `api` is what the
 * Notes surface talks to.
 * ------------------------------------------------------------------ */
const h = vi.hoisted(() => ({
  noteContents: {} as Record<string, string>,
  createCalls: [] as { path: string; content: string }[],
  linkSettingsResult: null as null | {
    workspaceId: string;
    useMarkdownLinks: boolean;
    newLinkFormat: "shortest" | "relative" | "absolute";
    source: "obsidian" | "default";
    detail: string;
  },
}));

vi.mock("../../src/client/api", () => {
  const encoder = new TextEncoder();
  const readNote = async (path: string) => ({
    path,
    content: h.noteContents[path] ?? "",
    revision: `rev-${path}`,
  });
  const api = {
    entries: async () =>
      Object.keys(h.noteContents).map((path) => ({
        path,
        kind: "file" as const,
      })),
    trashList: async () => [],
    workspace: async () => ({
      id: "x-canonical",
      name: "Studio",
      root: "/workspace",
      excludes: [],
      dailyPattern: "Daily/YYYY-MM-DD.md",
    }),
    linkSettings: async () =>
      h.linkSettingsResult ?? {
        workspaceId: "x-canonical",
        useMarkdownLinks: false,
        newLinkFormat: "shortest" as const,
        source: "obsidian" as const,
        detail: "Read from the workspace .obsidian/app.json settings.",
      },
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

import { XWorkspace } from "../../src/components/workspace/XWorkspace";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  for (const key of Object.keys(h.noteContents)) delete h.noteContents[key];
  h.createCalls.length = 0;
  h.linkSettingsResult = null;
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
        linkSettings: SETTINGS,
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
      wikilinkSource(
        new CompletionContext(completionState("[[al]]", 6), 6, false),
      ),
    ).toBeNull();
    expect(
      wikilinkSource(
        new CompletionContext(completionState("See [[", 6), 6, false),
      ),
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
      insertLink("Plan", {
        useMarkdownLinks: false,
        newLinkFormat: "shortest",
      }),
    ).toBe("[[Plan]]");
  });

  test("with useMarkdownLinks it is [Plan](Alpha/Plan.md) — path-qualified when basename duplicated", () => {
    expect(
      insertLink(
        "Plan",
        { useMarkdownLinks: true, newLinkFormat: "shortest" },
        NOTES,
      ),
    ).toBe("[Plan](Alpha/Plan.md)");
    // The completion passes the path-qualified name directly; same output.
    expect(
      insertLink("Alpha/Plan", {
        useMarkdownLinks: true,
        newLinkFormat: "shortest",
      }),
    ).toBe("[Plan](Alpha/Plan.md)");
  });

  test("shortest-unique text follows the linkFor rules", () => {
    expect(
      insertLink(
        "Notes/Alpha/Beta",
        {
          useMarkdownLinks: false,
          newLinkFormat: "shortest",
        },
        NOTES,
      ),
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
    const link = container.querySelector(
      "a[data-wikilink-path]",
    ) as HTMLElement;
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
      expect(
        screen.queryByRole("listbox", { name: "Slash commands" }),
      ).toBeNull();
    });
    expect(view.state.doc.toString()).toBe("## ");
  });

  test("with both menus open, Enter picks the slash command (T4 key ownership)", async () => {
    // `[[ /h` opens the slash menu (query "h") and keeps the wikilink
    // completion active (query " /h" subsequence-matches "A /Heading").
    render(
      <NoteEditor
        value=""
        onChange={() => {}}
        noteNames={["A /Heading.md"]}
        linkSettings={SETTINGS}
      />,
    );
    const view = editorView();
    const content = screen.getByLabelText("Markdown editor");
    type(view, "[[ /h");
    await screen.findByRole("listbox", { name: "Slash commands" });
    startCompletion(view);
    await waitFor(() => {
      expect(currentCompletions(view.state).map((c) => c.label)).toContain(
        "Heading",
      );
    });
    fireEvent.keyDown(content, { key: "Enter" });
    await waitFor(() => {
      expect(
        screen.queryByRole("listbox", { name: "Slash commands" }),
      ).toBeNull();
    });
    // The slash command won; the completion did not insert its link.
    expect(view.state.doc.toString()).toBe("[[ # ");
  });
});

/**
 * Radix opens a DropdownMenu on pointer events, which a bare `fireEvent.click`
 * never dispatches. userEvent drives the real sequence, so the menu mounts.
 */
async function openNoteActions(name: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Note actions" }));
  return screen.findByRole("menuitem", { name });
}

describe("XWorkspace create-on-link flow", () => {
  test("unresolved click opens the create-note form pre-filled, then navigates", async () => {
    h.noteContents["Bar.md"] = "See [[Foo]].";
    render(<XWorkspace requestedPath="Bar.md" />);
    await screen.findByRole("heading", { level: 2, name: "Bar.md" });
    fireEvent.click(await openNoteActions("Preview"));
    const unresolved = await screen.findByTitle(/— Create note\?$/);
    expect(unresolved.getAttribute("data-wikilink-target")).toBe("Foo");
    fireEvent.click(unresolved);
    // The existing create-note form, pre-filled with the typed name.
    const input = screen.getByPlaceholderText(
      "Inbox/note.md",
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

  test("relative-format creation lands where the source link points, and ../ stays contained", async () => {
    const RELATIVE = {
      ...SETTINGS,
      newLinkFormat: "relative" as const,
    };
    h.noteContents["Folder/Bar.md"] = "See [[Foo]].";
    h.linkSettingsResult = RELATIVE;
    render(<XWorkspace requestedPath="Folder/Bar.md" />);
    await screen.findByRole("heading", { level: 2, name: "Folder/Bar.md" });
    fireEvent.click(await openNoteActions("Preview"));
    const unresolved = await screen.findByTitle(/— Create note\?$/);
    fireEvent.click(unresolved);
    // Under `relative` settings `[[Foo]]` from Folder/Bar.md means
    // Folder/Foo.md — creating Foo.md at the root would leave it unresolved.
    const input = screen.getByPlaceholderText(
      "Inbox/note.md",
    ) as HTMLInputElement;
    expect(input.value).toBe("Folder/Foo.md");
    fireEvent.click(screen.getByRole("button", { name: "Create note" }));
    await waitFor(() => {
      expect(h.createCalls).toEqual([{ path: "Folder/Foo.md", content: "" }]);
    });
    await screen.findByRole("heading", { level: 2, name: "Folder/Foo.md" });
    // The original link resolves after creation; the source is untouched.
    expect(h.noteContents["Folder/Bar.md"]).toBe("See [[Foo]].");
    expect(
      resolveObsidianNotePath(
        "Foo",
        ["Folder/Bar.md", "Folder/Foo.md"],
        "Folder/Bar.md",
        RELATIVE,
      ),
    ).toBe("Folder/Foo.md");
  });

  test("an explicit ../ target creates at the contained path", async () => {
    h.noteContents["Folder/Bar.md"] = "See [[../Up]].";
    render(<XWorkspace requestedPath="Folder/Bar.md" />);
    await screen.findByRole("heading", { level: 2, name: "Folder/Bar.md" });
    fireEvent.click(await openNoteActions("Preview"));
    const unresolved = await screen.findByTitle(/— Create note\?$/);
    expect(unresolved.getAttribute("data-wikilink-target")).toBe("../Up");
    fireEvent.click(unresolved);
    const input = screen.getByPlaceholderText(
      "Inbox/note.md",
    ) as HTMLInputElement;
    expect(input.value).toBe("Up.md");
  });
});

describe("root-level duplicate selection stays the picked note", () => {
  const DUP = ["Folder/Plan.md", "Plan.md"];

  /** Run a source pick through the real `apply` and return the document. */
  function pickLabel(
    notes: string[],
    label: string,
    settings: typeof SETTINGS,
  ): string {
    const state = completionState("[[pl", 4, { linkSettings: settings, notes });
    const result = wikilinkSource(new CompletionContext(state, 4, false))!;
    const picked = result.options.find((option) => option.label === label);
    expect(picked, `option labelled ${label}`).toBeTruthy();
    const view = new EditorView({ state, parent: document.body });
    (
      picked!.apply as (v: EditorView, c: unknown, f: number, t: number) => void
    )(view, picked, result.from, 4);
    const text = view.state.doc.toString();
    view.destroy();
    return text;
  }

  test("picking the completion labelled `Plan` inserts the root note in both orderings", () => {
    // Regression: the selection's concrete path must survive — never
    // re-derived from the (duplicated) basename, never first-listed-wins.
    expect(pickLabel(["Folder/Plan.md", "Plan.md"], "Plan", SETTINGS)).toBe(
      "[[/Plan]]",
    );
    expect(pickLabel(["Plan.md", "Folder/Plan.md"], "Plan", SETTINGS)).toBe(
      "[[/Plan]]",
    );
  });

  test("picking the folder note inserts that note in both orderings", () => {
    expect(
      pickLabel(["Folder/Plan.md", "Plan.md"], "Folder/Plan", SETTINGS),
    ).toBe("[[Folder/Plan]]");
    expect(
      pickLabel(["Plan.md", "Folder/Plan.md"], "Folder/Plan", SETTINGS),
    ).toBe("[[Folder/Plan]]");
  });

  test("markdown links qualify the root duplicate the same way", () => {
    expect(
      pickLabel(DUP, "Plan", { ...SETTINGS, useMarkdownLinks: true }),
    ).toBe("[Plan](/Plan.md)");
    expect(
      pickLabel(DUP, "Folder/Plan", { ...SETTINGS, useMarkdownLinks: true }),
    ).toBe("[Plan](Folder/Plan.md)");
  });

  test("insertLink uses the concrete path as given and qualifies root duplicates", () => {
    const shortest = {
      useMarkdownLinks: false,
      newLinkFormat: "shortest" as const,
    };
    expect(insertLink("Plan", shortest, ["Folder/Plan.md", "Plan.md"])).toBe(
      "[[/Plan]]",
    );
    expect(insertLink("Plan", shortest, ["Plan.md", "Folder/Plan.md"])).toBe(
      "[[/Plan]]",
    );
    expect(insertLink("Folder/Plan", shortest, DUP)).toBe("[[Folder/Plan]]");
  });
});

describe("unknown settings and escaped triggers", () => {
  test("unknown link settings disable insertion entirely", () => {
    const state = completionState("[[al", 4, { linkSettings: null });
    expect(wikilinkSource(new CompletionContext(state, 4, false))).toBeNull();
    // …and the producer emits nothing rather than guessing a format.
    expect(insertLink("Alpha/Plan", null)).toBe("");
    expect(
      insertLink("Alpha/Plan", {
        useMarkdownLinks: false,
        newLinkFormat: "shortest",
      }),
    ).toBe("[[Alpha/Plan]]");
  });

  test("an escaped \\[[ never triggers; an escaped escape still does", () => {
    const escaped = completionState("\\[[al", 5, { linkSettings: SETTINGS });
    expect(wikilinkSource(new CompletionContext(escaped, 5, false))).toBeNull();
    const even = completionState("\\\\[[al", 6, { linkSettings: SETTINGS });
    expect(
      wikilinkSource(new CompletionContext(even, 6, false))?.options.map(
        (option) => option.label,
      ),
    ).toEqual(["Alpha", "Alpha/Plan", "Beta"]);
  });
});

describe("deriveCreatePath (create-on-link destinations)", () => {
  const RELATIVE = {
    useMarkdownLinks: false,
    newLinkFormat: "relative" as const,
  };
  const SHORTEST = {
    useMarkdownLinks: false,
    newLinkFormat: "shortest" as const,
  };

  test("relative settings create next to the source note", () => {
    expect(deriveCreatePath("Foo", "Folder/Bar.md", RELATIVE)).toBe(
      "Folder/Foo.md",
    );
    expect(deriveCreatePath("Sub/Foo.md", "Folder/Bar.md", RELATIVE)).toBe(
      "Folder/Sub/Foo.md",
    );
  });

  test("../ targets join against the source folder and never escape the workspace", () => {
    expect(deriveCreatePath("../Foo", "Folder/Bar.md", SHORTEST)).toBe(
      "Foo.md",
    );
    expect(deriveCreatePath("./Foo", "Folder/Bar.md", SHORTEST)).toBe(
      "Folder/Foo.md",
    );
    expect(deriveCreatePath("../../Foo", "Folder/Bar.md", SHORTEST)).toBeNull();
  });

  test("unqualified targets anchor at the vault root for shortest and absolute; / is explicit root", () => {
    expect(deriveCreatePath("Foo", "Folder/Bar.md", SHORTEST)).toBe("Foo.md");
    expect(
      deriveCreatePath("Foo", "Folder/Bar.md", {
        useMarkdownLinks: false,
        newLinkFormat: "absolute",
      }),
    ).toBe("Foo.md");
    expect(deriveCreatePath("/Sub/Foo", "Folder/Bar.md", SHORTEST)).toBe(
      "Sub/Foo.md",
    );
  });

  test("unknown settings derive nothing for unqualified targets", () => {
    expect(deriveCreatePath("Foo", "Folder/Bar.md", null)).toBeNull();
    // Explicit forms are settings-independent and still derive.
    expect(deriveCreatePath("/Foo", "Folder/Bar.md", null)).toBe("Foo.md");
    expect(deriveCreatePath("../Foo", "Folder/Bar.md", null)).toBe("Foo.md");
  });
});

describe("create-on-link: ambiguity is not absence", () => {
  test("an ambiguous typed target is refused; absence and explicit forms still derive", () => {
    const dup = ["A/Plan.md", "B/Plan.md"];
    // `[[Plan]]` already matches two notes — creating root Plan.md would
    // leave the link ambiguous, so nothing is derived.
    expect(deriveCreatePath("Plan", "Bar.md", SETTINGS, dup)).toBeNull();
    // Absence derives normally.
    expect(deriveCreatePath("Foo", "Bar.md", SETTINGS, dup)).toBe("Foo.md");
    // An explicit root target selects one note unambiguously.
    expect(deriveCreatePath("/Plan", "Bar.md", SETTINGS, dup)).toBe("Plan.md");
  });

  test("XWorkspace refuses an ambiguous create-on-link visibly and creates nothing", async () => {
    h.noteContents["A/Plan.md"] = "a\n";
    h.noteContents["B/Plan.md"] = "b\n";
    h.noteContents["Bar.md"] = "See [[Plan]].\n";
    render(<XWorkspace requestedPath="Bar.md" />);
    await screen.findByRole("heading", { level: 2, name: "Bar.md" });
    fireEvent.click(await openNoteActions("Preview"));
    const unresolved = await screen.findByTitle(/— Create note\?$/);
    fireEvent.click(unresolved);
    // No form, nothing created — a visible refusal instead.
    expect(screen.queryByPlaceholderText("Inbox/note.md")).toBeNull();
    expect(h.createCalls).toEqual([]);
    expect(screen.getByRole("alert").textContent).toMatch(/ambiguous/i);
  });

  test("a double-encoded target derives the exact path the reader resolves", () => {
    const created = deriveCreatePath("../A%2520B", "Folder/Bar.md", SETTINGS);
    expect(created).toBe("A%20B.md");
    // The reader resolves the typed target to the same path: one consistent
    // decode on both sides, so the created note is where the link points.
    expect(
      resolveObsidianNotePath(
        "../A%2520B",
        ["Folder/Bar.md", "A%20B.md"],
        "Folder/Bar.md",
        SETTINGS,
      ),
    ).toBe("A%20B.md");
  });
});

describe("acceptance revalidates the current settings", () => {
  function pickedOption(label: string, settings: typeof SETTINGS | null) {
    const state = completionState("[[al", 4, { linkSettings: settings });
    const result = wikilinkSource(new CompletionContext(state, 4, false))!;
    return {
      result,
      picked: result.options.find((option) => option.label === label)!,
    };
  }

  test("settings vanishing before acceptance insert nothing", () => {
    const { result, picked } = pickedOption("Alpha/Plan", SETTINGS);
    const stale = completionState("[[al", 4, { linkSettings: null });
    const view = new EditorView({ state: stale, parent: document.body });
    (picked.apply as (v: EditorView, c: unknown, f: number, t: number) => void)(
      view,
      picked,
      result.from,
      4,
    );
    expect(view.state.doc.toString()).toBe("[[al");
    view.destroy();
  });

  test("settings changing before acceptance re-derive the link from current settings", () => {
    const { result, picked } = pickedOption("Alpha/Plan", SETTINGS);
    const markdown = completionState("[[al", 4, {
      linkSettings: { ...SETTINGS, useMarkdownLinks: true },
    });
    const view = new EditorView({ state: markdown, parent: document.body });
    (picked.apply as (v: EditorView, c: unknown, f: number, t: number) => void)(
      view,
      picked,
      result.from,
      4,
    );
    expect(view.state.doc.toString()).toBe("[Plan](Alpha/Plan.md)");
    view.destroy();
  });

  test("an open result invalidates when the settings become null", () => {
    const { result } = pickedOption("Alpha/Plan", SETTINGS);
    const stale = new CompletionContext(
      completionState("[[al", 4, { linkSettings: null }),
      4,
      false,
    );
    expect(result.update?.(result, result.from, 4, stale)).toBeNull();
    const live = new CompletionContext(completionState("[[al", 4), 4, false);
    expect(result.update?.(result, result.from, 4, live)).toBe(result);
  });
});

describe("the update hook never freezes the open result", () => {
  function editorView(): EditorView {
    const content = screen.getByLabelText("Markdown editor");
    const view = EditorView.findFromDOM(content as HTMLElement);
    expect(view).toBeTruthy();
    return view as EditorView;
  }

  /** Typing exactly as CodeMirror classifies it: an `input.type` user event. */
  function typeInput(view: EditorView, text: string) {
    const from = view.state.selection.main.head;
    view.dispatch({
      changes: { from, insert: text },
      selection: EditorSelection.cursor(from + text.length),
      annotations: Transaction.userEvent.of("input.type"),
    });
  }

  async function openAtAlphaQuery(): Promise<EditorView> {
    render(
      <NoteEditor
        value=""
        onChange={() => {}}
        noteNames={NOTES}
        linkSettings={SETTINGS}
      />,
    );
    const view = editorView();
    typeInput(view, "[[al");
    startCompletion(view);
    await waitFor(() => {
      expect(currentCompletions(view.state).map((c) => c.label)).toContain(
        "Alpha",
      );
    });
    return view;
  }

  test("typing into the open completion and accepting replaces the whole trigger", async () => {
    const view = await openAtAlphaQuery();
    typeInput(view, "p");
    await waitFor(() => {
      expect(currentCompletions(view.state).map((c) => c.label)).toContain(
        "Alpha",
      );
    });
    expect(acceptCompletion(view)).toBe(true);
    // Regression: a frozen result kept its stale replace span and left the
    // typed `p` outside it — `[[Alpha]]p`.
    expect(view.state.doc.toString()).toBe("[[Alpha]]");
  });

  test("typing into the open completion with zero fresh matches offers nothing", async () => {
    const view = await openAtAlphaQuery();
    typeInput(view, "x");
    await waitFor(() => {
      expect(currentCompletions(view.state)).toEqual([]);
    });
    // Regression: a frozen result kept offering `Alpha` for `[[alx`.
    expect(acceptCompletion(view)).toBe(false);
    expect(view.state.doc.toString()).toBe("[[alx");
  });

  test("the update hook drops the result on any query or range change", () => {
    const state = completionState("[[al", 4, { linkSettings: SETTINGS });
    const result = wikilinkSource(new CompletionContext(state, 4, false))!;
    // Query grew: the old result (and its replace span) no longer applies.
    const typed = new CompletionContext(
      completionState("[[alp", 5, { linkSettings: SETTINGS }),
      5,
      false,
    );
    expect(result.update?.(result, result.from, 4, typed)).toBeNull();
    // Caret moved: the range changed, re-query as well.
    const moved = new CompletionContext(
      completionState("[[al", 3, { linkSettings: SETTINGS }),
      3,
      false,
    );
    expect(result.update?.(result, result.from, 3, moved)).toBeNull();
  });
});

/* ------------------------------------------------------------------ *
 * Final-review repairs (2026-12-09).
 * ------------------------------------------------------------------ */

describe("insertLink round-trip validation (post-operation namespace)", () => {
  const shortest = {
    useMarkdownLinks: false,
    newLinkFormat: "shortest" as const,
  };
  const markdown = {
    useMarkdownLinks: true,
    newLinkFormat: "shortest" as const,
  };
  // The review's scenario: `Folder/New` written inside `Folder/` reads back
  // as null — the source-relative `Folder/Folder/New.md` collides with the
  // vault-root target, so the reader refuses both meanings.
  const DUP = ["Folder/New.md", "Folder/Folder/New.md", "Folder/Source.md"];

  test("a suffix spelling that reads back ambiguous is emitted root-qualified", () => {
    expect(
      resolveObsidianNotePath("Folder/New", DUP, "Folder/Source.md", SETTINGS),
    ).toBeNull();
    expect(insertLink("Folder/New", shortest, DUP, "Folder/Source.md")).toBe(
      "[[/Folder/New]]",
    );
    expect(insertLink("Folder/New", markdown, DUP, "Folder/Source.md")).toBe(
      "[New](/Folder/New.md)",
    );
    // The emitted forms select exactly the picked note…
    expect(
      resolveObsidianNotePath("/Folder/New", DUP, "Folder/Source.md", SETTINGS),
    ).toBe("Folder/New.md");
    expect(
      resolveObsidianNotePath(
        "/Folder/New.md",
        DUP,
        "Folder/Source.md",
        SETTINGS,
      ),
    ).toBe("Folder/New.md");
    // …while a source outside the collision keeps the shortest spelling.
    expect(insertLink("Folder/New", shortest, DUP, "Source.md")).toBe(
      "[[Folder/New]]",
    );
  });

  test("the completion's insertLink path emits the validated form end-to-end", () => {
    const state = completionState("[[new", 5, {
      linkSettings: SETTINGS,
      notes: DUP,
      currentPath: "Folder/Source.md",
    });
    const result = wikilinkSource(new CompletionContext(state, 5, false))!;
    const picked = result.options.find((o) => o.label === "Folder/New")!;
    const view = new EditorView({ state, parent: document.body });
    (picked.apply as (v: EditorView, c: unknown, f: number, t: number) => void)(
      view,
      picked,
      result.from,
      5,
    );
    expect(view.state.doc.toString()).toBe("[[/Folder/New]]");
    view.destroy();
  });
});

describe("defined-reference labels stay literal inside their anchor (final review)", () => {
  test("[[[B]]][ref] with [ref]: C.md renders one anchor whose label is literal text", () => {
    const notes = ["B.md", "C.md", "Page.md"];
    const { container } = render(
      <NotePreview
        content={"[[[B]]][ref]\n\n[ref]: C.md\n"}
        currentPath="Page.md"
        onOpenNote={() => {}}
        resolveNotePath={(target, context) =>
          resolveObsidianNotePath(target, notes, context.currentPath, SETTINGS)
        }
      />,
    );
    // The reference label is inside its own anchor: splitting a wikilink out
    // of it produced a second, contradictory link ("B nested in C").
    const anchors = container.querySelectorAll("a");
    expect(anchors).toHaveLength(1);
    expect(anchors[0].getAttribute("data-wikilink-path")).toBe("C.md");
    expect(anchors[0].textContent).toBe("[[B]]");
    expect(anchors[0].querySelector("a")).toBeNull();
    expect(anchors[0].querySelector(".note-preview__wikilink")).toBeNull();
  });
});

describe("decoded wikilink round-trip: renderer -> index -> rename (final review)", () => {
  test("a character-reference target is rendered, indexed and rewritten as its decoded note", async () => {
    // The author spelled the target's `&` as a character reference (raw
    // `A&`-style spelling built here to stay literal in this file):
    // the renderer resolves it to `A&B.md`, so the index and rename must too.
    const amp = "\u0026amp;";
    const typed = "A" + amp + "B";
    const notes = ["A&B.md", "Page.md", "Alias.md"];
    const content =
      "Embed: ![[" +
      typed +
      "]]\n" +
      "\n" +
      "Link: [[" +
      typed +
      "#Sec|the " +
      amp +
      " alias]]\n" +
      "Escaped \\[[" +
      typed +
      "]] stays.\n";

    // 1. The renderer recognizes both spellings as A&B.md (raw spelling in
    //    the embed metadata, decoded name for resolution).
    h.noteContents["A&B.md"] = "# A&B\n\nEmbedded body.\n";
    const { container } = render(
      <NotePreview
        content={content}
        currentPath="Page.md"
        onOpenNote={() => {}}
        resolveNotePath={(target, context) =>
          resolveObsidianNotePath(target, notes, context.currentPath, SETTINGS)
        }
        embed={{ depth: 0, maxDepth: 2, onOpenNote: () => {} }}
      />,
    );
    await waitFor(() => {
      expect(document.querySelector('[data-testid="note-embed"]')).toBeTruthy();
    });
    const card = document.querySelector('[data-testid="note-embed"]')!;
    expect(card.getAttribute("data-embed-path")).toBe("A&B.md");
    expect(card.getAttribute("data-embed-target")).toBe(typed);
    const anchor = container.querySelector('a[data-wikilink-path="A&B.md"]');
    expect(anchor).toBeTruthy();
    expect(anchor!.textContent).toBe("the & alias");

    // 2. The index sees the same two mentions (the escaped one stays inert).
    const files = [
      { path: "Page.md", content },
      { path: "A&B.md", content: "# A&B\n" },
      { path: "Alias.md", content: "x\n" },
    ];
    const index = buildBacklinkIndex(files, SETTINGS);
    expect(index.get("A&B.md")?.linked.map((hit) => hit.line)).toEqual([1, 3]);

    // 3. Rename rewrites the target's raw span and keeps the author's
    //    spelling around it (alias, heading, escapes) byte-exact.
    const rewrites = rewriteLinks(files, "A&B.md", "Moved.md", {
      useMarkdownLinks: false,
      newLinkFormat: "shortest",
    });
    const moved = rewrites.find((entry) => entry.path === "Page.md");
    expect(moved?.content).toBe(
      "Embed: ![[Moved]]\n" +
        "\n" +
        "Link: [[Moved#Sec|the " +
        amp +
        " alias]]\n" +
        "Escaped \\[[" +
        typed +
        "]] stays.\n",
    );

    // 4. Round-trip closes: the rewritten bytes index as links to Moved.md.
    const after = buildBacklinkIndex(
      [
        { path: "Page.md", content: moved!.content },
        { path: "Moved.md", content: "# Moved\n" },
        { path: "Alias.md", content: "x\n" },
      ],
      SETTINGS,
    );
    expect(after.get("Moved.md")?.linked.map((hit) => hit.line)).toEqual([
      1, 3,
    ]);
  });
});
