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
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { XWorkspace } from "../src/components/XWorkspace";
import TabBar from "../src/components/notes/TabBar";
import {
  closePane,
  initialPaneState,
  openInActive,
  setActive,
  splitPane,
  type PaneState,
} from "../src/components/notes/paneState";

const h = vi.hoisted(() => ({
  noteCalls: [] as string[],
  backlinksCalls: [] as string[],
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
      ["Alpha.md", "Beta.md", "Gamma.md"].map((path) => ({
        path,
        kind: "file" as const,
      })),
    trashList: async () => [],
    filesPage: async () => ({ files: [], nextCursor: null, warnings: [] }),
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
      return {
        path,
        content: h.contents[path] ?? `# ${path}\n`,
        revision: `rev-${path}`,
      };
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
    await user.click(await screen.findByRole("menuitem", { name: "Split right" }));
    expect(onSplit).toHaveBeenCalledWith("right");

    fireEvent.contextMenu(tab);
    await user.click(await screen.findByRole("menuitem", { name: "Split down" }));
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
  it("a single pane renders no tab chrome until split", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");

    expect(screen.queryByRole("tablist")).toBeNull();
    expect(document.querySelector(".pane-tree")).toBeNull();
    expect(document.querySelector(".pane-leaf")).toBeNull();
  });

  it("splitting right copies the active note and focuses the new pane", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");

    openSplitMenu();
    await user.click(await screen.findByRole("menuitem", { name: "Split right" }));

    expect(document.querySelector('.pane-split[data-dir="right"]')).toBeTruthy();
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
    await user.click(await screen.findByRole("menuitem", { name: "Split down" }));

    expect(document.querySelector('.pane-split[data-dir="down"]')).toBeTruthy();
    expect(screen.getAllByRole("tab")).toHaveLength(2);
  });

  it("opens route into the focused pane; the other pane keeps its note", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    openSplitMenu();
    await user.click(await screen.findByRole("menuitem", { name: "Split right" }));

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
    await user.click(await screen.findByRole("menuitem", { name: "Split right" }));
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
    await user.click(await screen.findByRole("menuitem", { name: "Split right" }));

    await user.click(
      within(paneEl("pane-2")).getByRole("button", { name: "Close Alpha.md" }),
    );

    expect(document.querySelector("[data-pane-id]")).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByRole("heading", { name: "Alpha.md" })).toBeTruthy();
  });
});
