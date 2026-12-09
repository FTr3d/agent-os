// @vitest-environment jsdom
/**
 * Tabs + split panes (Task 16).
 *
 * The pane tree is driven by a pure reducer (`notes/paneState.ts`): the
 * focused pane's path is what `openNote` opens into, splits insert in place
 * copying the split source's path and focus the new pane, closing removes a
 * pane and focuses a neighbor, and the only pane can never be closed.
 *
 * shortcut: pane layout is not persisted across reloads — add saved layouts
 * when asked.
 */
import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { XWorkspace } from "../src/components/XWorkspace";
import TabBar from "../src/components/notes/TabBar";
import {
  closePane,
  initialPaneState,
  openInActive,
  paneLayout,
  paneReducer,
  renameInPanes,
  setActive,
  splitPane,
  type PaneLayoutNode,
  type PaneState,
} from "../src/components/notes/paneState";

const h = vi.hoisted(() => ({
  noteCalls: [] as string[],
  backlinksCalls: [] as string[],
  fileCalls: [] as [string, string][],
  fileContents: {} as Record<string, string>,
  renameCalls: [] as [string, string][],
  renameGate: null as Promise<void> | null,
  contents: {
    "Alpha.md": "# Alpha\n\nFrom Alpha.\n",
    "Beta.md": "# Beta\n\nFrom Beta.\n",
    "Gamma.md": "# Gamma\n",
  } as Record<string, string>,
}));

vi.mock("../src/api", () => ({
  isDemo: false,
  api: {
    workspace: async () => ({
      id: "ws-1",
      name: "Vault",
      root: "/tmp/vault",
      excludes: [],
      dailyPattern: "Daily/YYYY-MM-DD.md",
    }),
    entries: async () =>
      Object.keys(h.contents).map((path) => ({
        path,
        kind: "file" as const,
      })),
    trashList: async () => [],
    filesPage: async (workspaceId: string) => ({
      // The selected foreign workspace ("ws-2") is browsed through its own
      // file listing, not the canonical note entries.
      files:
        workspaceId === "ws-2"
          ? [
              {
                path: "Alpha.md",
                kind: "text" as const,
                size: 20,
                mediaType: "text/markdown",
                revision: "rev-Alpha.md",
              },
            ]
          : [],
      nextCursor: null,
      warnings: [],
    }),
    noteMetadata: async (path: string) => ({
      path,
      kind: "text" as const,
      size: 20,
      mediaType: "text/markdown",
      revision: `rev-${path}`,
      revisionDeferred: false,
    }),
    noteBounded: async (path: string) => {
      h.noteCalls.push(path);
      const content = h.contents[path];
      if (content === undefined) {
        // The real API 404s a path that no longer exists — the rename repro
        // symptom ("Note not found") needs the same failure here.
        throw Object.assign(new Error("Note not found"), { status: 404 });
      }
      return {
        path,
        content,
        revision: `rev-${path}`,
      };
    },
    rename: async (note: { path: string; content: string }, to: string) => {
      h.renameCalls.push([note.path, to]);
      if (h.renameGate) await h.renameGate;
      const before = h.contents[note.path] ?? note.content;
      // Production moved-note pass (repair 2): moving a note can rewrite its
      // OWN outgoing links — the rename response's content is authoritative.
      // Dynamic import: vi.mock factories are hoisted above static imports.
      const { rewriteLinks, DEFAULT_LINKS } = await import("../shared/links");
      const moved = rewriteLinks(
        Object.entries(h.contents).map(([path, content]) => ({
          path,
          content,
        })),
        note.path,
        to,
        DEFAULT_LINKS,
      ).find((entry) => entry.path === note.path);
      const content = moved ? moved.content : before;
      delete h.contents[note.path];
      h.contents[to] = content;
      return { path: to, content, revision: `rev-${to}` };
    },
    linkSettings: async () => ({
      workspaceId: "ws-1",
      useMarkdownLinks: false,
      newLinkFormat: "shortest" as const,
      source: "default" as const,
      detail: "",
    }),
    getBacklinks: async (path: string) => {
      h.backlinksCalls.push(path);
      return { linked: [], unlinked: [] };
    },
    fileMetadata: async (path: string) => ({
      path,
      kind: "text" as const,
      size: 20,
      mediaType: "text/markdown",
      revision: `rev-${path}`,
      revisionDeferred: false,
    }),
    fileBounded: async (workspaceId: string, path: string) => {
      h.fileCalls.push([workspaceId, path]);
      return {
        file: {
          path,
          kind: "text" as const,
          size: 20,
          mediaType: "text/markdown",
          revision: `rev-${path}`,
        },
        bytes: new TextEncoder().encode(
          h.fileContents[path] ?? h.contents[path] ?? `# ${path}\n`,
        ),
      };
    },
    file: async (workspaceId: string, path: string) => {
      h.fileCalls.push([workspaceId, path]);
      return {
        file: {
          path,
          kind: "text" as const,
          size: 20,
          mediaType: "text/markdown",
          revision: `rev-${path}`,
        },
        bytes: new TextEncoder().encode(
          h.fileContents[path] ?? h.contents[path] ?? `# ${path}\n`,
        ),
      };
    },
  },
}));

