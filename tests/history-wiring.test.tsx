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
import { DraftStore } from "../src/drafts";

type Gate = { promise: Promise<void>; resolve: () => void };

function gate(): Gate {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/**
 * History wiring contract for the Notes surface. The fake adapter below is
 * the module-level `api`, so both XWorkspace and the FileHistory panel read
 * the same history source the app would.
 */
const h = vi.hoisted(() => ({
  snapshotsCalls: [] as string[],
  applyCalls: 0,
  noteContents: {} as Record<string, string>,
  snapshotText: "alpha\nbeta changed\ngamma\n",
  workspaceFails: false,
  applyFails: null as null | Error,
  snapshots: [] as any[],
  entries: [] as { path: string; kind: "file" }[],
  workspaceFiles: [] as any[],
  general: {} as Record<string, string>,
  restorePath: "notes/a.md",
  saveCalls: 0,
  saveFileCalls: 0,
  noteCalls: {} as Record<string, number>,
  saveGate: null as null | Gate,
  applyGate: null as null | Gate,
  renameGate: null as null | Gate,
  noteGate: null as null | Gate,
  noteGateFor: null as null | string,
}));

vi.mock("../src/api", () => {
  const encoder = new TextEncoder();
  const contents = (path: string, text: string) => ({
    file: {
      path,
      kind: "text" as const,
      revision: `rev-${path}`,
      size: encoder.encode(text).length,
      mediaType: "text/markdown",
    },
    bytes: encoder.encode(text),
  });
  const metaFor = (path: string) =>
    h.workspaceFiles.find((file: any) => file.path === path);

  const api = {
    entries: async () =>
      h.entries.map((entry: { path: string; kind: "file" }) => ({
        ...entry,
      })),
    trashList: async () => [],
    note: async (path: string) => {
      h.noteCalls[path] = (h.noteCalls[path] ?? 0) + 1;
      if (h.noteGate && h.noteGateFor === path) await h.noteGate.promise;
      return {
        path,
        content: h.noteContents[path] ?? "",
        revision: `rev-${path}`,
      };
    },
    save: async (note: { path: string }, content: string) => {
      h.saveCalls += 1;
      if (h.saveGate) await h.saveGate.promise;
      h.noteContents[note.path] = content;
      return { path: note.path, content, revision: "rev-next" };
    },
    rename: async (note: { path: string }, to: string) => {
      if (h.renameGate) await h.renameGate.promise;
      const content = h.noteContents[note.path] ?? "";
      delete h.noteContents[note.path];
      h.noteContents[to] = content;
      return { path: to, content, revision: `rev-${to}` };
    },
    trash: async (note: { path: string }) => ({
      ...note,
      id: "trash-1",
      deletedAt: "2026-12-08T00:00:00.000Z",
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
    filesPage: async () => ({
      files: h.workspaceFiles.map((file: any) => ({ ...file })),
      nextCursor: null,
      warnings: [],
    }),
    file: async (_workspaceId: string, path: string) => {
      if (path in h.noteContents) return contents(path, h.noteContents[path]);
      const meta = metaFor(path);
      const text = h.general[path] ?? "";
      const bytes =
        meta?.kind === "binary"
          ? new Uint8Array([0, 1, 2, 255])
          : encoder.encode(text);
      return {
        file: meta ?? {
          path,
          kind: "text" as const,
          revision: `rev-${path}`,
          size: bytes.length,
          mediaType: "text/plain",
        },
        bytes,
      };
    },
    saveWorkspaceFile: async (
      _workspaceId: string,
      path: string,
      revision: string,
      bytes: Uint8Array,
    ) => {
      h.saveFileCalls += 1;
      h.general[path] = new TextDecoder().decode(bytes);
      return {
        path,
        kind: "text" as const,
        revision: "rev-" + revision + "-saved",
        size: bytes.length,
        mediaType: "text/plain",
      };
    },
    snapshots: async (workspaceId: string, path?: string) => {
      h.snapshotsCalls.push(`${workspaceId}:${path ?? "*"}`);
      return h.snapshots.map((snapshot: any) => ({ ...snapshot }));
    },
    createSnapshot: async () => h.snapshots[0],
    snapshotFile: async (
      _workspaceId: string,
      _snapshotId: string,
      path: string,
    ) => contents(path, h.snapshotText),
    restorePreview: async () => ({
      token: "preview-token",
      snapshotId: h.snapshots[0]?.id ?? "snapshot-2",
      workspaceId: "x-canonical",
      path: h.restorePath,
      changes: [
        {
          path: h.restorePath,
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
      if (h.applyGate) await h.applyGate.promise;
      if (h.applyFails) throw h.applyFails;
      h.noteContents[h.restorePath] = h.snapshotText;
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
  DraftStore.clearAll();
  h.snapshotsCalls.length = 0;
  h.applyCalls = 0;
  h.saveCalls = 0;
  h.saveFileCalls = 0;
  h.noteCalls = {};
  h.noteContents = {
    "notes/a.md": "alpha\nbeta\ngamma\n",
    "notes/b.md": "bravo\ncharlie\n",
  };
  h.snapshotText = "alpha\nbeta changed\ngamma\n";
  h.workspaceFails = false;
  h.applyFails = null;
  h.entries = [
    { path: "notes/a.md", kind: "file" },
    { path: "notes/b.md", kind: "file" },
  ];
  h.workspaceFiles = [];
  h.general = {};
  h.restorePath = "notes/a.md";
  h.saveGate = null;
  h.applyGate = null;
  h.renameGate = null;
  h.noteGate = null;
  h.noteGateFor = null;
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

async function openNote(
  user: ReturnType<typeof userEvent.setup>,
  path = "notes/a.md",
): Promise<void> {
  await user.click(await screen.findByRole("button", { name: path }));
  await screen.findByRole("heading", { name: path });
}

async function openNoteHistory(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
  await openNote(user);
  await user.click(screen.getByRole("button", { name: "History" }));
  await screen.findByRole("heading", { name: "File history" });
}

async function openRestoreDialog(
  user: ReturnType<typeof userEvent.setup>,
): Promise<HTMLElement> {
  await user.click(screen.getByRole("button", { name: "Preview restore" }));
  await screen.findByRole("heading", {
    name: `Restore ${h.restorePath}`,
  });
  await user.click(
    screen.getByRole("button", { name: "Review file restore" }),
  );
  return screen.findByRole("alertdialog");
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

    const dialog = await openRestoreDialog(user);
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
    await openNote(user);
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
    await openNote(user);
    const editor = await screen.findByLabelText("Markdown editor");
    await user.type(editor, " + unsaved");
    await user.click(screen.getByRole("button", { name: "History" }));
    await screen.findByRole("heading", { name: "File history" });

    expect(
      screen.getByText(/Unsaved edits are not part of any snapshot/),
    ).toBeTruthy();
  });

  test("keeps text typed while a save is in flight and updates the saved baseline", async () => {
    const user = userEvent.setup();
    const reportDirty = vi.fn();
    h.saveGate = gate();
    render(<XWorkspace reportDirty={reportDirty} requestedPath={null} />);
    await openNote(user);

    const editor = await screen.findByLabelText("Markdown editor");
    await user.type(editor, " D1");
    await user.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(h.saveCalls).toBe(1));

    await user.type(editor, " D2");
    h.saveGate.resolve();

    await waitFor(() =>
      expect(screen.getByText(/Saved to disk/)).toBeTruthy(),
    );
    expect((editor as HTMLTextAreaElement).value).toBe(
      "alpha\nbeta\ngamma\n D1 D2",
    );
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
    expect(DraftStore.hasUnsaved()).toBe(true);
    await waitFor(() => expect(reportDirty).toHaveBeenLastCalledWith(true));
  });

  test("preserves edits typed after a restore confirmation", async () => {
    const user = userEvent.setup();
    const reportDirty = vi.fn();
    h.applyGate = gate();
    render(<XWorkspace reportDirty={reportDirty} requestedPath={null} />);
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "History" }));
    await screen.findByRole("heading", { name: "File history" });

    const dialog = await openRestoreDialog(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Restore file" }),
    );
    await waitFor(() => expect(h.applyCalls).toBe(1));

    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull(),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const editor = await screen.findByLabelText("Markdown editor");
    await user.type(editor, " typed after confirm");
    h.applyGate.resolve();

    await waitFor(() =>
      expect((editor as HTMLTextAreaElement).value).toContain(
        "typed after confirm",
      ),
    );
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
    expect(DraftStore.hasUnsaved()).toBe(true);
    await waitFor(() => expect(reportDirty).toHaveBeenLastCalledWith(true));
  });

  test("does not reopen the old note when apply finishes after a switch", async () => {
    const user = userEvent.setup();
    h.applyGate = gate();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "History" }));
    await screen.findByRole("heading", { name: "File history" });

    const dialog = await openRestoreDialog(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Restore file" }),
    );
    await waitFor(() => expect(h.applyCalls).toBe(1));

    await openNote(user, "notes/b.md");
    h.applyGate.resolve();
    await waitFor(() => expect(h.noteCalls["notes/b.md"]).toBe(1));

    expect(
      screen.getByRole("heading", { name: "notes/b.md" }),
    ).toBeTruthy();
    expect(new URL(window.location.href).searchParams.get("path")).toBe(
      "notes/b.md",
    );
    expect(
      (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
    ).toBe("bravo\ncharlie\n");
  });

  test("discards a delayed post-restore read once a newer note is selected", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "History" }));
    await screen.findByRole("heading", { name: "File history" });

    h.noteGate = gate();
    h.noteGateFor = "notes/a.md";
    const dialog = await openRestoreDialog(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Restore file" }),
    );
    // The restore reconciliation read for A is now waiting on the gate.
    await waitFor(() => expect(h.noteCalls["notes/a.md"]).toBe(2));

    await openNote(user, "notes/b.md");
    h.noteGate.resolve();
    await waitFor(() => expect(h.noteCalls["notes/b.md"]).toBe(1));

    expect(
      screen.getByRole("heading", { name: "notes/b.md" }),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
    ).toBe("bravo\ncharlie\n");
  });

  test("does not apply a late rename response to a different note", async () => {
    const user = userEvent.setup();
    h.renameGate = gate();
    const { rerender } = render(
      <XWorkspace reportDirty={() => {}} requestedPath={null} />,
    );
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Rename / move" }));
    const input = screen.getByLabelText("New path");
    await user.clear(input);
    await user.type(input, "notes/renamed.md");
    await user.click(screen.getByRole("button", { name: "Apply rename" }));
    rerender(
      <XWorkspace reportDirty={() => {}} requestedPath="notes/b.md" />,
    );
    h.renameGate.resolve();
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "notes/b.md" }),
      ).toBeTruthy(),
    );
    expect(new URL(window.location.href).searchParams.get("path")).toBe(
      "notes/b.md",
    );
  });

  test("opens a general file from a deep link before the listing finishes", async () => {
    h.workspaceFiles = [
      {
        path: "README.txt",
        kind: "text",
        revision: "rev-readme",
        size: 5,
        mediaType: "text/plain",
      },
    ];
    h.general = { "README.txt": "hello" };
    render(
      <XWorkspace reportDirty={() => {}} requestedPath="README.txt" />,
    );

    expect(
      await screen.findByRole("heading", { name: "README.txt" }),
    ).toBeTruthy();
    expect(
      (await screen.findByLabelText("Text file editor") as HTMLTextAreaElement)
        .value,
    ).toBe("hello");
  });

  test("browses, edits and saves ordinary text files in the tree", async () => {
    const user = userEvent.setup();
    h.workspaceFiles = [
      {
        path: "README.txt",
        kind: "text",
        revision: "rev-readme",
        size: 5,
        mediaType: "text/plain",
      },
      {
        path: "src/config.ts",
        kind: "text",
        revision: "rev-config",
        size: 18,
        mediaType: "text/plain",
      },
    ];
    h.general = {
      "README.txt": "hello",
      "src/config.ts": "export const x = 1;",
    };
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await user.click(await screen.findByRole("button", { name: "README.txt" }));
    expect(
      await screen.findByRole("heading", { name: "README.txt" }),
    ).toBeTruthy();
    const editor = screen.getByLabelText("Text file editor") as HTMLTextAreaElement;
    expect(editor.value).toBe("hello");

    await user.type(editor, "!");
    await user.click(screen.getByRole("button", { name: "Save file" }));
    await waitFor(() => expect(h.saveFileCalls).toBe(1));
    expect(h.general["README.txt"]).toBe("hello!");

    await user.click(
      await screen.findByRole("button", { name: "src/config.ts" }),
    );
    expect(
      (screen.getByLabelText("Text file editor") as HTMLTextAreaElement).value,
    ).toBe("export const x = 1;");
  });

  test("previews safe images and downloads binary files without inline active content", async () => {
    const user = userEvent.setup();
    h.workspaceFiles = [
      {
        path: "assets/diagram.png",
        kind: "binary",
        revision: "rev-png",
        size: 4,
        mediaType: "image/png",
      },
      {
        path: "assets/evil.svg",
        kind: "binary",
        revision: "rev-svg",
        size: 4,
        mediaType: "image/svg+xml",
      },
    ];
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await user.click(
      await screen.findByRole("button", { name: "assets/diagram.png" }),
    );
    expect(
      await screen.findByRole("img", { name: "diagram.png" }),
    ).toBeTruthy();
    const download = screen.getByRole("link", { name: /Download/ });
    expect(download.getAttribute("href")).toContain(
      "/api/workspaces/x-canonical/file?path=assets%2Fdiagram.png",
    );

    await user.click(
      await screen.findByRole("button", { name: "assets/evil.svg" }),
    );
    expect(await screen.findByText(/download only/i)).toBeTruthy();
    expect(
      screen.queryByRole("img", { name: "evil.svg" }),
    ).toBeNull();
  });

  test("resolves authenticated local note attachments through the byte API", async () => {
    const user = userEvent.setup();
    h.noteContents["notes/a.md"] = "![diagram](../assets/diagram.png)\n";
    h.workspaceFiles = [
      {
        path: "assets/diagram.png",
        kind: "binary",
        revision: "rev-png",
        size: 4,
        mediaType: "image/png",
      },
    ];
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Preview" }));

    expect(
      await screen.findByRole("img", { name: "diagram" }),
    ).toBeTruthy();
  });
});
