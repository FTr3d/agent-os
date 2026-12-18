// @vitest-environment jsdom
/**
 * Integration regressions for the overlap of the two adopted surfaces: the
 * bounded/paged Notes reads (UI adoption A) read inside Base's workspace+path
 * identity model (repository destination wiring). Neither branch's own suite
 * covers both together, so these tests deliberately use two workspaces with a
 * paged listing, listing warnings and bounded byte reads at the same time.
 */
import React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { WorkspaceFile } from "../../shared/types";

type Gate = { promise: Promise<void>; resolve: () => void };

function gate(): Gate {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const w = vi.hoisted(() => ({
  files: {} as Record<string, WorkspaceFile[]>,
  text: {} as Record<string, string>,
  pages: {} as Record<
    string,
    {
      files: WorkspaceFile[];
      nextCursor: string | null;
      warnings: { path: string; reason: string }[];
    }[]
  >,
  filesPageCalls: [] as {
    workspaceId: string;
    cursor?: string;
    limit?: number;
  }[],
  fileCalls: [] as string[],
  fileBoundedCalls: [] as string[],
  fileMetadataCalls: [] as string[],
  noteCalls: [] as string[],
  noteBoundedCalls: [] as string[],
  noteMetadataCalls: [] as string[],
  searchNotesCalls: [] as string[],
  dailyCalls: 0,
  trashCalls: 0,
  restoreCalls: 0,
  entriesCalls: 0,
  trashListCalls: 0,
  filesPageGate: null as null | Gate,
  filesPageGateFor: null as null | string,
  filesPageFailOnce: [] as string[],
}));

vi.mock("../../src/client/api", () => {
  const encoder = new TextEncoder();

  const meta = (workspaceId: string, path: string): WorkspaceFile =>
    (w.files[workspaceId] ?? []).find(
      (file: WorkspaceFile) => file.path === path,
    ) ?? {
      path,
      kind: "text" as const,
      revision: `rev-${workspaceId}-${path}`,
      size: encoder.encode(w.text[`${workspaceId}:${path}`] ?? "").length,
      mediaType: "text/plain",
    };

  const contents = (workspaceId: string, path: string) => ({
    file: { ...meta(workspaceId, path) },
    bytes: encoder.encode(w.text[`${workspaceId}:${path}`] ?? ""),
  });

  const api = {
    entries: async () => {
      w.entriesCalls += 1;
      return [];
    },
    trashList: async () => {
      w.trashListCalls += 1;
      return [];
    },
    note: async (path: string) => {
      w.noteCalls.push(path);
      return {
        path,
        content: w.text[`note:${path}`] ?? "CANONICAL bytes",
        revision: `rev-note-${path}`,
      };
    },
    noteBounded: async (path: string, maxBytes: number) => {
      w.noteBoundedCalls.push(`${path}@${maxBytes}`);
      return {
        path,
        content: w.text[`note:${path}`] ?? "CANONICAL bytes",
        revision: `rev-note-${path}`,
      };
    },
    noteMetadata: async (path: string) => {
      w.noteMetadataCalls.push(path);
      return {
        path,
        size: encoder.encode(w.text[`note:${path}`] ?? "").length,
        revision: `rev-note-${path}`,
        revisionDeferred: false,
        mediaType: "text/markdown" as const,
      };
    },
    save: async (note: { path: string }, content: string) => ({
      path: note.path,
      content,
      revision: "rev-saved-note",
    }),
    create: async (path: string) => ({
      path,
      content: "",
      revision: "rev-created",
    }),
    folder: async () => ({}),
    rename: async (note: { path: string }, to: string) => ({
      path: to,
      content: w.text[`note:${note.path}`] ?? "",
      revision: "rev-renamed",
    }),
    trash: async (note: { path: string }) => {
      w.trashCalls += 1;
      return {
        ...note,
        id: "trash-1",
        deletedAt: "2026-12-08T00:00:00.000Z",
      };
    },
    restore: async (id: string) => {
      w.restoreCalls += 1;
      return { path: "restored.md", content: "", revision: id };
    },
    daily: async () => {
      w.dailyCalls += 1;
      return {
        path: "Daily/2026-12-08.md",
        content: "",
        revision: "rev-daily",
      };
    },
    workspace: async () => ({
      id: "x-canonical",
      name: "Studio",
      root: "/workspace",
      excludes: [],
      dailyPattern: "Daily/YYYY-MM-DD.md",
      dailyPath: "Daily/2026-12-08.md",
    }),
    filesPage: async (
      workspaceId: string,
      options: { cursor?: string; limit?: number } = {},
    ) => {
      w.filesPageCalls.push({
        workspaceId,
        ...(options.cursor ? { cursor: options.cursor } : {}),
        ...(options.limit ? { limit: options.limit } : {}),
      });
      if (w.filesPageGate && w.filesPageGateFor === workspaceId) {
        await w.filesPageGate.promise;
      }
      if (w.filesPageFailOnce.includes(workspaceId)) {
        w.filesPageFailOnce = w.filesPageFailOnce.filter(
          (id: string) => id !== workspaceId,
        );
        throw new Error("workspace listing unavailable");
      }
      const pages = w.pages[workspaceId];
      if (pages) {
        const index = options.cursor ? Number(options.cursor) : 0;
        const page = pages[Math.min(index, pages.length - 1)];
        const next = index + 1 < pages.length ? String(index + 1) : null;
        return {
          files: page.files.map((file) => ({ ...file })),
          nextCursor: next,
          warnings: page.warnings.map((warning) => ({ ...warning })),
        };
      }
      return {
        files: (w.files[workspaceId] ?? []).map((file) => ({ ...file })),
        nextCursor: null,
        warnings: [],
      };
    },
    file: async (workspaceId: string, path: string) => {
      w.fileCalls.push(`${workspaceId}:${path}`);
      return contents(workspaceId, path);
    },
    fileBounded: async (
      workspaceId: string,
      path: string,
      maxBytes: number,
    ) => {
      w.fileBoundedCalls.push(`${workspaceId}:${path}@${maxBytes}`);
      return { ...contents(workspaceId, path), readLimit: maxBytes };
    },
    fileMetadata: async (workspaceId: string, path: string) => {
      w.fileMetadataCalls.push(`${workspaceId}:${path}`);
      const file = meta(workspaceId, path);
      return {
        path: file.path,
        kind: file.kind,
        size: file.size,
        mediaType: file.mediaType,
        revision: file.revision,
        revisionDeferred: false,
      };
    },
    saveWorkspaceFile: async (
      workspaceId: string,
      path: string,
      _revision: string,
      bytes: Uint8Array,
    ) => {
      const text = new TextDecoder().decode(bytes);
      w.text[`${workspaceId}:${path}`] = text;
      return { ...meta(workspaceId, path), revision: "rev-saved-file" };
    },
    search: async () => [],
    searchNotes: async (query: string) => {
      w.searchNotesCalls.push(query);
      return {
        scope: "note-contents" as const,
        query,
        hits: [],
        truncated: false,
        limit: 40,
        filesScanned: 0,
        bytesRead: 0,
        caps: {
          hits: 40,
          files: 2000,
          fileBytes: 1024 * 1024,
          totalBytes: 16 * 1024 * 1024,
        },
        warnings: [],
      };
    },
    linkSettings: async () => ({
      workspaceId: "x-canonical",
      useMarkdownLinks: false,
      newLinkFormat: "shortest" as const,
      source: "default" as const,
      detail:
        "No .obsidian/app.json was found; shortest wikilinks are assumed.",
    }),
    snapshots: async () => [],
    createSnapshot: async () => ({}),
    snapshotFile: async (_workspaceId: string, _id: string, path: string) =>
      contents(_workspaceId, path),
    snapshotFileMetadata: async (
      _workspaceId: string,
      _id: string,
      path: string,
    ) => ({
      path,
      kind: "text" as const,
      size: 1,
      mediaType: "text/plain",
      revision: `rev-${path}`,
      revisionDeferred: false,
    }),
    snapshotFileBounded: async (
      _workspaceId: string,
      _id: string,
      path: string,
      maxBytes: number,
    ) => ({ ...contents(_workspaceId, path), readLimit: maxBytes }),
    restorePreview: async () => ({}),
    applyRestore: async () => ({}),
    purgePreview: async () => ({}),
    purgeHistory: async () => ({}),
  };
  return { api, isDemo: false };
});

import { XWorkspace } from "../../src/components/workspace/XWorkspace";
import { DraftStore } from "../../src/app/drafts";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const TEXT_LIMIT = String(512 * 1024);

function file(
  workspaceId: string,
  path: string,
  text: string,
  kind: "text" | "binary" = "text",
): WorkspaceFile {
  const bytes = new TextEncoder().encode(text);
  w.text[`${workspaceId}:${path}`] = text;
  return {
    path,
    kind,
    revision: `rev-${workspaceId}-${path}`,
    size: bytes.length,
    mediaType: kind === "binary" ? "application/octet-stream" : "text/plain",
  };
}

function resetHarness() {
  w.files = {};
  w.text = {};
  w.pages = {};
  w.filesPageCalls = [];
  w.fileCalls = [];
  w.fileBoundedCalls = [];
  w.fileMetadataCalls = [];
  w.noteCalls = [];
  w.noteBoundedCalls = [];
  w.noteMetadataCalls = [];
  w.searchNotesCalls = [];
  w.dailyCalls = 0;
  w.trashCalls = 0;
  w.restoreCalls = 0;
  w.entriesCalls = 0;
  w.trashListCalls = 0;
  w.filesPageGate = null;
  w.filesPageGateFor = null;
  w.filesPageFailOnce = [];
}

beforeEach(() => {
  resetHarness();
  DraftStore.clearAll();
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  DraftStore.clearAll();
});

function view(selectedWorkspaceId: string | null) {
  return (
    <XWorkspace
      requestedPath={null}
      selectedWorkspaceId={selectedWorkspaceId}
    />
  );
}

test("a foreign Markdown path is read bounded under its own workspace id", async () => {
  const user = userEvent.setup();
  w.files["ws-beta"] = [file("ws-beta", "notes/readme.md", "B foreign bytes")];
  w.text["note:notes/readme.md"] = "CANONICAL bytes";

  render(view("ws-beta"));
  await user.click(
    await screen.findByRole("button", { name: "notes/readme.md" }),
  );

  await waitFor(() =>
    expect(w.fileBoundedCalls).toContain(
      `ws-beta:notes/readme.md@${TEXT_LIMIT}`,
    ),
  );
  expect(w.noteCalls).toEqual([]);
  expect(w.noteBoundedCalls).toEqual([]);
  expect(w.noteMetadataCalls).toEqual([]);
  expect(
    (screen.getByLabelText("Text file editor") as HTMLTextAreaElement).value,
  ).toBe("B foreign bytes");
  // The canonical entries/trash/listing never cover a foreign workspace.
  expect(w.entriesCalls).toBe(0);
  expect(w.trashListCalls).toBe(0);
});

test("an oversized foreign file is refused from metadata before any bytes", async () => {
  const user = userEvent.setup();
  const big = file("ws-beta", "notes/big.md", "small on disk");
  big.size = 900 * 1024;
  w.files["ws-beta"] = [big];

  render(view("ws-beta"));
  await user.click(await screen.findByRole("button", { name: "notes/big.md" }));

  expect(await screen.findByText("Preview limit reached")).toBeTruthy();
  expect(w.fileBoundedCalls).toEqual([]);
  expect(w.fileCalls).toEqual([]);
  expect(w.noteCalls).toEqual([]);
});

test("a foreign workspace pages its tree and keeps only its own rows", async () => {
  const user = userEvent.setup();
  w.pages["ws-beta"] = [
    {
      files: [file("ws-beta", "repo/one.txt", "one")],
      nextCursor: "1",
      warnings: [{ path: "repo/locked", reason: "unreadable" }],
    },
    {
      files: [file("ws-beta", "repo/two.txt", "two")],
      nextCursor: null,
      warnings: [],
    },
  ];
  w.files["x-canonical"] = [file("x-canonical", "canonical.txt", "canonical")];

  render(view("ws-beta"));
  expect(
    await screen.findByRole("button", { name: "repo/one.txt" }),
  ).toBeTruthy();
  expect(w.filesPageCalls).toEqual([{ workspaceId: "ws-beta", limit: 200 }]);
  expect(screen.getByText(/Loaded 1 workspace file/)).toBeTruthy();
  expect(screen.getByText(/repo\/locked/)).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Load more files" }));
  expect(
    await screen.findByRole("button", { name: "repo/two.txt" }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "repo/one.txt" })).toBeTruthy();
  // The listing is complete after the last page (no cursor): no count row.
  expect(screen.queryByText(/Loaded 2 workspace files/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Load more files" })).toBeNull();
  expect(w.filesPageCalls[1]).toEqual({
    workspaceId: "ws-beta",
    cursor: "1",
    limit: 200,
  });
  // A page of one workspace never mixes in another workspace's rows.
  expect(screen.queryByRole("button", { name: "canonical.txt" })).toBeNull();
  expect(w.searchNotesCalls).toEqual([]);
});

test("a page that resolves after the workspace switched is dropped", async () => {
  const user = userEvent.setup();
  w.files["x-canonical"] = [file("x-canonical", "canonical.txt", "canonical")];
  w.pages["ws-beta"] = [
    {
      files: [file("ws-beta", "late.txt", "late foreign row")],
      nextCursor: null,
      warnings: [{ path: "late/locked", reason: "unreadable" }],
    },
  ];
  w.filesPageGate = gate();
  w.filesPageGateFor = "ws-beta";

  const rendered = render(view("ws-beta"));
  await waitFor(() =>
    expect(w.filesPageCalls).toContainEqual({
      workspaceId: "ws-beta",
      limit: 200,
    }),
  );

  rendered.rerender(view("x-canonical"));
  expect(
    await screen.findByRole("button", { name: "canonical.txt" }),
  ).toBeTruthy();

  w.filesPageGate.resolve();
  await waitFor(() => expect(w.filesPageCalls).toHaveLength(2));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "late.txt" })).toBeNull(),
  );
  expect(screen.getByRole("button", { name: "canonical.txt" })).toBeTruthy();
  // The dropped page never became an error, a warning or an empty-success
  // listing under the newly selected workspace.
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText(/late\/locked/)).toBeNull();
  // Nothing about the foreign page reaches the canonical note API.
  expect(w.noteCalls).toEqual([]);
  expect(w.noteBoundedCalls).toEqual([]);
});

