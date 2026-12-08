// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { XWorkspace } from "../src/components/XWorkspace";

/**
 * History wiring contract for the Notes surface. The fake adapter below is
 * the module-level `api`, so both XWorkspace and the FileHistory panel read
 * the same history source the app would.
 */
const h = vi.hoisted(() => ({
  snapshotsCalls: [] as string[],
  applyCalls: 0,
  noteContent: "alpha\nbeta\ngamma\n",
  snapshotText: "alpha\nbeta changed\ngamma\n",
  workspaceFails: false,
  applyFails: null as null | Error,
  snapshots: [] as any[],
}));

vi.mock("../src/api", () => {
  const encoder = new TextEncoder();
  const contents = (path: string, text: string) => ({
    file: {
      path,
      kind: "text" as const,
      revision: `rev-${path}`,
      size: encoder.encode(text).length,
      mediaType: "text/plain",
    },
    bytes: encoder.encode(text),
  });

  const api = {
    entries: async () => [{ path: "notes/a.md", kind: "file" as const }],
    trashList: async () => [],
    note: async (path: string) => ({
      path,
      content: h.noteContent,
      revision: `rev-${path}`,
    }),
    save: async (note: { path: string }, content: string) => ({
      path: note.path,
      content,
      revision: "rev-next",
    }),
    workspace: async () => {
      if (h.workspaceFails) throw new Error("Workspace lookup failed");
      return {
        id: "x-canonical",
        name: "Studio",
        root: "/workspace",
        excludes: [],
        dailyPattern: "Daily/YYYY-MM-DD.md",
        dailyPath: "Daily/2026-12-08.md",
      };
    },
    snapshots: async (workspaceId: string, path?: string) => {
      h.snapshotsCalls.push(`${workspaceId}:${path ?? "*"}`);
      return h.snapshots.map((snapshot: any) => ({ ...snapshot }));
    },
    createSnapshot: async () => h.snapshots[0],
    file: async (_workspaceId: string, path: string) =>
      contents(path, h.noteContent),
    snapshotFile: async (
      _workspaceId: string,
      _snapshotId: string,
      path: string,
    ) => contents(path, h.snapshotText),
    restorePreview: async () => ({
      token: "preview-token",
      snapshotId: h.snapshots[0]?.id ?? "snapshot-2",
      workspaceId: "x-canonical",
      path: "notes/a.md",
      changes: [
        {
          path: "notes/a.md",
          action: "change",
          kind: "text",
          expectedRevision: "rev-old",
          targetRevision: "rev-old",
          diff: null,
          entryKind: "file",
        },
      ],
      warnings: [],
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    }),
    applyRestore: async () => {
      h.applyCalls += 1;
      if (h.applyFails) throw h.applyFails;
      h.noteContent = h.snapshotText;
      const restored = {
        id: "snapshot-restored",
        workspaceId: "x-canonical",
        parentId: h.snapshots[0]?.id ?? null,
        createdAt: "2026-12-07T13:00:00.000Z",
        cause: "restore",
        label: null,
      };
      h.snapshots = [restored, ...h.snapshots];
      return restored;
    },
    search: async () => [],
  };

  return { api, isDemo: false };
});

