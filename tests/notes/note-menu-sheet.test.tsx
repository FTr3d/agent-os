// @vitest-environment jsdom
/**
 * The Notes menus on shadcn primitives (component audit, phase 1).
 *
 * - The ⋯ note menu is one set of tools in two shapes: a shadcn DropdownMenu
 *   at ≥760px and a bottom Sheet below 760px (chosen by the same phone-layout
 *   hook the single-pane layout uses — no second media-query listener).
 * - The folder "+" menu is a shadcn dropdown, and creating from it lands the
 *   note INSIDE that folder.
 *
 * Both triggers keep their names ("Note actions", "Add inside <folder>"); the
 * helpers below follow the user's order — open the trigger, then the item.
 */
import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { XWorkspace } from "../../src/components/workspace/XWorkspace";

const h = vi.hoisted(() => ({
  notes: {} as Record<string, string>,
  createCalls: [] as string[],
  phone: false,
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
      Object.keys(h.notes).map((path) => ({ path, kind: "file" as const })),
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
      if (h.notes[path] === undefined) {
        // The real API 404s a path that no longer exists.
        throw Object.assign(new Error("Note not found"), { status: 404 });
      }
      return { path, content: h.notes[path], revision: `rev-${path}` };
    },
    create: async (path: string) => {
      h.createCalls.push(path);
      h.notes[path] = "";
      return { path, content: "", revision: `rev-${path}` };
    },
    save: async (note: { path: string }, content: string) => ({
      path: note.path,
      content,
      revision: "rev-saved",
    }),
    rename: async (note: { path: string }, to: string) => {
      const content = h.notes[note.path] ?? "";
      delete h.notes[note.path];
      h.notes[to] = content;
      return { path: to, content, revision: `rev-${to}` };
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
    fileBounded: async (_workspaceId: string, path: string) => ({
      file: {
        path,
        kind: "text" as const,
        size: 20,
        mediaType: "text/markdown",
        revision: `rev-${path}`,
      },
      bytes: new TextEncoder().encode(`# ${path}\n`),
    }),
    file: async (_workspaceId: string, path: string) => ({
      file: {
        path,
        kind: "text" as const,
        size: 20,
        mediaType: "text/markdown",
        revision: `rev-${path}`,
      },
      bytes: new TextEncoder().encode(`# ${path}\n`),
    }),
  },
}));

// jsdom has no matchMedia; the phone-layout hook reads the 760px query from
// it. The stub reports phone ONLY when a test opts in — so the sheet test and
// the dropdown test share one environment without a second listener.
type FakeMql = {
  matches: boolean;
  media: string;
  onchange: unknown;
  addEventListener: () => void;
  removeEventListener: () => void;
  addListener: () => void;
  removeListener: () => void;
  dispatchEvent: () => boolean;
};

function installMatchMedia() {
  window.matchMedia = ((query: string): FakeMql => ({
    matches: query.includes("760px") && h.phone,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const seedNotes = () => {
  h.notes = {
    "Alpha.md": "# Alpha\n\nFrom Alpha.\n",
    "Projects/Keep.md": "# Keep\n",
  };
};

beforeEach(() => {
  h.phone = false;
  h.createCalls.length = 0;
  seedNotes();
  installMatchMedia();
});

afterEach(() => {
  cleanup();
});

async function openNote(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  const row = await screen.findByRole("button", { name });
  await user.click(row);
  await screen.findByRole("heading", { name });
}

async function openNoteActions(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.click(await screen.findByRole("button", { name: "Note actions" }));
}

const expectedItems = [
  "Edit",
  "Preview",
  "History",
  "Rename / move",
  "Add property",
  "Move to trash",
];

describe("the note ⋯ menu's two shadcn shapes", () => {
  test("at ≥760px it is a dropdown menu anchored to the trigger", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNoteActions(user);

    const menu = await screen.findByRole("menu", { name: "Note actions" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(expectedItems);

    // The dropdown shape, not a sheet: the content is the shadcn dropdown.
    const content = menu.closest('[data-slot="dropdown-menu-content"]');
    expect(content).toBeTruthy();
    expect(document.querySelector('[data-slot="sheet-content"]')).toBeNull();
  });

  test("below 760px the same menu opens as a bottom sheet", async () => {
    h.phone = true;
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNoteActions(user);

    const sheet = document.querySelector('[data-slot="sheet-content"]');
    expect(sheet).toBeTruthy();
    expect(sheet?.getAttribute("data-state")).toBe("open");

    // Same menu, same items, same order — not a second, reduced menu.
    const menu = within(sheet as HTMLElement).getByRole("menu", {
      name: "Note actions",
    });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(expectedItems);

    // The sheet replaces the dropdown entirely — the shape is not both.
    expect(
      document.querySelector('[data-slot="dropdown-menu-content"]'),
    ).toBeNull();

    // The sheet's items drive the same handlers as the dropdown's.
    await user.click(within(menu).getByRole("menuitem", { name: "Edit" }));
    await screen.findByLabelText("Markdown editor");
  });
});

describe("the folder + menu", () => {
  test("New note creates inside that folder, not at the workspace root", async () => {
    const user = userEvent.setup();
    render(<XWorkspace requestedPath={null} />);

    // Only Projects/ exists, holding Keep.md — "Untitled" is the first free
    // name inside it.
    const trigger = await screen.findByRole("button", {
      name: "Add inside Projects",
    });
    await waitForEnabled(trigger as HTMLButtonElement);
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "New note" }));

    await screen.findByRole("heading", { name: "Projects/Untitled.md" });
    expect(h.createCalls).toEqual(["Projects/Untitled.md"]);
    // Never a path form: the folder menu creates directly.
    expect(screen.queryByLabelText("Note path")).toBeNull();
  });
});

async function waitForEnabled(button: HTMLButtonElement) {
  await vi.waitFor(() => expect(button.disabled).toBe(false));
}
