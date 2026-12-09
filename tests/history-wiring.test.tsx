// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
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
  trashedPaths: [] as string[],
  lastSavedBytes: [] as number[],
  lastSavedRevision: "",
  noteCalls: {} as Record<string, number>,
  noteBoundedCalls: [] as string[],
  noteMetadataCalls: [] as string[],
  noteMetaGone: [] as string[],
  saveGate: null as null | Gate,
  applyGate: null as null | Gate,
  renameGate: null as null | Gate,
  trashGate: null as null | Gate,
  dailyGate: null as null | Gate,
  saveFileGate: null as null | Gate,
  fileGate: null as null | Gate,
  fileGateFor: null as null | string,
  noteGate: null as null | Gate,
  noteGateFor: null as null | string,
  fileBytes: {} as Record<string, Uint8Array>,
  dailyContent: "alpha\nbeta\ngamma\n",
  filePages: null as
    | null
    | {
        files: any[];
        nextCursor: string | null;
        warnings: { path: string; reason: string }[];
      }[],
  searchNotesResult: null as any,
  linkSettingsResult: null as any,
  linkSettingsGate: null as null | Gate,
  linkSettingsFails: false as boolean,
  filePageFailsOnce: false as boolean,
  noteMetaSize: {} as Record<string, number>,
  fileTooLargeFor: "" as string,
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

  const readNote = async (path: string) => {
    h.noteCalls[path] = (h.noteCalls[path] ?? 0) + 1;
    if (h.noteGate && h.noteGateFor === path) await h.noteGate.promise;
    return {
      path,
      content: h.noteContents[path] ?? "",
      revision: `rev-${path}`,
    };
  };

  const readFile = async (_workspaceId: string, path: string) => {
    if (h.fileGate && h.fileGateFor === path) await h.fileGate.promise;
    if (path in h.noteContents) return contents(path, h.noteContents[path]);
    const meta = metaFor(path);
    const text = h.general[path] ?? "";
    const bytes =
      h.fileBytes[path] ??
      (meta?.kind === "binary"
        ? new Uint8Array([0, 1, 2, 255])
        : encoder.encode(text));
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
  };

  const readSnapshotFile = async (
    _workspaceId: string,
    _snapshotId: string,
    path: string,
  ) => contents(path, h.snapshotText);

  const api = {
    entries: async () =>
      h.entries.map((entry: { path: string; kind: "file" }) => ({
        ...entry,
      })),
    trashList: async () => [],
    note: readNote,
    noteMetadata: async (path: string) => {
      h.noteMetadataCalls.push(path);
      if (h.noteMetaGone.includes(path)) {
        throw Object.assign(new Error("Note not found"), { status: 404 });
      }
      const size =
        h.noteMetaSize[path] ??
        encoder.encode(h.noteContents[path] ?? "").length;
      return {
        path,
        size,
        revision: `rev-${path}`,
        revisionDeferred: false,
        mediaType: "text/markdown" as const,
      };
    },
    noteBounded: async (path: string, maxBytes: number) => {
      h.noteBoundedCalls.push(`${path}@${maxBytes}`);
      const note = await readNote(path);
      const size = encoder.encode(note.content).length;
      if (size > maxBytes)
        throw Object.assign(
          new Error(`Note is ${size} bytes, over the ${maxBytes}-byte limit`),
          {
            status: 413,
            data: { code: "NOTE_TOO_LARGE", size, limit: maxBytes },
          },
        );
      return note;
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
    trash: async (note: { path: string }) => {
      h.trashedPaths.push(note.path);
      if (h.trashGate) await h.trashGate.promise;
      return {
        ...note,
        id: "trash-1",
        deletedAt: "2026-12-08T00:00:00.000Z",
      };
    },
    daily: async () => {
      if (h.dailyGate) await h.dailyGate.promise;
      return {
        path: "Daily/2026-12-08.md",
        content: h.dailyContent,
        revision: "rev-daily",
      };
    },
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
    filesPage: async (
      _workspaceId: string,
      options: { cursor?: string; limit?: number } = {},
    ) => {
      if (h.filePages) {
        if (options.cursor && h.filePageFailsOnce) {
          h.filePageFailsOnce = false;
          throw new Error("the listing stalled");
        }
        const index = options.cursor ? Number(options.cursor) : 0;
        const page = h.filePages[Math.min(index, h.filePages.length - 1)];
        const next = index + 1 < h.filePages.length ? String(index + 1) : null;
        return {
          files: page.files.map((file: any) => ({ ...file })),
          nextCursor: next,
          warnings: page.warnings.map(
            (warning: { path: string; reason: string }) => ({ ...warning }),
          ),
        };
      }
      return {
        files: h.workspaceFiles.map((file: any) => ({ ...file })),
        nextCursor: null,
        warnings: [],
      };
    },
    file: readFile,
    fileMetadata: async (_workspaceId: string, path: string) => {
      const meta = metaFor(path);
      if (meta) {
        return {
          path,
          kind: meta.kind,
          size: meta.size,
          mediaType: meta.mediaType,
          revision: meta.revision,
          revisionDeferred: false,
        };
      }
      const text = h.general[path] ?? "";
      return {
        path,
        kind: "text" as const,
        size: encoder.encode(text).length,
        mediaType: "text/plain",
        revision: `rev-${path}`,
        revisionDeferred: false,
      };
    },
    fileBounded: async (
      _workspaceId: string,
      path: string,
      maxBytes: number,
    ) => {
      if (h.fileTooLargeFor && h.fileTooLargeFor === path)
        throw Object.assign(
          new Error(`File is 700000 bytes, over the ${maxBytes}-byte limit`),
          {
            status: 413,
            data: { code: "FILE_TOO_LARGE", size: 700000, limit: maxBytes },
          },
        );
      const result = await readFile(_workspaceId, path);
      if (result.bytes.length > maxBytes)
        throw Object.assign(
          new Error(
            `File is ${result.bytes.length} bytes, over the ${maxBytes}-byte limit`,
          ),
          {
            status: 413,
            data: {
              code: "FILE_TOO_LARGE",
              size: result.bytes.length,
              limit: maxBytes,
            },
          },
        );
      return { ...result, readLimit: maxBytes };
    },
    saveWorkspaceFile: async (
      _workspaceId: string,
      path: string,
      revision: string,
      bytes: Uint8Array,
    ) => {
      h.saveFileCalls += 1;
      if (h.saveFileGate) await h.saveFileGate.promise;
      h.lastSavedBytes = Array.from(bytes);
      h.lastSavedRevision = revision;
      h.fileBytes[path] = bytes;
      h.general[path] = new TextDecoder("utf-8", {
        ignoreBOM: true,
      }).decode(bytes);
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
    snapshotFile: readSnapshotFile,
    snapshotFileMetadata: async (
      _workspaceId: string,
      snapshotId: string,
      path: string,
    ) => ({
      path,
      kind: "text" as const,
      size: encoder.encode(h.snapshotText).length,
      mediaType: "text/plain",
      revision: `rev-${path}`,
      revisionDeferred: false,
      snapshotId,
    }),
    snapshotFileBounded: async (
      workspaceId: string,
      snapshotId: string,
      path: string,
      maxBytes: number,
    ) => {
      const result = await readSnapshotFile(workspaceId, snapshotId, path);
      if (result.bytes.length > maxBytes)
        throw Object.assign(
          new Error(
            `Snapshot file is ${result.bytes.length} bytes, over the ${maxBytes}-byte limit`,
          ),
          {
            status: 413,
            data: {
              code: "SNAPSHOT_FILE_TOO_LARGE",
              size: result.bytes.length,
              limit: maxBytes,
            },
          },
        );
      return { ...result, readLimit: maxBytes };
    },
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
    searchNotes: async (query: string, options: { limit?: number } = {}) =>
      h.searchNotesResult ?? {
        scope: "note-contents" as const,
        query,
        hits: [],
        truncated: false,
        limit: options.limit ?? 40,
        filesScanned: 0,
        bytesRead: 0,
        caps: {
          hits: options.limit ?? 40,
          files: 2000,
          fileBytes: 1024 * 1024,
          totalBytes: 16 * 1024 * 1024,
        },
        warnings: [],
      },
    linkSettings: async () => {
      if (h.linkSettingsGate) await h.linkSettingsGate.promise;
      if (h.linkSettingsFails)
        throw new Error("Obsidian app settings could not be read");
      return (
        h.linkSettingsResult ?? {
          workspaceId: "x-canonical",
          useMarkdownLinks: false,
          newLinkFormat: "shortest" as const,
          source: "default" as const,
          detail:
            "No .obsidian/app.json was found; shortest wikilinks are assumed.",
        }
      );
    },
  };

  return { api, isDemo: false };
});