beforeEach(() => {
  h.snapshotsCalls.length = 0;
  h.applyCalls = 0;
  h.noteContent = "alpha\nbeta\ngamma\n";
  h.snapshotText = "alpha\nbeta changed\ngamma\n";
  h.workspaceFails = false;
  h.applyFails = null;
  h.snapshots = [
    {
      id: "snapshot-2",
      workspaceId: "x-canonical",
      parentId: "snapshot-1",
      createdAt: "2026-12-07T12:00:00.000Z",
      cause: "manual",
      label: "Before cleanup",
    },
    {
      id: "snapshot-1",
      workspaceId: "x-canonical",
      parentId: null,
      createdAt: "2026-12-07T10:00:00.000Z",
      cause: "file:write",
      label: null,
    },
  ];
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openNoteHistory(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
  await user.click(await screen.findByRole("button", { name: "notes/a.md" }));
  await screen.findByRole("heading", { name: "notes/a.md" });
  await user.click(screen.getByRole("button", { name: "History" }));
  await screen.findByRole("heading", { name: "File history" });
}

describe("Notes history wiring", () => {
  test("renders the history section for the selected note path", async () => {
    const user = userEvent.setup();
    await openNoteHistory(user);

    const tab = screen.getByRole("button", { name: "History" });
    expect(tab.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.getByRole("button", { name: "Edit" }).getAttribute("aria-pressed"),
    ).toBe("false");
    expect(
      screen.getByText(/Snapshots containing/).textContent,
    ).toContain("notes/a.md");
    expect(
      screen.getByRole("button", { name: /Before cleanup/ }),
    ).toBeTruthy();
    expect(h.snapshotsCalls).toEqual(["x-canonical:notes/a.md"]);
  });

  test("opens a restore preview that needs an explicit confirm before apply", async () => {
    const user = userEvent.setup();
    await openNoteHistory(user);

    await user.click(screen.getByRole("button", { name: "Preview restore" }));
    await screen.findByRole("heading", { name: "Restore notes/a.md" });
    expect(screen.getByText(/0 added · 1 changed · 0 removed/)).toBeTruthy();
    expect(h.applyCalls).toBe(0);

    await user.click(
      screen.getByRole("button", { name: "Review file restore" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Restore notes/a.md?");
    expect(h.applyCalls).toBe(0);

    await user.click(
      within(dialog).getByRole("button", { name: "Restore file" }),
    );
    await waitFor(() => expect(h.applyCalls).toBe(1));
  });

  test("re-lists snapshots after apply, reports success, and refreshes the editor", async () => {
    const user = userEvent.setup();
    await openNoteHistory(user);

    await user.click(screen.getByRole("button", { name: "Preview restore" }));
    await screen.findByRole("heading", { name: "Restore notes/a.md" });
    await user.click(
      screen.getByRole("button", { name: "Review file restore" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Restore file" }),
    );

    expect(
      await screen.findByText(/A new checkpoint records the restore/),
    ).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: /Restored from history/ }),
    ).toBeTruthy();
    expect(h.snapshotsCalls).toEqual([
      "x-canonical:notes/a.md",
      "x-canonical:notes/a.md",
    ]);

    await user.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() =>
      expect(
        (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
      ).toBe("alpha\nbeta changed\ngamma\n"),
    );
  });

  test("keeps a stale restore refusal visible and does not re-list", async () => {
    const user = userEvent.setup();
    h.applyFails = Object.assign(
      new Error("Workspace changed since preview; no files were restored."),
      { status: 409 },
    );
    await openNoteHistory(user);

    await user.click(screen.getByRole("button", { name: "Preview restore" }));
    await screen.findByRole("heading", { name: "Restore notes/a.md" });
    await user.click(
      screen.getByRole("button", { name: "Review file restore" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Restore file" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Preview is stale");
    expect(alert.textContent).toMatch(/nothing was restored/i);
    expect(screen.getByRole("button", { name: "Preview again" })).toBeTruthy();
    expect(h.snapshotsCalls).toEqual(["x-canonical:notes/a.md"]);
  });

  test("shows a workspace lookup failure with a retry", async () => {
    const user = userEvent.setup();
    h.workspaceFails = true;
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await user.click(await screen.findByRole("button", { name: "notes/a.md" }));
    await screen.findByRole("heading", { name: "notes/a.md" });
    await user.click(screen.getByRole("button", { name: "History" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("History is unavailable");
    expect(alert.textContent).toContain("Workspace lookup failed");
    expect(h.snapshotsCalls).toEqual([]);

    h.workspaceFails = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "File history" }),
    ).toBeTruthy();
    expect(h.snapshotsCalls).toEqual(["x-canonical:notes/a.md"]);
  });

  test("warns that unsaved edits are outside snapshots before restoring", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await user.click(await screen.findByRole("button", { name: "notes/a.md" }));
    const editor = await screen.findByLabelText("Markdown editor");
    await user.type(editor, " + unsaved");
    await user.click(screen.getByRole("button", { name: "History" }));
    await screen.findByRole("heading", { name: "File history" });

    expect(
      screen.getByText(/Unsaved edits are not part of any snapshot/),
    ).toBeTruthy();
  });
});
