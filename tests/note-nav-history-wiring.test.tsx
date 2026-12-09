// @vitest-environment jsdom
import React from "react";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { XWorkspace } from "../src/components/XWorkspace";

/**
 * Nav-history wiring for the Notes surface:
 * - resolved opens record the note open history behind Ctrl/Cmd+[ / ];
 * - an unresolved-path click records nothing (it opens the create flow),
 *   while the created note's landing is a normal note view change so Back
 *   returns to the source note;
 * - editor chords navigate without editing (capture-phase ownership);
 * - the cursor advances only on an accepted landing (failed reads and
 *   invalidated pending navigations leave the stack untouched);
 * - the history is workspace-scoped (adoption starts a fresh stack).
 */
const h = vi.hoisted(() => ({
  noteCalls: [] as string[],
  failReads: new Set<string>(),
  noteGateFor: null as string | null,
  noteGate: null as { promise: Promise<void>; resolve: () => void } | null,
  contents: {
    "Alpha.md": "# Alpha\n\nJump to [[Beta]].\n",
    "Beta.md": "# Beta\n\nMake [[Missing]].\n",
    "Gamma.md": "# Gamma\n",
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
      if (h.noteGateFor === path && h.noteGate) await h.noteGate.promise;
      if (h.failReads.has(path)) throw new Error("Note is gone");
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

function pressNavKey(
  key: "[" | "]",
  target: EventTarget = window,
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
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
  h.failReads.clear();
  h.noteGateFor = null;
  h.noteGate = null;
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

  it("editor chords navigate without editing the focused note", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNote(user, "Beta.md");
    const content = document.querySelector(".cm-content") as HTMLElement;
    const before = content.textContent;

    // At the top of the stack Ctrl+] goes nowhere — it must be consumed, not
    // fall through to CodeMirror's Mod-] indent.
    const forward = pressNavKey("]", content);
    expect(forward.defaultPrevented).toBe(true);
    expect(screen.getByRole("heading", { name: "Beta.md" })).toBeTruthy();
    expect(content.textContent).toBe(before);

    // Ctrl+[ from inside the editor navigates back without editing.
    const back = pressNavKey("[", content);
    expect(back.defaultPrevented).toBe(true);
    await screen.findByRole("heading", { name: "Alpha.md" });

    pressNavKey("]", content);
    await screen.findByRole("heading", { name: "Beta.md" });
    // The keyed editor remounts per note and syncs its content in an effect,
    // after the heading has landed — poll for the settled text.
    await waitFor(() => {
      expect(
        (document.querySelector(".cm-content") as HTMLElement).textContent,
      ).toBe(before);
    });
  });

  it("a failed history read leaves the cursor in place for the next Back", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNote(user, "Beta.md");
    await openNote(user, "Gamma.md");

    // Beta is gone on disk: Back attempts it, fails, and must not advance.
    h.failReads.add("Beta.md");
    h.noteCalls.length = 0;
    pressNavKey("[");
    await waitFor(() => expect(h.noteCalls).toContain("Beta.md"));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Gamma.md" })).toBeTruthy(),
    );

    // The cursor is still on Gamma, so the next Back targets Beta again —
    // never skipping to Alpha.
    h.failReads.delete("Beta.md");
    h.noteCalls.length = 0;
    pressNavKey("[");
    await screen.findByRole("heading", { name: "Beta.md" });
    expect(h.noteCalls).toContain("Beta.md");
    expect(h.noteCalls).not.toContain("Alpha.md");
  });

  it("a pending history navigation invalidated by leaving the surface does not move the cursor", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user, "Alpha.md");
    await openNote(user, "Beta.md");

    let resolveRead!: () => void;
    h.noteGateFor = "Alpha.md";
    h.noteGate = {
      promise: new Promise<void>((done) => {
        resolveRead = done;
      }),
      resolve: () => resolveRead(),
    };
    pressNavKey("[");
    await waitFor(() => expect(h.noteCalls).toContain("Alpha.md"));

    // Leave the Notes surface while the read is in flight, then let it land.
    const root = document.querySelector(".x-workspace") as HTMLElement;
    root.setAttribute("hidden", "");
    await act(async () => {
      h.noteGate!.resolve();
    });
    // The open settles without landing (busy clears, Beta stays displayed).
    await waitFor(() => {
      const rename = screen.getByRole("button", {
        name: "Rename / move",
        hidden: true,
      }) as HTMLButtonElement;
      expect(rename.disabled).toBe(false);
    });
    expect(
      screen.getByRole("heading", { name: "Beta.md", hidden: true }),
    ).toBeTruthy();

    // The cursor never moved: Back still targets Alpha.
    h.noteGateFor = null;
    root.removeAttribute("hidden");
    pressNavKey("[");
    await screen.findByRole("heading", { name: "Alpha.md" });
  });

  it("adopting another workspace starts a fresh note open history", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <XWorkspace reportDirty={() => {}} requestedPath={null} />,
    );
    await openNote(user, "Alpha.md");
    await openNote(user, "Beta.md");

    rerender(
      <XWorkspace
        reportDirty={() => {}}
        requestedPath={null}
        selectedWorkspaceId="ws-2"
      />,
    );
    await screen.findByText("No files in this workspace yet.");

    // Back must never reach the previous workspace's notes.
    h.noteCalls.length = 0;
    await act(async () => {
      pressNavKey("[");
    });
    expect(h.noteCalls).toEqual([]);
    expect(screen.queryByRole("heading", { name: "Beta.md" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Alpha.md" })).toBeNull();
  });
});