beforeEach(() => {
  DraftStore.clearAll();
  h.snapshotsCalls.length = 0;
  h.applyCalls = 0;
  h.saveCalls = 0;
  h.saveFileCalls = 0;
  h.trashedPaths = [];
  h.lastSavedBytes = [];
  h.lastSavedRevision = "";
  h.noteCalls = {};
  h.noteBoundedCalls = [];
  h.noteMetadataCalls = [];
  h.noteMetaGone = [];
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
  h.trashGate = null;
  h.dailyGate = null;
  h.saveFileGate = null;
  h.fileGate = null;
  h.fileGateFor = null;
  h.noteGate = null;
  h.noteGateFor = null;
  h.fileBytes = {};
  h.dailyContent = "alpha\nbeta\ngamma\n";
  h.filePages = null;
  h.searchNotesResult = null;
  h.linkSettingsResult = null;
  h.linkSettingsGate = null;
  h.linkSettingsFails = false;
  h.filePageFailsOnce = false;
  h.noteMetaSize = {};
  h.fileTooLargeFor = "";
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
  await user.click(screen.getByRole("button", { name: "Review file restore" }));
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
    expect(screen.getByText(/Snapshots containing/).textContent).toContain(
      "notes/a.md",
    );
    expect(screen.getByRole("button", { name: /Before cleanup/ })).toBeTruthy();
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

  test("restore reconciliation re-runs metadata and refuses an oversized target before any bytes", async () => {
    const user = userEvent.setup();
    await openNoteHistory(user);
    h.noteMetaSize["notes/a.md"] = 9 * 1024 * 1024;
    const dialog = await openRestoreDialog(user);

    h.noteMetadataCalls = [];
    h.noteBoundedCalls = [];
    await user.click(
      within(dialog).getByRole("button", { name: "Restore file" }),
    );

    expect(
      await screen.findByText(/A new checkpoint records the restore/),
    ).toBeTruthy();
    // The fresh preflight refuses the grown target; no byte endpoint is asked.
    expect(h.noteMetadataCalls).toContain("notes/a.md");
    expect(h.noteBoundedCalls).toEqual([]);
    expect(h.noteCalls["notes/a.md"]).toBe(1);
  });

  test("restore reconciliation refuses a gone target before any byte request", async () => {
    const user = userEvent.setup();
    await openNoteHistory(user);
    h.noteMetaGone = ["notes/a.md"];
    const dialog = await openRestoreDialog(user);

    h.noteMetadataCalls = [];
    h.noteBoundedCalls = [];
    await user.click(
      within(dialog).getByRole("button", { name: "Restore file" }),
    );

    expect(
      await screen.findByText(/A new checkpoint records the restore/),
    ).toBeTruthy();
    expect(h.noteMetadataCalls).toContain("notes/a.md");
    expect(h.noteBoundedCalls).toEqual([]);
    expect(h.noteCalls["notes/a.md"]).toBe(1);
  });

  test("keeps a stale restore refusal visible and does not re-list", async () => {
    const user = userEvent.setup();
    h.applyFails = Object.assign(
      new Error(
        "Workspace files changed since this preview (including an addition); create a new preview.",
      ),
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

    await waitFor(() => expect(screen.getByText(/Saved to disk/)).toBeTruthy());
    expect((editor as HTMLTextAreaElement).value).toBe(
      "alpha\nbeta\ngamma\n D1 D2",
    );
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
    expect(DraftStore.hasUnsaved()).toBe(true);
    await waitFor(() => expect(reportDirty).toHaveBeenLastCalledWith(true));
  });

  test("a background save reconciles the retained draft against saved bytes", async () => {
    const user = userEvent.setup();
    h.saveGate = gate();
    const { rerender } = render(
      <XWorkspace reportDirty={() => {}} requestedPath={null} />,
    );
    await openNote(user);

    const editor = await screen.findByLabelText("Markdown editor");
    await user.type(editor, " D1");
    await user.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(h.saveCalls).toBe(1));

    // Revert while the save is pending: the retained value is older than the
    // submitted one, so clearing it would falsely drop global dirty state.
    fireEvent.change(editor, {
      target: { value: "alpha\nbeta\ngamma\n" },
    });
    rerender(<XWorkspace reportDirty={() => {}} requestedPath="notes/b.md" />);
    await screen.findByRole("heading", { name: "notes/b.md" });

    h.saveGate.resolve();
    await waitFor(() =>
      expect(DraftStore.get("note:notes/a.md")).toBe("alpha\nbeta\ngamma\n"),
    );
    expect(DraftStore.hasUnsaved()).toBe(true);

    await user.click(screen.getByRole("button", { name: "notes/a.md" }));
    await screen.findByRole("heading", { name: "notes/a.md" });
    const reopened = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    expect(reopened.value).toBe("alpha\nbeta\ngamma\n");
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
  });

  test("save reconciliation before leaving settlement keeps the retained draft globally dirty", async () => {
    const user = userEvent.setup();
    h.saveGate = gate();
    const { rerender } = render(
      <XWorkspace reportDirty={() => {}} requestedPath={null} />,
    );
    await openNote(user);

    const editor = await screen.findByLabelText("Markdown editor");
    await user.type(editor, " D1");
    await user.click(screen.getByRole("button", { name: "Save note" }));
    await waitFor(() => expect(h.saveCalls).toBe(1));
    fireEvent.change(editor, {
      target: { value: "alpha\nbeta\ngamma\n" },
    });

    // Queue B's read behind the save completion. The save callback must
    // reconcile before B settles, but its outer finally runs after B.
    h.noteGate = gate();
    h.noteGateFor = "notes/b.md";
    rerender(<XWorkspace reportDirty={() => {}} requestedPath="notes/b.md" />);
    await waitFor(() => expect(h.noteCalls["notes/b.md"]).toBe(1));

    await act(async () => {
      h.saveGate?.resolve();
      h.noteGate?.resolve();
    });
    await screen.findByRole("heading", { name: "notes/b.md" });

    await waitFor(() =>
      expect(DraftStore.get("note:notes/a.md")).toBe("alpha\nbeta\ngamma\n"),
    );
    // A is no longer the active editor, so only the global store can protect
    // this reverted-but-newer-than-disk text.
    expect(DraftStore.hasUnsaved()).toBe(true);

    await user.click(screen.getByRole("button", { name: "notes/a.md" }));
    await screen.findByRole("heading", { name: "notes/a.md" });
    const reopened = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    expect(reopened.value).toBe("alpha\nbeta\ngamma\n");
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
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

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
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

    expect(screen.getByRole("heading", { name: "notes/b.md" })).toBeTruthy();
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

    expect(screen.getByRole("heading", { name: "notes/b.md" })).toBeTruthy();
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
    rerender(<XWorkspace reportDirty={() => {}} requestedPath="notes/b.md" />);
    h.renameGate.resolve();
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "notes/b.md" })).toBeTruthy(),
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
    render(<XWorkspace reportDirty={() => {}} requestedPath="README.txt" />);

    expect(
      await screen.findByRole("heading", { name: "README.txt" }),
    ).toBeTruthy();
    expect(
      (
        (await screen.findByLabelText(
          "Text file editor",
        )) as HTMLTextAreaElement
      ).value,
    ).toBe("hello");
  });

  test("keeps text typed during a pending note switch", async () => {
    const user = userEvent.setup();
    h.noteGate = gate();
    h.noteGateFor = "notes/b.md";
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "notes/b.md" }));
    await waitFor(() => expect(h.noteCalls["notes/b.md"]).toBe(1));

    const editor = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    await user.type(editor, " typed during switch");
    h.noteGate.resolve();

    expect(
      await screen.findByRole("heading", { name: "notes/b.md" }),
    ).toBeTruthy();
    expect(DraftStore.get("note:notes/a.md")).toContain("typed during switch");
    expect(DraftStore.hasUnsaved()).toBe(true);

    await openNote(user, "notes/a.md");
    expect(
      (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
    ).toContain("typed during switch");
  });

  test("keeps text typed during a pending Today's-note load", async () => {
    const user = userEvent.setup();
    h.dailyGate = gate();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Today's note" }));
    const editor = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    await user.type(editor, " typed during daily");
    h.dailyGate.resolve();

    expect(
      await screen.findByRole("heading", { name: "Daily/2026-12-08.md" }),
    ).toBeTruthy();
    expect(DraftStore.get("note:notes/a.md")).toContain("typed during daily");
    expect(DraftStore.hasUnsaved()).toBe(true);
  });

  test("keeps text typed during a pending rename under the new identity", async () => {
    const user = userEvent.setup();
    h.renameGate = gate();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Rename / move" }));
    const input = screen.getByLabelText("New path");
    await user.clear(input);
    await user.type(input, "notes/renamed.md");
    await user.click(screen.getByRole("button", { name: "Apply rename" }));

    const editor = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    await user.type(editor, " typed during rename");
    h.renameGate.resolve();

    expect(
      await screen.findByRole("heading", { name: "notes/renamed.md" }),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
    ).toContain("typed during rename");
    expect(DraftStore.get("note:notes/renamed.md")).toContain(
      "typed during rename",
    );
    expect(DraftStore.hasUnsaved()).toBe(true);
  });

  test("keeps text typed during a pending trash request", async () => {
    const user = userEvent.setup();
    h.trashGate = gate();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Move to trash" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Move to trash" }),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const editor = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    await user.type(editor, " typed during trash");
    h.trashGate.resolve();

    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "notes/a.md" })).toBeNull(),
    );
    expect(DraftStore.get("note:notes/a.md")).toContain("typed during trash");
    expect(DraftStore.hasUnsaved()).toBe(true);
  });

  test("a delayed note read does not navigate after leaving Notes", async () => {
    const user = userEvent.setup();
    h.noteGate = gate();
    h.noteGateFor = "notes/b.md";
    const { rerender } = render(
      <div data-testid="surface" hidden={false}>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "notes/b.md" }));
    await waitFor(() => expect(h.noteCalls["notes/b.md"]).toBe(1));
    const editor = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    await user.type(editor, " surface draft");

    window.history.replaceState({}, "", "/?surface=Projects");
    rerender(
      <div data-testid="surface" hidden>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.noteGate.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(new URL(window.location.href).searchParams.get("surface")).toBe(
      "Projects",
    );
    // The page title shows the file name; the path stays on the heading's
    // accessible name, which is what identifies the note here.
    expect(
      document.querySelector(".editor-title h2")?.getAttribute("aria-label"),
    ).toBe("notes/a.md");
    expect(DraftStore.get("note:notes/a.md")).toContain("surface draft");
    expect(DraftStore.hasUnsaved()).toBe(true);
  });

  test("a delayed Today's-note load does not navigate after leaving Notes", async () => {
    const user = userEvent.setup();
    h.dailyGate = gate();
    const { rerender } = render(
      <div data-testid="surface" hidden={false}>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Today's note" }));
    const editor = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    await user.type(editor, " daily surface draft");

    window.history.replaceState({}, "", "/?surface=Projects");
    rerender(
      <div data-testid="surface" hidden>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.dailyGate.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(new URL(window.location.href).searchParams.get("surface")).toBe(
      "Projects",
    );
    // The page title shows the file name; the path stays on the heading's
    // accessible name, which is what identifies the note here.
    expect(
      document.querySelector(".editor-title h2")?.getAttribute("aria-label"),
    ).toBe("notes/a.md");
    expect(DraftStore.get("note:notes/a.md")).toContain("daily surface draft");
  });

  test("a delayed rename does not navigate after leaving Notes", async () => {
    const user = userEvent.setup();
    h.renameGate = gate();
    const { rerender } = render(
      <div data-testid="surface" hidden={false}>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Rename / move" }));
    const input = screen.getByLabelText("New path");
    await user.clear(input);
    await user.type(input, "notes/renamed.md");
    await user.click(screen.getByRole("button", { name: "Apply rename" }));
    const editor = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    await user.type(editor, " rename surface draft");

    window.history.replaceState({}, "", "/?surface=Projects");
    rerender(
      <div data-testid="surface" hidden>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.renameGate.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(new URL(window.location.href).searchParams.get("surface")).toBe(
      "Projects",
    );
    expect(DraftStore.get("note:notes/renamed.md")).toContain(
      "rename surface draft",
    );

    rerender(
      <div data-testid="surface" hidden={false}>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await screen.findByRole("heading", { name: "notes/renamed.md" });
    const reconciled = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    expect(reconciled.value).toContain("rename surface draft");
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
  });

  test("rename reconciles the mounted identity when the user returns before it resolves", async () => {
    const user = userEvent.setup();
    h.renameGate = gate();
    const { rerender } = render(
      <div data-testid="surface" hidden={false}>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Rename / move" }));
    const input = screen.getByLabelText("New path");
    await user.clear(input);
    await user.type(input, "notes/renamed.md");
    await user.click(screen.getByRole("button", { name: "Apply rename" }));
    const editor = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    await user.type(editor, " typed before returning");

    window.history.replaceState({}, "", "/?surface=Projects");
    rerender(
      <div data-testid="surface" hidden>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    rerender(
      <div data-testid="surface" hidden={false}>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    h.renameGate.resolve();
    await screen.findByRole("heading", { name: "notes/renamed.md" });
    expect(DraftStore.get("note:notes/renamed.md")).toContain(
      "typed before returning",
    );
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
    expect(new URL(window.location.href).searchParams.get("surface")).toBe(
      "Projects",
    );
  });

  test("a rename does not overwrite a note requested after returning to Notes", async () => {
    const user = userEvent.setup();
    h.renameGate = gate();
    h.noteGate = gate();
    h.noteGateFor = "notes/b.md";
    const { rerender } = render(
      <div data-testid="surface" hidden={false}>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Rename / move" }));
    const input = screen.getByLabelText("New path");
    await user.clear(input);
    await user.type(input, "notes/renamed.md");
    await user.click(screen.getByRole("button", { name: "Apply rename" }));
    window.history.replaceState({}, "", "/?surface=Projects");
    rerender(
      <div data-testid="surface" hidden>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    rerender(
      <div data-testid="surface" hidden={false}>
        <XWorkspace reportDirty={() => {}} requestedPath="notes/b.md" />
      </div>,
    );
    await waitFor(() => expect(h.noteCalls["notes/b.md"]).toBe(1));
    h.renameGate.resolve();
    h.noteGate?.resolve();
    await screen.findByRole("heading", { name: "notes/b.md" });
    expect(
      screen.queryByRole("heading", { name: "notes/renamed.md" }),
    ).toBeNull();
  });

  test("a delayed trash does not navigate after leaving Notes", async () => {
    const user = userEvent.setup();
    h.trashGate = gate();
    const { rerender } = render(
      <div data-testid="surface" hidden={false}>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Move to trash" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Move to trash" }),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const editor = screen.getByLabelText(
      "Markdown editor",
    ) as HTMLTextAreaElement;
    await user.type(editor, " trash surface draft");

    window.history.replaceState({}, "", "/?surface=Projects");
    rerender(
      <div data-testid="surface" hidden>
        <XWorkspace reportDirty={() => {}} requestedPath={null} />
      </div>,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.trashGate.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(new URL(window.location.href).searchParams.get("surface")).toBe(
      "Projects",
    );
    expect(DraftStore.get("note:notes/a.md")).toContain("trash surface draft");
  });

  test("trash confirmation targets the note it displayed, not a later selection", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <XWorkspace reportDirty={() => {}} requestedPath={null} />,
    );
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Move to trash" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("notes/a.md");

    rerender(<XWorkspace reportDirty={() => {}} requestedPath="notes/b.md" />);
    await waitFor(() => expect(h.noteCalls["notes/b.md"]).toBe(1));
    // The modal hides the canvas from the a11y tree, so read the heading's
    // accessible name (the path) directly.
    expect(
      document.querySelector(".editor-title h2")?.getAttribute("aria-label"),
    ).toBe("notes/b.md");
    expect(dialog.textContent).toContain("notes/a.md");

    await user.click(
      within(dialog).getByRole("button", { name: "Move to trash" }),
    );
    await waitFor(() => expect(h.trashedPaths).toEqual(["notes/a.md"]));
    expect(h.trashedPaths).not.toContain("notes/b.md");
    await screen.findByRole("heading", { name: "notes/b.md" });
  });

  test("preserves a UTF-8 BOM and CRLF bytes through the text editor", async () => {
    const user = userEvent.setup();
    h.workspaceFiles = [
      {
        path: "bom.txt",
        kind: "text",
        revision: "rev-bom",
        size: 7,
        mediaType: "text/plain",
      },
    ];
    h.fileBytes["bom.txt"] = new Uint8Array([
      0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a, 0x62,
    ]);
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await user.click(await screen.findByRole("button", { name: "bom.txt" }));
    const editor = await screen.findByLabelText("Text file editor");
    await user.type(editor, "c");
    await user.click(screen.getByRole("button", { name: "Save file" }));
    await waitFor(() => expect(h.saveFileCalls).toBe(1));

    expect(h.lastSavedRevision).toBe("rev-bom");
    expect(h.lastSavedBytes).toEqual([
      0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a, 0x62, 0x63,
    ]);
  });

  test("rejects an oversize paste by encoded bytes and keeps the draft", async () => {
    const user = userEvent.setup();
    h.workspaceFiles = [
      {
        path: "wide.txt",
        kind: "text",
        revision: "rev-wide",
        size: 5,
        mediaType: "text/plain",
      },
    ];
    h.general = { "wide.txt": "hello" };
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await user.click(await screen.findByRole("button", { name: "wide.txt" }));
    const editor = (await screen.findByLabelText(
      "Text file editor",
    )) as HTMLTextAreaElement;
    const tooWide = "é".repeat(300_000);
    fireEvent.change(editor, { target: { value: tooWide } });
    await user.click(screen.getByRole("button", { name: "Save file" }));

    expect(h.saveFileCalls).toBe(0);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/above the .*text-edit limit/i);
    expect(alert.textContent).toMatch(/draft was kept/i);
    expect(editor.value).toBe(tooWide);
    expect(DraftStore.get("file:wide.txt")).toBe(tooWide);
    expect(DraftStore.hasUnsaved()).toBe(true);
  });

  test("refuses to edit a text file with mixed newline styles", async () => {
    h.workspaceFiles = [
      {
        path: "mixed.txt",
        kind: "text",
        revision: "rev-mixed",
        size: 6,
        mediaType: "text/plain",
      },
    ];
    h.fileBytes["mixed.txt"] = new TextEncoder().encode("a\r\nb\nc");
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "mixed.txt" }));
    expect(await screen.findByText(/Text editing unavailable/i)).toBeTruthy();
    expect(screen.queryByLabelText("Text file editor")).toBeNull();
    expect(screen.getByText(/mixes LF and CRLF/i)).toBeTruthy();
  });

  test("keeps text typed while a plain-file save is in flight", async () => {
    const user = userEvent.setup();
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
    h.saveFileGate = gate();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await user.click(await screen.findByRole("button", { name: "README.txt" }));
    const editor = (await screen.findByLabelText(
      "Text file editor",
    )) as HTMLTextAreaElement;
    await user.type(editor, " A");
    await user.click(screen.getByRole("button", { name: "Save file" }));
    await waitFor(() => expect(h.saveFileCalls).toBe(1));
    await user.type(editor, " B");
    h.saveFileGate.resolve();

    await waitFor(() =>
      expect(screen.queryByText(/Saved to disk/)).toBeTruthy(),
    );
    expect(h.lastSavedBytes).toEqual(
      Array.from(new TextEncoder().encode("hello A")),
    );
    expect(editor.value).toBe("hello A B");
    expect(DraftStore.get("file:README.txt")).toBe("hello A B");
    expect(DraftStore.hasUnsaved()).toBe(true);
  });

  test("plain-file save reconciliation before leaving keeps global dirty", async () => {
    const user = userEvent.setup();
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
    h.saveFileGate = gate();
    const { rerender } = render(
      <XWorkspace reportDirty={() => {}} requestedPath={null} />,
    );

    await user.click(await screen.findByRole("button", { name: "README.txt" }));
    const editor = (await screen.findByLabelText(
      "Text file editor",
    )) as HTMLTextAreaElement;
    await user.type(editor, " A");
    await user.click(screen.getByRole("button", { name: "Save file" }));
    await waitFor(() => expect(h.saveFileCalls).toBe(1));
    fireEvent.change(editor, { target: { value: "hello" } });

    h.noteGate = gate();
    h.noteGateFor = "notes/b.md";
    rerender(<XWorkspace reportDirty={() => {}} requestedPath="notes/b.md" />);
    await waitFor(() => expect(h.noteCalls["notes/b.md"]).toBe(1));
    await act(async () => {
      h.saveFileGate?.resolve();
      h.noteGate?.resolve();
    });
    await screen.findByRole("heading", { name: "notes/b.md" });

    expect(DraftStore.get("file:README.txt")).toBe("hello");
    expect(DraftStore.hasUnsaved()).toBe(true);
    await user.click(screen.getByRole("button", { name: "README.txt" }));
    const reopened = (await screen.findByLabelText(
      "Text file editor",
    )) as HTMLTextAreaElement;
    expect(reopened.value).toBe("hello");
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
  });

  test("reveals new-note and new-folder forms in the focused editor pane", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <XWorkspace reportDirty={() => {}} requestedPath={null} />,
    );
    const section = container.querySelector("section.x-workspace");
    expect(section?.getAttribute("data-mobile-pane")).toBe("files");

    const newNote = screen.getByRole("button", { name: "New note" });
    newNote.focus();
    await user.click(newNote);
    expect(section?.getAttribute("data-mobile-pane")).toBe("editor");
    const noteForm = screen.getByLabelText("Note path").closest("form")!;
    await user.click(within(noteForm).getByRole("button", { name: "Cancel" }));
    expect(section?.getAttribute("data-mobile-pane")).toBe("files");
    await waitFor(() => expect(document.activeElement).toBe(newNote));

    const newFolder = screen.getByRole("button", { name: "New folder" });
    newFolder.focus();
    await user.click(newFolder);
    expect(section?.getAttribute("data-mobile-pane")).toBe("editor");
    const folderForm = screen.getByLabelText("Folder path").closest("form")!;
    await user.click(
      within(folderForm).getByRole("button", { name: "Cancel" }),
    );
    expect(section?.getAttribute("data-mobile-pane")).toBe("files");
    await waitFor(() => expect(document.activeElement).toBe(newFolder));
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
    const editor = screen.getByLabelText(
      "Text file editor",
    ) as HTMLTextAreaElement;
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
    expect(screen.queryByRole("img", { name: "evil.svg" })).toBeNull();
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

    expect(await screen.findByRole("img", { name: "diagram" })).toBeTruthy();
  });
});

