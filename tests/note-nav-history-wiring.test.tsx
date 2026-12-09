// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { XWorkspace } from "../src/components/XWorkspace";

/**
 * Nav-history wiring for the Notes surface: resolved opens record the note
 * open history behind Ctrl/Cmd+[ / ]; an unresolved-path click records
 * nothing (it opens the create flow), while the created note's landing is a
 * normal note view change so Back returns to the source note.
 */
const h = vi.hoisted(() => ({
  noteCalls: [] as string[],
  contents: {
    "Alpha.md": "# Alpha\n\nJump to [[Beta]].\n",
    "Beta.md": "# Beta\n\nMake [[Missing]].\n",
    "Missing.md": "# Missing\n",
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
      ["Alpha.md", "Beta.md"].map((path) => ({ path, kind: "file" as const })),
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
    getBacklinks: async () => ({ linked: [], unlinked: [] }),
    create: async (path: string) => ({
      path,
      content: h.contents[path] ?? "",
      revision: `rev-${path}`,
    }),
    save: async (note: { path: string }, content: string) => ({
      path: note.path,
      content,
      revision: `rev-${note.path}-saved`,
    }),
  },
}));

function pressNavKey(key: "[" | "]") {
  window.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true }));
}

async function openNote(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  const row = await screen.findByRole("button", { name });
  await user.click(row);
  await screen.findByRole("heading", { name });
}

beforeEach(() => {
  h.noteCalls.length = 0;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("note open history wiring", () => {
  it("Ctrl/Cmd+[ and ] walk back and forward through opened notes", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNote(user, "Beta.md");

    pressNavKey("[");
    await screen.findByRole("heading", { name: "Alpha.md" });

    pressNavKey("]");
    await screen.findByRole("heading", { name: "Beta.md" });
  });

  it("an unresolved-path click records nothing, the created note's landing does", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNote(user, "Beta.md");

    await user.click(screen.getByRole("button", { name: "Preview" }));
    const unresolved = await screen.findByRole("button", {
      name: "Create note? Missing",
    });
    await user.click(unresolved);

    // The click only opened the create form. If it had recorded the
    // unresolved target as an open, Back would stop on Beta instead of
    // continuing to Alpha.
    pressNavKey("[");
    await screen.findByRole("heading", { name: "Alpha.md" });
    expect(h.noteCalls).not.toContain("Missing.md");

    // Return to Beta, follow the same unresolved link, and create the note.
    pressNavKey("]");
    await screen.findByRole("heading", { name: "Beta.md" });
    await user.click(screen.getByRole("button", { name: "Preview" }));
    await user.click(
      await screen.findByRole("button", { name: "Create note? Missing" }),
    );
    await user.click(screen.getByRole("button", { name: "Create note" }));
    await screen.findByRole("heading", { name: "Missing.md" });

    // The landing is a note view change: Back returns to the source note.
    pressNavKey("[");
    await screen.findByRole("heading", { name: "Beta.md" });
    pressNavKey("[");
    await screen.findByRole("heading", { name: "Alpha.md" });
    expect(h.noteCalls).not.toContain("Missing.md");
  });

  it("re-opening the current note does not grow the history", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNote(user, "Beta.md");
    await openNote(user, "Beta.md");

    pressNavKey("[");
    await screen.findByRole("heading", { name: "Alpha.md" });
    // Bottom of the stack: another Back must not move or re-read.
    const calls = h.noteCalls.length;
    pressNavKey("[");
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Alpha.md" })).toBeTruthy(),
    );
    expect(h.noteCalls.length).toBe(calls);
  });
});
