// @vitest-environment jsdom
/**
 * Task 4: linked and unlinked mentions in the rail.
 *
 * The server owns classification (`buildBacklinkIndex`): these tests build the
 * SAME index from the fixture notes and hand its answer to `api.getBacklinks`,
 * so every assertion compares the panel against the server's own result. The
 * code-fence case proves the panel never re-scans note bodies on the client:
 * the fenced name is absent from the index, and therefore absent from the UI.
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
import { XWorkspace } from "../../src/components/workspace/XWorkspace";
import { buildBacklinkIndex } from "../../shared/notes/links";
import type {
  BacklinksResult,
  WorkspaceLinkSettings,
} from "../../shared/types";

const SETTINGS: WorkspaceLinkSettings = {
  workspaceId: "ws-1",
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
  source: "default",
  detail: "test fixture",
};

const h = vi.hoisted(() => ({
  contents: {} as Record<string, string>,
  noteCalls: [] as string[],
  saveCalls: [] as { path: string; content: string }[],
  events: [] as string[],
  backlinks: {} as Record<string, unknown>,
  backlinkError: null as string | null,
  backlinkCalls: [] as string[],
  gate: null as Promise<void> | null,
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
    filesPage: async () => ({ files: [], nextCursor: null, warnings: [] }),
    files: async () => [],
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
      h.events.push(`read:${path}`);
      const content = h.contents[path];
      if (content === undefined) {
        throw Object.assign(new Error("Note not found"), { status: 404 });
      }
      return { path, content, revision: `rev-${path}` };
    },
    save: async (note: { path: string }, content: string) => {
      h.saveCalls.push({ path: note.path, content });
      h.events.push(`save:${note.path}`);
      h.contents[note.path] = content;
      return { path: note.path, content, revision: `rev2-${note.path}` };
    },
    getBacklinks: async (path: string) => {
      h.backlinkCalls.push(path);
      if (h.gate) await h.gate;
      if (h.backlinkError) throw new Error(h.backlinkError);
      return h.backlinks[path] ?? { linked: [], unlinked: [] };
    },
    linkSettings: async () => SETTINGS,
  },
}));

/** The fixture: one linked reference, one prose mention, one fenced mention. */
function fixture(): Record<string, string> {
  return {
    "Alpha.md": "# Alpha\n\nThe target note.\n",
    "Ref.md": [
      "# Ref",
      "",
      "Links to [[Alpha]] here.",
      "",
      "A plain Alpha mention sits in prose.",
      "",
      "```",
      "Alpha inside this fence stays invisible.",
      "```",
      "",
    ].join("\n"),
    "Unresolved.md": "# Unresolved\n\nSee [[Nope]] only.\n",
    "Gamma.md": "# Gamma\n\nNothing refers to anything.\n",
  };
}

function seedBacklinks(): void {
  const files = Object.entries(h.contents).map(([path, content]) => ({
    path,
    content,
  }));
  const index = buildBacklinkIndex(files, SETTINGS);
  h.backlinks = Object.fromEntries([...index.entries()]);
}

async function openNote(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
): Promise<void> {
  await user.click(await screen.findByRole("button", { name }));
  await screen.findByRole("heading", { name });
}