describe("Notes bounded reads, search caps, paging and link settings", () => {
  test("shows note-content search caps, truncation and skipped-path warnings", async () => {
    const user = userEvent.setup();
    h.searchNotesResult = {
      scope: "note-contents",
      query: "alpha",
      hits: [{ path: "notes/a.md", line: 1, snippet: "alpha" }],
      truncated: true,
      limit: 40,
      filesScanned: 3,
      bytesRead: 2048,
      caps: { hits: 40, files: 2000, fileBytes: 1048576, totalBytes: 16777216 },
      warnings: [
        { path: "huge.md", reason: "too-large" },
        { path: "locked.md", reason: "unreadable" },
      ],
    };
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await user.type(screen.getByLabelText("Search note contents"), "alpha");
    expect(await screen.findByText(/not proven complete/i)).toBeTruthy();
    expect(screen.getByText(/Scanned 3 notes/)).toBeTruthy();
    expect(screen.getByText(/huge\.md/)).toBeTruthy();
    expect(screen.getByText(/locked\.md/)).toBeTruthy();
    expect(screen.getByText(/too large to scan/i)).toBeTruthy();
  });

  test("labels a complete search honestly without a truncation claim", async () => {
    const user = userEvent.setup();
    h.searchNotesResult = {
      scope: "note-contents",
      query: "alpha",
      hits: [{ path: "notes/a.md", line: 1, snippet: "alpha" }],
      truncated: false,
      limit: 40,
      filesScanned: 1,
      bytesRead: 32,
      caps: { hits: 40, files: 2000, fileBytes: 1048576, totalBytes: 16777216 },
      warnings: [],
    };
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await user.type(screen.getByLabelText("Search note contents"), "alpha");
    expect(await screen.findByText(/Scanned 1 note/)).toBeTruthy();
    expect(screen.queryByText(/not proven complete/i)).toBeNull();
  });

  test("loads workspace files in bounded pages with visible continuation", async () => {
    const user = userEvent.setup();
    const file = (path: string) => ({
      path,
      kind: "text" as const,
      revision: `rev-${path}`,
      size: 1,
      mediaType: "text/plain",
    });
    h.filePages = [
      {
        files: [file("first.txt")],
        nextCursor: "1",
        warnings: [{ path: "locked-dir", reason: "unreadable" }],
      },
      { files: [file("second.txt")], nextCursor: null, warnings: [] },
    ];
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    expect(
      await screen.findByRole("button", { name: "first.txt" }),
    ).toBeTruthy();
    expect(screen.getByText(/Loaded 1 workspace file/)).toBeTruthy();
    expect(screen.getByText(/locked-dir/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Load more files" }));
    expect(
      await screen.findByRole("button", { name: "second.txt" }),
    ).toBeTruthy();
    expect(screen.getByText(/Loaded 2 workspace files/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Load more files" }),
    ).toBeNull();
  });

  test("shows the authoritative Obsidian link format used for the preview", async () => {
    const user = userEvent.setup();
    h.linkSettingsResult = {
      workspaceId: "x-canonical",
      useMarkdownLinks: true,
      newLinkFormat: "relative",
      source: "obsidian",
      detail: "Read from the workspace .obsidian/app.json settings.",
    };
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Preview" }));

    expect(
      await screen.findByText(/source-relative Markdown links/),
    ).toBeTruthy();
    expect(screen.getByText(/Obsidian settings/)).toBeTruthy();
  });

  test("does not claim vault settings when only documented defaults apply", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openNote(user);
    await user.click(screen.getByRole("button", { name: "Preview" }));

    expect(await screen.findByText(/documented defaults/)).toBeTruthy();
    expect(
      screen.queryByText(
        /Links resolve with this workspace's Obsidian settings/,
      ),
    ).toBeNull();
  });

  test("refuses to read a note above the note-read limit and shows size and limit", async () => {
    const user = userEvent.setup();
    h.noteMetaSize["notes/a.md"] = 9 * 1024 * 1024;
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await user.click(await screen.findByRole("button", { name: "notes/a.md" }));
    expect(
      await screen.findByRole("heading", { name: "notes/a.md" }),
    ).toBeTruthy();
    expect(screen.getByText(/9\.0 MB/)).toBeTruthy();
    expect(screen.getByText(/8\.0 MB note-read limit/)).toBeTruthy();
    expect(h.noteCalls["notes/a.md"]).toBeUndefined();
  });

  test("shows the server size and limit when a bounded file read returns 413", async () => {
    const user = userEvent.setup();
    h.fileTooLargeFor = "grown.txt";
    h.workspaceFiles = [
      {
        path: "grown.txt",
        kind: "text",
        revision: "rev-grown",
        size: 10,
        mediaType: "text/plain",
      },
    ];
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await user.click(await screen.findByRole("button", { name: "grown.txt" }));
    expect(await screen.findByText(/Preview limit reached/)).toBeTruthy();
    expect(screen.getByText(/683\.6 KB/)).toBeTruthy();
    expect(screen.getByText(/512\.0 KB/)).toBeTruthy();
  });
});

describe("Link settings availability, continuation retry", () => {
  function seedRootPlanOnly(): void {
    h.entries = [
      { path: "Daily/Today.md", kind: "file" },
      { path: "Plan.md", kind: "file" },
    ];
    h.noteContents["Daily/Today.md"] = "See [[Plan]].\n";
  }

  test("an unavailable link-format read never opens a wrong existing note", async () => {
    const user = userEvent.setup();
    seedRootPlanOnly();
    h.linkSettingsFails = true;
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await openNote(user, "Daily/Today.md");
    await user.click(screen.getByRole("button", { name: "Preview" }));

    expect(
      await screen.findByText(/link settings are unavailable/i),
    ).toBeTruthy();
    // The only candidate is the vault-root note, which is not what the
    // relative-format vault meant: an unknown format must not resolve it.
    expect(screen.queryByRole("link", { name: "Plan" })).toBeNull();
    expect(screen.getByTitle(/Unresolved note: Plan/)).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Daily/Today.md" }),
    ).toBeTruthy();

    // The retry is truthful: once the settings read succeeds, the same link
    // resolves under the vault's actual format.
    h.linkSettingsFails = false;
    h.linkSettingsResult = {
      workspaceId: "x-canonical",
      useMarkdownLinks: false,
      newLinkFormat: "shortest",
      source: "obsidian",
      detail: "Read from the workspace .obsidian/app.json settings.",
    };
    await user.click(
      screen.getByRole("button", { name: "Retry link settings" }),
    );
    const link = await screen.findByRole("link", { name: "Plan" });
    await user.click(link);
    expect(
      await screen.findByRole("heading", { name: "Plan.md" }),
    ).toBeTruthy();
  });

  test("a pending link-format read keeps unqualified links inert", async () => {
    const user = userEvent.setup();
    seedRootPlanOnly();
    h.linkSettingsGate = gate();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    await openNote(user, "Daily/Today.md");
    await user.click(screen.getByRole("button", { name: "Preview" }));

    expect(
      screen.getByText(/Checking this workspace's Obsidian link settings/i),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Plan" })).toBeNull();

    h.linkSettingsGate.resolve();
    expect(await screen.findByRole("link", { name: "Plan" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Daily/Today.md" }),
    ).toBeTruthy();
  });

  test("retrying a failed continuation keeps loaded rows and appends", async () => {
    const user = userEvent.setup();
    const file = (path: string) => ({
      path,
      kind: "text" as const,
      revision: `rev-${path}`,
      size: 1,
      mediaType: "text/plain",
    });
    h.filePages = [
      { files: [file("first.txt")], nextCursor: "1", warnings: [] },
      { files: [file("second.txt")], nextCursor: null, warnings: [] },
    ];
    h.filePageFailsOnce = true;
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);

    expect(
      await screen.findByRole("button", { name: "first.txt" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Load more files" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("the listing stalled");

    await user.click(screen.getByRole("button", { name: "Retry file list" }));
    expect(
      await screen.findByRole("button", { name: "second.txt" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "first.txt" })).toBeTruthy();
    expect(screen.getByText(/Loaded 2 workspace files/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Load more files" }),
    ).toBeNull();
  });
});