test("a failed foreign listing is a retryable error, never an empty workspace", async () => {
  const user = userEvent.setup();
  w.filesPageFailOnce = ["ws-beta"];
  w.files["ws-beta"] = [file("ws-beta", "repo/README.md", "hello")];

  render(view("ws-beta"));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Workspace files are unavailable");
  expect(screen.queryByText("No files in this workspace yet.")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Retry file list" }));
  expect(
    await screen.findByRole("button", { name: "repo/README.md" }),
  ).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  // The retry stayed bound to the workspace it was requested for.
  expect(w.filesPageCalls.every((call) => call.workspaceId === "ws-beta")).toBe(
    true,
  );
  expect(w.noteCalls).toEqual([]);
  expect(w.entriesCalls).toBe(0);
});

test("a foreign selection keeps canonical daily, trash, search and note calls inert", async () => {
  const user = userEvent.setup();
  w.files["ws-beta"] = [file("ws-beta", "repo/README.md", "hello")];

  const rendered = render(view("x-canonical"));
  await waitFor(() => expect(w.entriesCalls).toBeGreaterThan(0));
  const entriesBefore = w.entriesCalls;
  const trashBefore = w.trashListCalls;
  const trash = await screen.findByRole("button", { name: /^Archive/ });
  await user.click(trash);
  expect(trash.getAttribute("aria-pressed")).toBe("true");
  expect(w.dailyCalls).toBe(0);

  rendered.rerender(view("ws-beta"));
  expect(
    await screen.findByRole("button", { name: "repo/README.md" }),
  ).toBeTruthy();

  // Adoption reset the canonical trash view and never re-read canonical
  // entries/trash. None of the canonical-only entry points are offered.
  expect(
    screen.getByRole("button", { name: /^Notes/ }).getAttribute("aria-pressed"),
  ).toBe("true");
  expect(screen.queryByRole("button", { name: /^Archive/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Restore / })).toBeNull();
  expect(screen.queryByRole("button", { name: "Today's note" })).toBeNull();
  expect(screen.queryByPlaceholderText("Search")).toBeNull();

  expect(w.entriesCalls).toBe(entriesBefore);
  expect(w.trashListCalls).toBe(trashBefore);
  expect(w.dailyCalls).toBe(0);
  expect(w.trashCalls).toBe(0);
  expect(w.restoreCalls).toBe(0);
  expect(w.searchNotesCalls).toEqual([]);
  expect(w.noteCalls).toEqual([]);
  expect(w.noteBoundedCalls).toEqual([]);
});