beforeEach(() => {
  h.contents = fixture();
  h.noteCalls.length = 0;
  h.saveCalls.length = 0;
  h.events.length = 0;
  h.backlinkCalls.length = 0;
  h.backlinkError = null;
  h.gate = null;
  seedBacklinks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("mentions panel", () => {
  it("lists each referring note as path · line with a snippet, and clicking one opens it", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");

    // The index's own answer, unchanged: one linked hit at Ref.md line 3.
    expect((h.backlinks["Alpha.md"] as BacklinksResult).linked).toEqual([
      {
        source: "Ref.md",
        line: 3,
        context: "Links to [[Alpha]] here.",
      },
    ]);

    const row = await screen.findByRole("button", {
      name: "Open Ref.md, line 3",
    });
    expect(within(row).getByText("Ref.md · 3")).toBeTruthy();
    expect(row.textContent).toContain("Links to [[Alpha]] here.");
    expect(screen.getByTestId("mentions-linked-count").textContent).toBe("1");

    await user.click(row);

    // The same surface opens the referring note.
    await screen.findByRole("heading", { name: "Ref.md" });
    expect(h.noteCalls).toContain("Ref.md");
    expect(h.backlinkCalls).toContain("Ref.md");
  });

  it("shows a plain-text mention under unlinked and never shows a fenced one", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");

    // The server classified exactly these two hits — the fenced name and the
    // unresolved [[Nope]] are in neither list.
    expect((h.backlinks["Alpha.md"] as BacklinksResult).unlinked).toEqual([
      {
        source: "Ref.md",
        line: 5,
        context: "A plain Alpha mention sits in prose.",
      },
    ]);

    const unlinked = await screen.findByRole("button", {
      name: "Open Ref.md, line 5",
    });
    expect(within(unlinked).getByText("Ref.md · 5")).toBeTruthy();
    expect(unlinked.textContent).toContain(
      "A plain Alpha mention sits in prose.",
    );
    expect(screen.getByTestId("mentions-unlinked-count").textContent).toBe("1");

    // One row per server hit: no client-side re-scan can add the fence or the
    // unresolved link.
    const panel = screen.getByLabelText("Mentions");
    expect(screen.getAllByTestId("mentions-hit")).toHaveLength(2);
    expect(within(panel).queryByText(/Alpha inside this fence/)).toBeNull();
    expect(within(panel).queryByText("Ref.md · 8")).toBeNull();
    expect(within(panel).queryByText(/Unresolved\.md/)).toBeNull();
  });

  it("has honest empty states for both groups", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Gamma.md");

    expect(await screen.findByText("No note links here yet")).toBeTruthy();
    expect(screen.getByText("No plain-text mentions yet")).toBeTruthy();
    expect(screen.getByTestId("mentions-linked-count").textContent).toBe("0");
    expect(screen.getByTestId("mentions-unlinked-count").textContent).toBe("0");
  });

  it("shows a loading state, then an error with a retry that recovers", async () => {
    let release: () => void = () => {};
    h.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    h.backlinkError = "Backlinks are unavailable";
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");

    expect(await screen.findByText("Loading mentions…")).toBeTruthy();
    h.gate = null;
    release();

    const panel = screen.getByLabelText("Mentions");
    const alert = await within(panel).findByRole("alert");
    expect(alert.textContent).toContain(
      "Mentions could not be loaded: Backlinks are unavailable",
    );

    h.backlinkError = null;
    await user.click(screen.getByRole("button", { name: "Retry mentions" }));

    expect(
      await screen.findByRole("button", { name: "Open Ref.md, line 3" }),
    ).toBeTruthy();
    expect(h.backlinkCalls.filter((path) => path === "Alpha.md").length).toBe(
      2,
    );
  });

  it("collapses and expands each group without losing the other", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");

    const linkedToggle = await screen.findByRole("button", {
      name: /Linked mentions/,
    });
    expect(linkedToggle.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.getByRole("button", { name: "Open Ref.md, line 3" }),
    ).toBeTruthy();

    await user.click(linkedToggle);
    expect(linkedToggle.getAttribute("aria-expanded")).toBe("false");
    expect(
      screen.queryByRole("button", { name: "Open Ref.md, line 3" }),
    ).toBeNull();
    // The other group is untouched.
    expect(
      screen.getByRole("button", { name: "Open Ref.md, line 5" }),
    ).toBeTruthy();

    await user.click(linkedToggle);
    expect(
      screen.getByRole("button", { name: "Open Ref.md, line 3" }),
    ).toBeTruthy();

    const unlinkedToggle = screen.getByRole("button", {
      name: /Unlinked mentions/,
    });
    await user.click(unlinkedToggle);
    expect(
      screen.queryByRole("button", { name: "Open Ref.md, line 5" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Open Ref.md, line 3" }),
    ).toBeTruthy();
  });

  it("settles a pending save before a mention opens another note", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");

    const editor = await screen.findByLabelText("Markdown editor");
    fireEvent.change(editor, {
      target: { value: "# Alpha\n\nChanged before leaving.\n" },
    });

    await user.click(
      await screen.findByRole("button", { name: "Open Ref.md, line 3" }),
    );

    await screen.findByRole("heading", { name: "Ref.md" });
    await waitFor(() => expect(h.saveCalls).toHaveLength(1));
    expect(h.saveCalls[0].path).toBe("Alpha.md");
    expect(h.saveCalls[0].content).toContain("Changed before leaving.");
    expect(h.events.indexOf("save:Alpha.md")).toBeGreaterThan(-1);
    expect(h.events.indexOf("save:Alpha.md")).toBeLessThan(
      h.events.indexOf("read:Ref.md"),
    );
  });
});
