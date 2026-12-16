// @vitest-environment jsdom
/**
 * Page tabs + the dormant pane model.
 *
 * The surface's strip is driven by a pure reducer (`tabs/tabState.ts`) with
 * one page visible at a time; the pane model (`notes/paneState.ts`) stays in
 * the codebase but is not rendered — its unit tests remain so the dormant
 * module never drifts. The wiring tests here cover what the strip promises:
 * open appends or focuses, close follows the neighbour rule, a rename
 * follows its tab, and a rail-list switch never touches the open page.
 *
 * shortcut: the open tab set is not persisted across reloads — restore with
 * resolve-once-retry-once-drop is a later task.
 */
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { XWorkspace } from "../../src/components/workspace/XWorkspace";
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
} from "../../src/components/notes/paneState";

const h = vi.hoisted(() => ({
  noteCalls: [] as string[],
  fileCalls: [] as [string, string][],
  fileContents: {} as Record<string, string>,
  renameCalls: [] as [string, string][],
  createCalls: [] as string[],
  contents: {
    "Alpha.md": "# Alpha\n\nFrom Alpha.\n",
    "Beta.md": "# Beta\n\nFrom Beta.\n",
    "Gamma.md": "# Gamma\n",
  } as Record<string, string>,
}));

vi.mock("../../src/client/api", () => ({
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
    create: async (path: string) => {
      h.createCalls.push(path);
      return { path, content: "", revision: `rev-${path}` };
    },
    noteBounded: async (path: string) => {
      h.noteCalls.push(path);
      const content = h.contents[path];
      if (content === undefined) {
        // The real API 404s a path that no longer exists.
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
      const before = h.contents[note.path] ?? note.content;
      delete h.contents[note.path];
      h.contents[to] = before;
      return { path: to, content: before, revision: `rev-${to}` };
    },
    linkSettings: async () => ({
      workspaceId: "ws-1",
      useMarkdownLinks: false,
      newLinkFormat: "shortest" as const,
      source: "default" as const,
      detail: "",
    }),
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

async function openNote(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  const row = await screen.findByRole("button", { name });
  await user.click(row);
  await screen.findByRole("heading", { name });
}

/**
 * The toolbar row is one ⋯ menu now: every named tool (Edit / Preview /
 * History / Rename / Move to trash) is a menuitem inside it, so tests open
 * the menu first — exactly like the user.
 */
async function openNoteActions(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.click(screen.getByRole("button", { name: "Note actions" }));
}

function tabNames(): (string | null)[] {
  return screen
    .getAllByRole("tab")
    .map((tab) => tab.getAttribute("aria-label"));
}

function activeTabName(): string | null {
  const tab = screen
    .getAllByRole("tab")
    .find((tab) => tab.getAttribute("aria-selected") === "true");
  return tab?.getAttribute("aria-label") ?? null;
}

beforeEach(() => {
  h.noteCalls.length = 0;
  h.fileCalls.length = 0;
  h.fileContents = {};
  h.renameCalls.length = 0;
  h.createCalls.length = 0;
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

describe("pane reducer (dormant module, never rendered)", () => {
  it("openInActive sets the focused pane's path", () => {
    const state = initialPaneState();
    const next = openInActive(state, "Alpha.md");
    expect(next.panes).toHaveLength(1);
    expect(next.panes[0].path).toBe("Alpha.md");
    expect(next.activeId).toBe(state.activeId);
  });

  it("closePane removes the pane and focuses a neighbor; the only pane is never closed", () => {
    const one = openInActive(initialPaneState(), "Alpha.md");
    const two = splitPane(one, one.activeId, "right");
    expect(two.panes).toHaveLength(2);

    // Closing the focused pane focuses the pane that shifted into its slot.
    const closed = closePane(two, two.activeId);
    expect(closed.panes.map((pane) => pane.id)).toEqual([one.activeId]);
    expect(closed.activeId).toBe(one.activeId);
    expect(closePane(one, one.activeId)).toBe(one);
  });

  it("splitPane inserts in place and open targets the focused pane", () => {
    const one = openInActive(initialPaneState(), "Alpha.md");
    const down = splitPane(one, one.activeId, "down");
    expect(down.panes[1].path).toBe("Alpha.md");
    expect(down.panes[1].dir).toBe("down");
    // The focused pane (the split copy) is what an open lands into.
    const next = openInActive(down, "Beta.md");
    expect(next.activeId).toBe(down.activeId);
    expect(next.panes[1].path).toBe("Beta.md");
    expect(next.panes[0].path).toBe("Alpha.md");
    expect(paneLayout(down)?.kind).toBe("split");
  });

  it("setActive focuses an existing pane and ignores unknown ids", () => {
    const one = openInActive(initialPaneState(), "Alpha.md");
    const two = splitPane(one, one.activeId, "right");
    const back = setActive(two, one.activeId);
    expect(back.activeId).toBe(one.activeId);
    expect(setActive(two, "missing")).toBe(two);
    expect(setActive(two, two.activeId)).toBe(two);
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
    const layout = paneLayout(next) as Extract<
      PaneLayoutNode,
      { kind: "split" }
    >;
    expect(layout.kind).toBe("split");
    expect(layout.children[1]).toEqual({
      kind: "leaf",
      pane: expect.objectContaining({ id: "B" }),
    });
  });
});

describe("pane reducer — rename reconciliation (dormant)", () => {
  it("renameInPanes rewrites the old path in EVERY pane displaying it", () => {
    const one = openInActive(initialPaneState(), "Alpha.md");
    const two = splitPane(one, one.activeId, "right");
    const next = renameInPanes(two, "Alpha.md", "Renamed.md");
    expect(next.panes.map((pane) => pane.path)).toEqual([
      "Renamed.md",
      "Renamed.md",
    ]);
    expect(next.activeId).toBe(two.activeId);
    expect(
      paneReducer(two, { type: "rename", from: "Alpha.md", to: "Renamed.md" }),
    ).toEqual(next);
  });

  it("a rename matching no pane (or renaming a path to itself) is a no-op", () => {
    const state = openInActive(initialPaneState(), "Alpha.md");
    expect(renameInPanes(state, "Gamma.md", "Delta.md")).toBe(state);
    expect(renameInPanes(state, "Alpha.md", "Alpha.md")).toBe(state);
  });
});

describe("page strip wiring", () => {
  it("opening a second note appends a second tab and leaves the first open", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");
    expect(tabNames()).toEqual(["Alpha.md"]);

    // A second open appends: five notes means five tabs, never a replace.
    await user.click(await screen.findByRole("button", { name: "Beta.md" }));
    await screen.findByRole("heading", { name: "Beta.md" });
    expect(tabNames()).toEqual(["Alpha.md", "Beta.md"]);
    expect(activeTabName()).toBe("Beta.md");

    // One page visible at a time: a single editor body, Beta's — Alpha keeps
    // its tab but nothing of it renders.
    expect(screen.getAllByRole("heading", { name: "Beta.md" })).toHaveLength(1);
    expect(screen.getByLabelText("Markdown editor")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Alpha.md" })).toBeNull();
    expect(h.noteCalls).toEqual(["Alpha.md", "Beta.md"]);
  });

  it("opening the same note again focuses its tab instead of duplicating", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNote(user, "Beta.md");
    await user.click(await screen.findByRole("button", { name: "Alpha.md" }));
    await screen.findByRole("heading", { name: "Alpha.md" });
    expect(tabNames()).toEqual(["Alpha.md", "Beta.md"]);
    expect(activeTabName()).toBe("Alpha.md");
    expect(screen.queryByRole("heading", { name: "Beta.md" })).toBeNull();
  });

  it("closing the active tab activates the right neighbour, else the left", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNote(user, "Beta.md");

    const betaTab = screen.getByRole("tab", { name: "Beta.md" });
    fireEvent.mouseEnter(betaTab);
    await user.click(screen.getByRole("button", { name: "Close Beta.md" }));

    // Beta's tab is gone; right neighbour? none — so the left neighbour
    // activates and loads.
    expect(tabNames()).toEqual(["Alpha.md"]);
    expect(activeTabName()).toBe("Alpha.md");
    await screen.findByRole("heading", { name: "Alpha.md" });
  });

  it("closing a background tab keeps the open page open", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNote(user, "Beta.md");

    const alphaTab = screen.getByRole("tab", { name: "Alpha.md" });
    fireEvent.mouseEnter(alphaTab);
    await user.click(screen.getByRole("button", { name: "Close Alpha.md" }));

    expect(tabNames()).toEqual(["Beta.md"]);
    expect(activeTabName()).toBe("Beta.md");
    await screen.findByRole("heading", { name: "Beta.md" });
  });

  it("closing the last tab empties the strip and shows the blank page", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");
    const tab = screen.getByRole("tab", { name: "Alpha.md" });
    fireEvent.mouseEnter(tab);
    await user.click(screen.getByRole("button", { name: "Close Alpha.md" }));

    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "New tab" })).toBeTruthy();
    expect(await screen.findByText("Untitled")).toBeTruthy();
  });

  it("the strip's + creates an auto-named note and appends its tab", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");

    // One click: the same immediate-create path as the rail's "New note".
    const plus = screen.getByRole("button", { name: "New tab" });
    expect(
      screen
        .getByRole("tab", { name: "Alpha.md" })
        .compareDocumentPosition(plus) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await user.click(plus);

    await screen.findByRole("heading", { name: "Untitled.md" });
    expect(tabNames()).toEqual(["Alpha.md", "Untitled.md"]);
    expect(activeTabName()).toBe("Untitled.md");
    expect(h.createCalls).toEqual(["Untitled.md"]);
  });

  it("a rename follows its tab — ref and title — and the page keeps its identity", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");

    await openNoteActions(user);
    await user.click(screen.getByRole("menuitem", { name: "Rename / move" }));
    const input = screen.getByRole("textbox", { name: "New path" });
    await user.clear(input);
    await user.type(input, "Renamed.md");
    await user.click(screen.getByRole("button", { name: "Apply rename" }));
    await waitFor(() =>
      expect(h.renameCalls).toEqual([["Alpha.md", "Renamed.md"]]),
    );

    // The tab carries the new identity: activating it after the rename never
    // 404s as the dead path ("Note not found").
    expect(tabNames()).toEqual(["Renamed.md"]);
    expect(activeTabName()).toBe("Renamed.md");
    await screen.findByRole("heading", { name: "Renamed.md" });
    expect(screen.queryByText("Note not found")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("switching the rail list leaves the strip and the open page untouched", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");

    await user.click(await screen.findByRole("button", { name: "Archive" }));
    // The list change owns only the list: the tab stays open and active, and
    // the open page keeps rendering (D1 — the pane used to be cleared).
    expect(tabNames()).toEqual(["Alpha.md"]);
    expect(activeTabName()).toBe("Alpha.md");
    expect(screen.getByRole("heading", { name: "Alpha.md" })).toBeTruthy();
    expect(screen.getByLabelText("Markdown editor")).toBeTruthy();

    await user.click(await screen.findByRole("button", { name: "Notes" }));
    expect(tabNames()).toEqual(["Alpha.md"]);
    expect(screen.getByRole("heading", { name: "Alpha.md" })).toBeTruthy();
  });

  it("a foreign-workspace page reads scoped, never canonical", async () => {
    h.fileContents["Alpha.md"] = "Scoped Alpha body";
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} selectedWorkspaceId="ws-2" />);
    // Open the foreign workspace's Alpha.md: it lands through the
    // workspace-scoped file route, not the canonical note API.
    await openNote(user, "Alpha.md");
    const editor = await screen.findByRole("textbox", {
      name: "Text file editor",
    });
    expect((editor as HTMLTextAreaElement).value).toBe("Scoped Alpha body");
    expect(h.noteCalls).not.toContain("Alpha.md");
    expect(
      h.fileCalls.filter(([ws, path]) => ws === "ws-2" && path === "Alpha.md")
        .length,
    ).toBeGreaterThan(0);
  });
});