function paneEl(id: string): HTMLElement {
  const el = document.querySelector(`[data-pane-id="${id}"]`);
  if (!el) throw new Error(`pane ${id} is not rendered`);
  return el as HTMLElement;
}

async function openNote(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  const row = await screen.findByRole("button", { name });
  await user.click(row);
  await screen.findByRole("heading", { name });
}

/** The single-pane entry to the split menu: right-click on the pane chrome. */
function openSplitMenu() {
  const editor = document.querySelector(".editor-pane");
  if (!editor) throw new Error("editor pane is not rendered");
  fireEvent.contextMenu(editor);
}

beforeEach(() => {
  h.noteCalls.length = 0;
  h.backlinksCalls.length = 0;
  h.fileCalls.length = 0;
  h.fileContents = {};
  h.renameCalls.length = 0;
  h.renameGate = null;
  h.contents = {
    "Alpha.md": "# Alpha\n\nFrom Alpha.\n",
    "Beta.md": "# Beta\n\nFrom Beta.\n",
    "Gamma.md": "# Gamma\n",
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("pane reducer", () => {
  it("openInActive sets the focused pane's path", () => {
    const state = initialPaneState();
    const next = openInActive(state, "Alpha.md");
    expect(next.panes).toHaveLength(1);
    expect(next.panes[0].path).toBe("Alpha.md");
    expect(next.activeId).toBe(state.activeId);
  });

  it("splitPane right inserts a pane after the active one with the same path and focuses it", () => {
    const opened = openInActive(initialPaneState(), "Alpha.md");
    const next = splitPane(opened, opened.activeId, "right");
    expect(next.panes).toHaveLength(2);
    expect(next.panes[0].id).toBe(opened.activeId);
    expect(next.panes[1].path).toBe("Alpha.md");
    expect(next.panes[1].dir).toBe("right");
    expect(next.activeId).toBe(next.panes[1].id);

    // Splits are in place: splitting the first of two panes inserts right
    // after it, before the pane that came before.
    const three = splitPane(next, opened.activeId, "right");
    expect(three.panes.map((pane) => pane.id)).toEqual([
      opened.activeId,
      three.activeId,
      next.panes[1].id,
    ]);
  });

  it("splitPane down inserts a pane below the active one with the same path and focuses it", () => {
    const opened = openInActive(initialPaneState(), "Alpha.md");
    const next = splitPane(opened, opened.activeId, "down");
    expect(next.panes).toHaveLength(2);
    expect(next.panes[1].path).toBe("Alpha.md");
    expect(next.panes[1].dir).toBe("down");
    expect(next.activeId).toBe(next.panes[1].id);
  });

  it("closePane removes the pane and focuses a neighbor", () => {
    const one = openInActive(initialPaneState(), "Alpha.md");
    const two = splitPane(one, one.activeId, "right");
    const three = splitPane(two, two.activeId, "down");
    expect(three.panes).toHaveLength(3);

    // Closing the focused pane focuses the neighbor that shifted into its
    // slot; the pane behind it stays exactly where it was.
    const closedActive = closePane(three, three.activeId);
    expect(closedActive.panes.map((pane) => pane.id)).toEqual(
      two.panes.map((pane) => pane.id),
    );
    expect(closedActive.activeId).toBe(two.panes[1].id);

    // Closing a background pane leaves the focus alone.
    const closedBackground = closePane(three, three.panes[0].id);
    expect(closedBackground.activeId).toBe(three.activeId);
    expect(closedBackground.panes.map((pane) => pane.id)).toEqual([
      three.panes[1].id,
      three.panes[2].id,
    ]);
  });

  it("closing the only pane is a no-op", () => {
    const state = openInActive(initialPaneState(), "Alpha.md");
    expect(closePane(state, state.activeId)).toBe(state);
  });

  it("opening a note with two panes targets the active pane", () => {
    const one = openInActive(initialPaneState(), "Alpha.md");
    const two = splitPane(one, one.activeId, "right");
    const next = openInActive(two, "Beta.md");
    expect(next.activeId).toBe(two.activeId);
    expect(next.panes[1].path).toBe("Beta.md");
    expect(next.panes[0].path).toBe("Alpha.md");
  });

  it("setActive focuses an existing pane and ignores unknown ids", () => {
    const one = openInActive(initialPaneState(), "Alpha.md");
    const two = splitPane(one, one.activeId, "right");
    const back = setActive(two, one.activeId);
    expect(back.activeId).toBe(one.activeId);
    expect(setActive(two, "missing")).toBe(two);
    expect(setActive(two, two.activeId)).toBe(two);
  });

  it("splitPane copies the SPLIT SOURCE pane's path (the context-menu target)", () => {
    const one = openInActive(initialPaneState(), "Alpha.md");
    const two = splitPane(one, one.activeId, "right");
    // The active pane (the split copy) now shows Beta.
    const opened = openInActive(two, "Beta.md");
    expect(opened.panes[1].path).toBe("Beta.md");

    // Splitting the BACKGROUND pane copies that pane's note — the source of
    // the split, not the active pane's. This is the documented contract.
    const three = splitPane(opened, opened.panes[0].id, "down");
    expect(three.activeId).toBe(three.panes[1].id);
    expect(three.panes[1].path).toBe("Alpha.md");
    expect(three.panes[2].path).toBe("Beta.md");
  });

  it("mixed-direction splits stay in place (the layout tree is authoritative)", () => {
    const one = openInActive(initialPaneState(), "Alpha.md");
    const two = splitPane(one, one.activeId, "right"); // right(A, B)
    // Split A (the first pane) down: B must stay right of A with C below A —
    // never down(A, right(C, B)).
    const three = splitPane(two, two.panes[0].id, "down"); // [A, C, B]
    expect(three.panes.map((pane) => pane.id)).toEqual([
      one.activeId,
      three.activeId,
      two.panes[1].id,
    ]);

    const layout = paneLayout(three);
    expect(layout?.kind).toBe("split");
    const root = layout as Extract<PaneLayoutNode, { kind: "split" }>;
    expect(root.dir).toBe("right");
    // B stays in the right cell.
    expect(root.children[1]).toEqual({
      kind: "leaf",
      pane: expect.objectContaining({ id: two.panes[1].id }),
    });
    // C lands below A in the left cell.
    const left = root.children[0] as Extract<PaneLayoutNode, { kind: "split" }>;
    expect(left.kind).toBe("split");
    expect(left.dir).toBe("down");
    expect(left.children[0]).toEqual({
      kind: "leaf",
      pane: expect.objectContaining({ id: one.activeId }),
    });
    expect(left.children[1]).toEqual({
      kind: "leaf",
      pane: expect.objectContaining({ id: three.activeId }),
    });

    // Closing the inner pane collapses the split back around its sibling.
    const closed = closePane(three, three.activeId);
    const collapsed = paneLayout(closed) as Extract<
      PaneLayoutNode,
      { kind: "split" }
    >;
    expect(collapsed.dir).toBe("right");
    expect(collapsed.children[0].kind).toBe("leaf");
    expect(collapsed.children[1].kind).toBe("leaf");
  });

  it("tree-less public state keeps every pane visible when splitting", () => {
    // A valid public { panes, activeId } WITHOUT the optional internal tree.
    const state: PaneState = {
      panes: [
        { id: "A", path: "Alpha.md" },
        { id: "B", path: "Beta.md" },
      ],
      activeId: "A",
    };
    const next = splitPane(state, "A", "down");
    expect(next.panes.map((pane) => pane.id)).toEqual([
      "A",
      next.activeId,
      "B",
    ]);

    // The fallback tree derives from the COMPLETE existing layout before
    // the split is inserted: B is preserved beside the A cell, and A with
    // the new pane form the down split. Nothing disappears.
    const layout = paneLayout(next) as Extract<
      PaneLayoutNode,
      { kind: "split" }
    >;
    expect(layout.kind).toBe("split");
    expect(layout.dir).toBe("right");
    expect(layout.children[1]).toEqual({
      kind: "leaf",
      pane: expect.objectContaining({ id: "B" }),
    });
    const left = layout.children[0] as Extract<
      PaneLayoutNode,
      { kind: "split" }
    >;
    expect(left.dir).toBe("down");
    expect(left.children[0]).toEqual({
      kind: "leaf",
      pane: expect.objectContaining({ id: "A" }),
    });
    expect(left.children[1]).toEqual({
      kind: "leaf",
      pane: expect.objectContaining({ id: next.activeId }),
    });
  });
});

describe("pane reducer — rename reconciliation", () => {
  it("renameInPanes rewrites the old path in EVERY pane displaying it", () => {
    const one = openInActive(initialPaneState(), "Alpha.md");
    const two = splitPane(one, one.activeId, "right"); // [Alpha, Alpha]
    const three = openInActive(two, "Beta.md"); // [Alpha, Beta], focus Beta
    const four = splitPane(three, three.panes[0].id, "down"); // [Alpha, Alpha, Beta]
    expect(four.panes.map((pane) => pane.path)).toEqual([
      "Alpha.md",
      "Alpha.md",
      "Beta.md",
    ]);

    // Both panes displaying the renamed note follow it — including the one
    // that is not focused — and nothing else moves.
    const next = renameInPanes(four, "Alpha.md", "Renamed.md");
    expect(next.panes.map((pane) => pane.path)).toEqual([
      "Renamed.md",
      "Renamed.md",
      "Beta.md",
    ]);
    expect(next.activeId).toBe(four.activeId);
    expect(next.tree).toBe(four.tree);
    // The same action through the reducer wrapper.
    expect(
      paneReducer(four, { type: "rename", from: "Alpha.md", to: "Renamed.md" }),
    ).toEqual(next);
  });

  it("a rename matching no pane (or renaming a path to itself) is a no-op", () => {
    const state = openInActive(initialPaneState(), "Alpha.md");
    expect(renameInPanes(state, "Gamma.md", "Delta.md")).toBe(state);
    expect(renameInPanes(state, "Alpha.md", "Alpha.md")).toBe(state);
  });
});

describe("TabBar", () => {
  const pane = { id: "pane-1", path: "Folder/Note.md" };

  it("the tab shows the note name and routes focus, close and split", async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    const onClose = vi.fn();
    const onSplit = vi.fn();
    render(
      <TabBar
        pane={pane}
        active={false}
        onActivate={onActivate}
        onClose={onClose}
        onSplit={onSplit}
      />,
    );

    const tab = screen.getByRole("tab", { name: "Note.md" });
    expect(tab.getAttribute("aria-selected")).toBe("false");
    await user.click(tab);
    expect(onActivate).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Close Note.md" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // The tab context menu splits the pane in the chosen direction.
    fireEvent.contextMenu(tab);
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );
    expect(onSplit).toHaveBeenCalledWith("right");

    fireEvent.contextMenu(tab);
    await user.click(
      await screen.findByRole("menuitem", { name: "Split down" }),
    );
    expect(onSplit).toHaveBeenCalledWith("down");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("the active tab is marked selected and Escape closes the menu", async () => {
    render(
      <TabBar
        pane={pane}
        active
        onActivate={() => {}}
        onClose={() => {}}
        onSplit={() => {}}
      />,
    );
    const tab = screen.getByRole("tab", { name: "Note.md" });
    expect(tab.getAttribute("aria-selected")).toBe("true");

    fireEvent.contextMenu(tab);
    await screen.findByRole("menu");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });
});

describe("pane tree wiring", () => {
  it("a single pane keeps its tab but no split chrome", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");

    // Obsidian keeps a tab on every open document, split or not; only the
    // split wrapper waits for the first split.
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(screen.getByRole("tab", { name: "Alpha.md" })).toBeTruthy();
    expect(document.querySelector(".pane-split")).toBeNull();
    // The pane's editor is mounted from the start (its instance and undo
    // history survive later splits and focus moves); only the split chrome
    // waits for the split.
    expect(document.querySelectorAll("[data-pane-id]")).toHaveLength(1);
  });

  it("splitting right copies the active note and focuses the new pane", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");

    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );

    expect(
      document.querySelector('.pane-split[data-dir="right"]'),
    ).toBeTruthy();
    const tabs = screen.getAllByRole("tab", { name: "Alpha.md" });
    expect(tabs).toHaveLength(2);
    // The new pane comes after the split source and is focused.
    expect(tabs[0].getAttribute("aria-selected")).toBe("false");
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");

    // The focused pane runs the full editor machinery; the other pane runs
    // its own editor for the copied note.
    await waitFor(() =>
      expect(
        within(paneEl("pane-2")).getByRole("group", { name: "Note mode" }),
      ).toBeTruthy(),
    );
    expect(
      within(paneEl("pane-1")).getByRole("heading", { name: "Alpha.md" }),
    ).toBeTruthy();
  });

  it("splitting down stacks the panes", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");

    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split down" }),
    );

    expect(document.querySelector('.pane-split[data-dir="down"]')).toBeTruthy();
    expect(screen.getAllByRole("tab")).toHaveLength(2);
  });

  it("opens route into the focused pane; the other pane keeps its note", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );

    await user.click(await screen.findByRole("button", { name: "Beta.md" }));
    await within(paneEl("pane-2")).findByRole("heading", { name: "Beta.md" });
    expect(
      within(paneEl("pane-1")).getByRole("heading", { name: "Alpha.md" }),
    ).toBeTruthy();
  });

  it("clicking a tab focuses that pane and the backlinks rail follows", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );
    await user.click(await screen.findByRole("button", { name: "Beta.md" }));
    await within(paneEl("pane-2")).findByRole("heading", { name: "Beta.md" });
    await waitFor(() =>
      expect(h.backlinksCalls[h.backlinksCalls.length - 1]).toBe("Beta.md"),
    );

    // Focus the other pane: its note loads into the editor machinery and the
    // backlinks rail re-binds to the newly focused path.
    await user.click(screen.getAllByRole("tab", { name: "Alpha.md" })[0]);
    await within(paneEl("pane-1")).findByRole("group", { name: "Note mode" });
    await waitFor(() =>
      expect(h.backlinksCalls[h.backlinksCalls.length - 1]).toBe("Alpha.md"),
    );
    expect(
      within(paneEl("pane-2")).getByRole("heading", { name: "Beta.md" }),
    ).toBeTruthy();
  });

  it("the tab close button closes the pane and the split chrome goes with it", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );

    await user.click(
      within(paneEl("pane-2")).getByRole("button", { name: "Close Alpha.md" }),
    );

    expect(document.querySelectorAll("[data-pane-id]")).toHaveLength(1);
    // The surviving pane is untabbed no more: it keeps its single tab.
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Alpha.md" })).toBeTruthy();
  });

  it("keeps each pane's editor instance and undo history across focus moves", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );
    // Give the focused pane a different document than its neighbor.
    await user.click(await screen.findByRole("button", { name: "Beta.md" }));
    await within(paneEl("pane-2")).findByRole("heading", { name: "Beta.md" });

    const editor = within(paneEl("pane-2")).getByLabelText("Markdown editor");
    const view = EditorView.findFromDOM(editor as HTMLElement) as EditorView;
    expect(view).toBeTruthy();
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: " Edited" },
        selection: { anchor: view.state.doc.length + " Edited".length },
      });
    });
    expect(view.state.doc.toString()).toContain(" Edited");

    // Focus away and back: the pane's editor instance survives the moves.
    await user.click(screen.getAllByRole("tab", { name: "Alpha.md" })[0]);
    await within(paneEl("pane-1")).findByRole("group", {
      name: "Note mode",
    });
    await user.click(screen.getAllByRole("tab", { name: "Beta.md" })[0]);
    await within(paneEl("pane-2")).findByRole("group", { name: "Note mode" });

    const again = within(paneEl("pane-2")).getByLabelText("Markdown editor");
    expect(EditorView.findFromDOM(again as HTMLElement)).toBe(view);
    expect((again as HTMLElement).textContent).toContain(" Edited");

    // Its undo history still works after coming back.
    act(() => {
      undo(view);
    });
    expect(view.state.doc.toString()).toBe(h.contents["Beta.md"]);
  });

  it("focusing an empty pane shows no document from other panes", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    // Split the empty workspace: both panes start empty.
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );
    await user.click(await screen.findByRole("button", { name: "Beta.md" }));
    await within(paneEl("pane-2")).findByRole("heading", { name: "Beta.md" });

    // Focus the empty pane: the empty state shows, never Beta's document.
    await user.click(screen.getAllByRole("tab", { name: "Empty" })[0]);
    await waitFor(() => {
      expect(
        within(paneEl("pane-1")).queryByRole("heading", { name: "Beta.md" }),
      ).toBeNull();
    });
    expect(
      within(paneEl("pane-1")).queryByLabelText("Markdown editor"),
    ).toBeNull();
    expect(within(paneEl("pane-1")).queryByRole("textbox")).toBeNull();
    // The other pane keeps its document.
    expect(
      within(paneEl("pane-2")).getByRole("heading", { name: "Beta.md" }),
    ).toBeTruthy();
  });

  it("a foreign-workspace path in a background pane reads scoped, never canonical", async () => {
    h.fileContents["Alpha.md"] = "Scoped Alpha body";
    const user = userEvent.setup();
    render(
      <XWorkspace
        reportDirty={() => {}}
        requestedPath={null}
        selectedWorkspaceId="ws-2"
      />,
    );
    // Open the foreign workspace's Alpha.md: it lands through the
    // workspace-scoped file route, not the canonical note API.
    await openNote(user, "Alpha.md");
    expect(h.noteCalls).not.toContain("Alpha.md");

    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );

    // The background pane shows the scoped bytes and drafts under the
    // workspace-scoped key — never a canonical read of another workspace.
    const editor = await within(paneEl("pane-1")).findByRole("textbox", {
      name: "Text file editor",
    });
    expect((editor as HTMLTextAreaElement).value).toBe("Scoped Alpha body");
    expect(h.noteCalls).not.toContain("Alpha.md");
    expect(
      h.fileCalls.filter(([ws, path]) => ws === "ws-2" && path === "Alpha.md")
        .length,
    ).toBeGreaterThan(0);
  });

  it("right-clicking a tab opens exactly one split menu", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );

    fireEvent.contextMenu(screen.getAllByRole("tab", { name: "Alpha.md" })[0]);
    expect(await screen.findAllByRole("menu")).toHaveLength(1);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("the split menu never intercepts the document's context menu", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await user.click(screen.getByRole("button", { name: "Preview" }));

    // Right-clicking rendered document content keeps the native menu.
    const paragraph = document.querySelector(".note-preview p") as HTMLElement;
    expect(paragraph).toBeTruthy();
    fireEvent.contextMenu(paragraph);
    expect(screen.queryByRole("menu")).toBeNull();

    // Pane chrome still opens the split menu.
    const heading = document.querySelector(".editor-heading") as HTMLElement;
    fireEvent.contextMenu(heading);
    expect(await screen.findByRole("menu")).toBeTruthy();
  });

  it("a retained pane keeps its editor instance and undo across empty-pane focus moves", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    // Split the empty workspace and edit Beta in the focused pane.
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );
    await user.click(await screen.findByRole("button", { name: "Beta.md" }));
    await within(paneEl("pane-2")).findByRole("heading", { name: "Beta.md" });

    const editor = within(paneEl("pane-2")).getByLabelText("Markdown editor");
    const view = EditorView.findFromDOM(editor as HTMLElement) as EditorView;
    expect(view).toBeTruthy();
    act(() => {
      view.dispatch({
        changes: { from: view.state.doc.length, insert: " Edited" },
        selection: { anchor: view.state.doc.length + " Edited".length },
      });
    });
    expect(view.state.doc.toString()).toContain(" Edited");

    // Interleave a focus move to the EMPTY pane: the global note becomes
    // null. The retained pane's editor must survive it.
    await user.click(screen.getAllByRole("tab", { name: "Empty" })[0]);
    expect(
      within(paneEl("pane-2")).getByLabelText("Markdown editor"),
    ).toBeTruthy();

    // Focus the retained pane back: even while its note is being re-loaded
    // (global note still null), its editor instance never unmounts.
    await user.click(screen.getAllByRole("tab", { name: "Beta.md" })[0]);
    const again = within(paneEl("pane-2")).getByLabelText("Markdown editor");
    expect(EditorView.findFromDOM(again as HTMLElement)).toBe(view);

    // Real undo works after the round trip (it returned false when the
    // editor had been replaced).
    let undone = false;
    act(() => {
      undone = undo(view);
    });
    expect(undone).toBe(true);
    expect(view.state.doc.toString()).toBe(h.contents["Beta.md"]);
  });

  it("a retained general file renders exactly one editor in the focused pane", async () => {
    h.fileContents["Alpha.md"] = "Scoped Alpha body";
    const user = userEvent.setup();
    render(
      <XWorkspace
        reportDirty={() => {}}
        requestedPath={null}
        selectedWorkspaceId="ws-2"
      />,
    );
    // Open the foreign workspace's Alpha.md through the general-file route,
    // then split and wait for the background pane's retained file editor.
    await openNote(user, "Alpha.md");
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );
    await within(paneEl("pane-1")).findByRole("textbox", {
      name: "Text file editor",
    });

    // Focus the original pane: the focused machinery owns the file view, so
    // the pane holds exactly one editor — never PaneBody's retained copy
    // alongside the machinery's.
    await user.click(screen.getAllByRole("tab", { name: "Alpha.md" })[0]);
    await waitFor(() => {
      expect(
        within(paneEl("pane-1")).getAllByRole("textbox", {
          name: "Text file editor",
        }),
      ).toHaveLength(1);
    });
    const editor = within(paneEl("pane-1")).getByRole("textbox", {
      name: "Text file editor",
    });
    expect((editor as HTMLTextAreaElement).value).toBe("Scoped Alpha body");

    // Workspace isolation is still intact: the scoped route is the reader.
    expect(h.noteCalls).not.toContain("Alpha.md");
  });

  it("a rename reconciles every pane showing the renamed note; the sibling activates clean", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );
    await within(paneEl("pane-2")).findByRole("group", { name: "Note mode" });

    // The background sibling keeps its own editor for the same note.
    const siblingEditor = within(paneEl("pane-1")).getByLabelText(
      "Markdown editor",
    );
    const siblingView = EditorView.findFromDOM(
      siblingEditor as HTMLElement,
    ) as EditorView;
    expect(siblingView).toBeTruthy();

    // Rename in the focused pane (split → rename).
    await user.click(screen.getByRole("button", { name: "Rename / move" }));
    const input = screen.getByRole("textbox", { name: "New path" });
    await user.clear(input);
    await user.type(input, "Renamed.md");
    await user.click(screen.getByRole("button", { name: "Apply rename" }));
    await waitFor(() =>
      expect(h.renameCalls).toEqual([["Alpha.md", "Renamed.md"]]),
    );

    // EVERY pane showing the old path follows the rename — the sibling still
    // identifying as Alpha.md would 404 on activation ("Note not found").
    await waitFor(() => {
      expect(screen.getAllByRole("tab", { name: "Renamed.md" })).toHaveLength(
        2,
      );
    });
    expect(
      within(paneEl("pane-1")).getByRole("heading", { name: "Renamed.md" }),
    ).toBeTruthy();
    expect(
      within(paneEl("pane-1")).queryByRole("heading", { name: "Alpha.md" }),
    ).toBeNull();

    // The sibling's retained source reconciled to the new identity: same
    // editor instance, same bytes, no refetch of the moved note.
    const again = within(paneEl("pane-1")).getByLabelText("Markdown editor");
    expect(EditorView.findFromDOM(again as HTMLElement)).toBe(siblingView);
    expect((again as HTMLElement).textContent).toContain("From Alpha.");

    // Focus the sibling (split → rename → focus sibling): it activates on
    // the renamed identity and shows the note — never "Note not found".
    await user.click(
      within(paneEl("pane-1")).getByRole("tab", { name: "Renamed.md" }),
    );
    await within(paneEl("pane-1")).findByRole("group", { name: "Note mode" });
    await within(paneEl("pane-1")).findByRole("heading", {
      name: "Renamed.md",
    });
    expect(screen.queryByText("Note not found")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a rename landing after navigation still reconciles sibling panes and their retained sources", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md"); // pane-1 shows Alpha
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    ); // pane-2 focused, Alpha
    await user.click(await screen.findByRole("button", { name: "Beta.md" }));
    await within(paneEl("pane-2")).findByRole("heading", { name: "Beta.md" });

    // Split the BACKGROUND pane: pane-3 is a second Alpha pane and becomes
    // focused, running the machinery on Alpha.
    fireEvent.contextMenu(
      within(paneEl("pane-1")).getByRole("tab", { name: "Alpha.md" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    );
    await within(paneEl("pane-3")).findByRole("group", { name: "Note mode" });
    const pane1View = EditorView.findFromDOM(
      within(paneEl("pane-1")).getByLabelText("Markdown editor") as HTMLElement,
    ) as EditorView;
    const pane3View = EditorView.findFromDOM(
      within(paneEl("pane-3")).getByLabelText("Markdown editor") as HTMLElement,
    ) as EditorView;
    expect(pane1View).toBeTruthy();
    expect(pane3View).toBeTruthy();

    // Gate the rename so it only lands after the user has navigated away.
    let releaseRename!: () => void;
    h.renameGate = new Promise<void>((resolve) => {
      releaseRename = resolve;
    });
    await user.click(screen.getByRole("button", { name: "Rename / move" }));
    const input = screen.getByRole("textbox", { name: "New path" });
    await user.clear(input);
    await user.type(input, "Renamed.md");
    await user.click(screen.getByRole("button", { name: "Apply rename" }));

    // Navigate the focused pane to Beta while the rename is in flight — the
    // rename must reconcile every matching pane regardless.
    await user.click(
      within(paneEl("pane-2")).getByRole("tab", { name: "Beta.md" }),
    );
    await within(paneEl("pane-2")).findByRole("group", { name: "Note mode" });
    await act(async () => {
      releaseRename();
    });

    // Both panes that displayed the renamed note follow it…
    await waitFor(() => {
      expect(
        within(paneEl("pane-1")).getByRole("heading", { name: "Renamed.md" }),
      ).toBeTruthy();
      expect(
        within(paneEl("pane-3")).getByRole("heading", { name: "Renamed.md" }),
      ).toBeTruthy();
    });
    // …their retained sources rode out the rename on the same identities —
    // same editor instances, still mounted, no refetch of the moved note…
    expect(
      EditorView.findFromDOM(
        within(paneEl("pane-1")).getByLabelText(
          "Markdown editor",
        ) as HTMLElement,
      ),
    ).toBe(pane1View);
    expect(
      EditorView.findFromDOM(
        within(paneEl("pane-3")).getByLabelText(
          "Markdown editor",
        ) as HTMLElement,
      ),
    ).toBe(pane3View);
    expect(h.noteCalls).not.toContain("Renamed.md");
    expect(screen.queryByText("Note not found")).toBeNull();

    // …and activating the sibling loads the renamed note — never the dead
    // path ("Note not found").
    await user.click(
      within(paneEl("pane-1")).getByRole("tab", { name: "Renamed.md" }),
    );
    await waitFor(() =>
      expect(h.noteCalls[h.noteCalls.length - 1]).toBe("Renamed.md"),
    );
    await within(paneEl("pane-1")).findByRole("group", { name: "Note mode" });
    expect(screen.queryByText("Note not found")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a background move carries the authoritative moved content (moved-note link rewrite) into retained panes", async () => {
    // Alpha.md links Beta.md relatively; moving Alpha.md out of the root
    // makes [[./Beta]] mean another note, so the moved-note pass (repair 2)
    // rewrites it to [[Beta]] and the rename response carries those bytes.
    h.contents["Alpha.md"] = "# Alpha\n\n[[./Beta]]\n";
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md"); // pane-1 shows Alpha
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    ); // pane-2 focused, Alpha
    await user.click(await screen.findByRole("button", { name: "Beta.md" }));
    await within(paneEl("pane-2")).findByRole("heading", { name: "Beta.md" });
    fireEvent.contextMenu(
      within(paneEl("pane-1")).getByRole("tab", { name: "Alpha.md" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    ); // pane-3 focused, Alpha
    await within(paneEl("pane-3")).findByRole("group", { name: "Note mode" });

    // Delayed rename; the user focuses another pane before it completes.
    let releaseRename!: () => void;
    h.renameGate = new Promise<void>((resolve) => {
      releaseRename = resolve;
    });
    await user.click(screen.getByRole("button", { name: "Rename / move" }));
    const input = screen.getByRole("textbox", { name: "New path" });
    await user.clear(input);
    await user.type(input, "Archive/Renamed.md");
    await user.click(screen.getByRole("button", { name: "Apply rename" }));
    await user.click(
      within(paneEl("pane-2")).getByRole("tab", { name: "Beta.md" }),
    );
    await within(paneEl("pane-2")).findByRole("group", { name: "Note mode" });
    await act(async () => {
      releaseRename();
    });

    // Both retained panes end with the AUTHORITATIVE moved content —
    // [[./Beta]] (meaningless from Archive/) became [[Beta]] — never the
    // stale pre-rename bytes, and without a corrective refetch.
    await waitFor(() => {
      for (const id of ["pane-1", "pane-3"]) {
        const view = EditorView.findFromDOM(
          within(paneEl(id)).getByLabelText("Markdown editor") as HTMLElement,
        ) as EditorView;
        const doc = view.state.doc.toString();
        expect(doc).toContain("[[Beta]]");
        expect(doc).not.toContain("[[./Beta]]");
      }
    });
    expect(h.noteCalls).not.toContain("Archive/Renamed.md");
    expect(screen.queryByText("Note not found")).toBeNull();
  });

  it("a rename never clobbers text typed in a retained pane mid-rename (the newer draft wins)", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md"); // pane-1 shows Alpha
    openSplitMenu();
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    ); // pane-2 focused, Alpha
    await user.click(await screen.findByRole("button", { name: "Beta.md" }));
    await within(paneEl("pane-2")).findByRole("heading", { name: "Beta.md" });
    fireEvent.contextMenu(
      within(paneEl("pane-1")).getByRole("tab", { name: "Alpha.md" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Split right" }),
    ); // pane-3 focused, Alpha
    await within(paneEl("pane-3")).findByRole("group", { name: "Note mode" });
    const pane1View = EditorView.findFromDOM(
      within(paneEl("pane-1")).getByLabelText("Markdown editor") as HTMLElement,
    ) as EditorView;
    expect(pane1View).toBeTruthy();

    let releaseRename!: () => void;
    h.renameGate = new Promise<void>((resolve) => {
      releaseRename = resolve;
    });
    await user.click(screen.getByRole("button", { name: "Rename / move" }));
    const input = screen.getByRole("textbox", { name: "New path" });
    await user.clear(input);
    await user.type(input, "Renamed.md");
    await user.click(screen.getByRole("button", { name: "Apply rename" }));

    // The user types in the retained sibling WHILE the rename is in flight.
    const retained = within(paneEl("pane-1")).getByLabelText("Markdown editor");
    await user.type(retained, " typed mid-rename");
    await act(async () => {
      releaseRename();
    });

    // The carried base is the authoritative server bytes, but the newer
    // draft keeps winning: the typed text survives (no clobber), the editor
    // stays mounted on the same instance, and no refetch papers over it.
    await waitFor(() => {
      expect(
        within(paneEl("pane-1")).getByRole("heading", { name: "Renamed.md" }),
      ).toBeTruthy();
    });
    expect(
      EditorView.findFromDOM(
        within(paneEl("pane-1")).getByLabelText(
          "Markdown editor",
        ) as HTMLElement,
      ),
    ).toBe(pane1View);
    expect(pane1View.state.doc.toString()).toContain("typed mid-rename");
    expect(h.noteCalls).not.toContain("Renamed.md");
    expect(screen.queryByText("Note not found")).toBeNull();
  });
});
