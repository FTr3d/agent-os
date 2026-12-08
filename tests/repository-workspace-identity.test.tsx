// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { WorkspaceFile } from "../shared/types";

type Gate = { promise: Promise<void>; resolve: () => void };

function gate(): Gate {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/**
 * Workspace-identity contract for XWorkspace. Two registered workspaces (the
 * canonical A and foreign B) deliberately share paths and revisions so a
 * path-only implementation cannot accidentally pass.
 */
const w = vi.hoisted(() => ({
  workspaceFails: false,
  files: {} as Record<string, WorkspaceFile[]>,
  text: {} as Record<string, string>,
  fileCalls: [] as string[],
  filesPageCalls: [] as string[],
  saveCalls: [] as {
    workspaceId: string;
    path: string;
    revision: string;
    text: string;
  }[],
  noteCalls: [] as string[],
  createCalls: [] as string[],
  trashCalls: [] as string[],
  dailyCalls: 0,
  entriesCalls: 0,
  trashListCalls: 0,
  fileGate: null as null | Gate,
  saveGate: null as null | Gate,
  filesPageGate: null as null | Gate,
  filesPageGateFor: null as null | string,
  filesPageFailOnce: [] as string[],
}));

vi.mock("../src/api", () => {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const meta = (workspaceId: string, path: string) =>
    (w.files[workspaceId] ?? []).find(
      (file: WorkspaceFile) => file.path === path,
    ) ?? {
      path,
      kind: "text" as const,
      revision: `rev-${workspaceId}-${path}`,
      size: 0,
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
    save: async (note: { path: string }, content: string) => {
      w.text[`note:${note.path}`] = content;
      return { path: note.path, content, revision: "rev-saved-note" };
    },
    create: async (path: string) => {
      w.createCalls.push(path);
      return { path, content: "", revision: "rev-created" };
    },
    folder: async () => ({}),
    rename: async (note: { path: string }, to: string) => ({
      path: to,
      content: w.text[`note:${note.path}`] ?? "",
      revision: "rev-renamed",
    }),
    trash: async (note: { path: string }) => {
      w.trashCalls.push(note.path);
      return {
        ...note,
        id: "trash-1",
        deletedAt: "2026-12-08T00:00:00.000Z",
      };
    },
    daily: async () => {
      w.dailyCalls += 1;
      return {
        path: "Daily/2026-12-08.md",
        content: "",
        revision: "rev-daily",
      };
    },
    workspace: async () => {
      if (w.workspaceFails) throw new Error("Canonical discovery failed");
      return {
        id: "x-canonical",
        name: "Studio",
        root: "/workspace",
        excludes: [],
        dailyPattern: "Daily/YYYY-MM-DD.md",
        dailyPath: "Daily/2026-12-08.md",
      };
    },
    filesPage: async (workspaceId: string) => {
      w.filesPageCalls.push(workspaceId);
      if (w.filesPageGate && w.filesPageGateFor === workspaceId) {
        await w.filesPageGate.promise;
      }
      if (w.filesPageFailOnce.includes(workspaceId)) {
        w.filesPageFailOnce = w.filesPageFailOnce.filter(
          (id: string) => id !== workspaceId,
        );
        throw new Error("Workspace listing unavailable");
      }
      return {
        files: (w.files[workspaceId] ?? []).map((file: WorkspaceFile) => ({
          ...file,
        })),
        nextCursor: null,
        warnings: [],
      };
    },
    files: async (workspaceId: string) =>
      (w.files[workspaceId] ?? []).map((file: WorkspaceFile) => ({ ...file })),
    file: async (workspaceId: string, path: string) => {
      w.fileCalls.push(`${workspaceId}:${path}`);
      if (w.fileGate) await w.fileGate.promise;
      return contents(workspaceId, path);
    },
    saveWorkspaceFile: async (
      workspaceId: string,
      path: string,
      revision: string,
      bytes: Uint8Array,
    ) => {
      const text = decoder.decode(bytes);
      w.saveCalls.push({ workspaceId, path, revision, text });
      if (w.saveGate) await w.saveGate.promise;
      w.text[`${workspaceId}:${path}`] = text;
      const updated: WorkspaceFile = {
        ...meta(workspaceId, path),
        revision: `rev-next-${workspaceId}`,
        size: bytes.length,
      };
      w.files[workspaceId] = (w.files[workspaceId] ?? []).map(
        (file: WorkspaceFile) => (file.path === path ? updated : file),
      );
      return updated;
    },
    search: async () => [],
    snapshots: async () => [],
    createSnapshot: async () => ({}),
    snapshotFile: async (_workspaceId: string, _id: string, path: string) =>
      contents(_workspaceId, path),
    restorePreview: async () => ({}),
    applyRestore: async () => ({}),
    purgePreview: async () => ({}),
    purgeHistory: async () => ({}),
  };
  return { api, isDemo: false };
});

import { XWorkspace } from "../src/components/XWorkspace";
import { DraftStore } from "../src/drafts";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function file(
  workspaceId: string,
  path: string,
  text: string,
  revision = `rev-${workspaceId}-${path}`,
): WorkspaceFile {
  const bytes = new TextEncoder().encode(text);
  w.text[`${workspaceId}:${path}`] = text;
  return {
    path,
    kind: "text",
    revision,
    size: bytes.length,
    mediaType: "text/plain",
  };
}

function resetHarness() {
  w.workspaceFails = false;
  w.files = {};
  w.text = {};
  w.fileCalls = [];
  w.filesPageCalls = [];
  w.saveCalls = [];
  w.noteCalls = [];
  w.createCalls = [];
  w.trashCalls = [];
  w.dailyCalls = 0;
  w.entriesCalls = 0;
  w.trashListCalls = 0;
  w.fileGate = null;
  w.saveGate = null;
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

function view(props: {
  selectedWorkspaceId: string | null;
  requestedPath?: string | null;
  revealPath?: string | null;
  reportDirty?: (dirty: boolean) => void;
}) {
  return (
    <XWorkspace
      reportDirty={props.reportDirty ?? (() => {})}
      requestedPath={props.requestedPath ?? null}
      selectedWorkspaceId={props.selectedWorkspaceId}
      revealPath={props.revealPath ?? null}
    />
  );
}

test("A/B same path keeps separate drafts, bytes and URL identity", async () => {
  const user = userEvent.setup();
  const reportDirty = vi.fn();
  w.files["x-canonical"] = [file("x-canonical", "same.txt", "alpha A")];
  w.files["ws-beta"] = [file("ws-beta", "same.txt", "beta B")];

  const rendered = render(
    view({ selectedWorkspaceId: "x-canonical", reportDirty }),
  );
  await user.click(await screen.findByRole("button", { name: "same.txt" }));
  const editor = (await screen.findByLabelText(
    "Text file editor",
  )) as HTMLTextAreaElement;
  expect(editor.value).toBe("alpha A");
  await user.type(editor, " edited");
  expect(DraftStore.get("file:same.txt")).toBe("alpha A edited");
  expect(reportDirty).toHaveBeenLastCalledWith(true);

  rendered.rerender(view({ selectedWorkspaceId: "ws-beta", reportDirty }));
  await waitFor(() =>
    expect(screen.queryByLabelText("Text file editor")).toBeNull(),
  );
  await waitFor(() => expect(w.filesPageCalls).toContain("ws-beta"));
  await user.click(await screen.findByRole("button", { name: "same.txt" }));
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Text file editor") as HTMLTextAreaElement).value,
    ).toBe("beta B"),
  );
  expect(w.fileCalls).toContain("ws-beta:same.txt");
  expect(DraftStore.get("file:ws-beta:same.txt")).toBeUndefined();
  const foreignUrl = new URL(window.location.href);
  expect(foreignUrl.searchParams.get("workspaceId")).toBe("ws-beta");
  expect(foreignUrl.searchParams.get("path")).toBe("same.txt");

  rendered.rerender(view({ selectedWorkspaceId: "x-canonical", reportDirty }));
  await waitFor(() =>
    expect(screen.queryByLabelText("Text file editor")).toBeNull(),
  );
  await user.click(await screen.findByRole("button", { name: "same.txt" }));
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Text file editor") as HTMLTextAreaElement).value,
    ).toBe("alpha A edited"),
  );
  expect(w.fileCalls).toContain("x-canonical:same.txt");
  expect(new URL(window.location.href).searchParams.get("workspaceId")).toBe(
    "x-canonical",
  );
});

test("a late A read cannot apply or masquerade after switching to B", async () => {
  const user = userEvent.setup();
  w.files["x-canonical"] = [file("x-canonical", "late.txt", "A late bytes")];
  w.files["ws-beta"] = [file("ws-beta", "b.txt", "B bytes")];
  w.fileGate = gate();

  const rendered = render(view({ selectedWorkspaceId: "x-canonical" }));
  await user.click(await screen.findByRole("button", { name: "late.txt" }));
  await waitFor(() =>
    expect(w.fileCalls).toContain("x-canonical:late.txt"),
  );

  rendered.rerender(view({ selectedWorkspaceId: "ws-beta" }));
  await waitFor(() => expect(w.filesPageCalls).toContain("ws-beta"));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "b.txt" })).toBeTruthy(),
  );

  await act(async () => {
    w.fileGate?.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(screen.queryByLabelText("Text file editor")).toBeNull();
  expect(screen.queryByText("A late bytes")).toBeNull();
  expect(screen.queryByRole("button", { name: "late.txt" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "b.txt" }));
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Text file editor") as HTMLTextAreaElement).value,
    ).toBe("B bytes"),
  );
});

test("a pending save keeps its captured A target and never rewrites B", async () => {
  const user = userEvent.setup();
  w.files["x-canonical"] = [
    file("x-canonical", "same.txt", "alpha A", "rev-A"),
  ];
  w.files["ws-beta"] = [file("ws-beta", "same.txt", "beta B", "rev-B")];

  const rendered = render(view({ selectedWorkspaceId: "x-canonical" }));
  await user.click(await screen.findByRole("button", { name: "same.txt" }));
  const editor = await screen.findByLabelText("Text file editor");
  await user.type(editor, " edited");
  w.saveGate = gate();
  await user.click(screen.getByRole("button", { name: "Save file" }));
  await waitFor(() => expect(w.saveCalls).toHaveLength(1));
  expect(w.saveCalls[0]).toMatchObject({
    workspaceId: "x-canonical",
    path: "same.txt",
    revision: "rev-A",
    text: "alpha A edited",
  });

  rendered.rerender(view({ selectedWorkspaceId: "ws-beta" }));
  await waitFor(() =>
    expect(screen.queryByLabelText("Text file editor")).toBeNull(),
  );
  await act(async () => {
    w.saveGate?.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  // The A save reconciled only A's draft; B still shows B's bytes.
  expect(DraftStore.get("file:same.txt")).toBeUndefined();
  expect(DraftStore.get("file:ws-beta:same.txt")).toBeUndefined();
  await user.click(await screen.findByRole("button", { name: "same.txt" }));
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Text file editor") as HTMLTextAreaElement).value,
    ).toBe("beta B"),
  );
  expect(w.saveCalls).toHaveLength(1);
});

test("cancelling a path change restores the original workspace and path", async () => {
  const user = userEvent.setup();
  w.text["note:a.md"] = "alpha note";
  const rendered = render(
    view({
      selectedWorkspaceId: "x-canonical",
      requestedPath: "a.md",
    }),
  );
  const editor = (await screen.findByLabelText(
    "Markdown editor",
  )) as HTMLTextAreaElement;
  await user.type(editor, " plus draft");

  rendered.rerender(
    view({
      selectedWorkspaceId: "x-canonical",
      requestedPath: "b.md",
    }),
  );
  const dialog = await screen.findByRole("alertdialog", {
    name: "Discard unsaved changes?",
  });
  await user.click(
    within(dialog).getByRole("button", { name: "Keep editing" }),
  );

  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).toBeNull(),
  );
  expect(
    (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
  ).toBe("alpha note plus draft");
  const url = new URL(window.location.href);
  expect(url.searchParams.get("workspaceId")).toBe("x-canonical");
  expect(url.searchParams.get("path")).toBe("a.md");
  expect(w.noteCalls).toEqual(["a.md"]);
});

test("a same-path request in another workspace reads that workspace even with equal bytes", async () => {
  w.files["x-canonical"] = [file("x-canonical", "same.txt", "equal bytes")];
  w.files["ws-beta"] = [file("ws-beta", "same.txt", "equal bytes")];

  const rendered = render(view({ selectedWorkspaceId: "x-canonical" }));
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: "same.txt" }));
  await waitFor(() =>
    expect(w.fileCalls).toContain("x-canonical:same.txt"),
  );

  rendered.rerender(
    view({
      selectedWorkspaceId: "ws-beta",
      requestedPath: "same.txt",
    }),
  );
  await waitFor(() =>
    expect(w.fileCalls).toContain("ws-beta:same.txt"),
  );
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Text file editor") as HTMLTextAreaElement).value,
    ).toBe("equal bytes"),
  );
  expect(new URL(window.location.href).searchParams.get("workspaceId")).toBe(
    "ws-beta",
  );
});

test("a foreign workspace exposes no canonical create, daily, trash or search actions", async () => {
  const user = userEvent.setup();
  w.files["ws-beta"] = [];
  render(view({ selectedWorkspaceId: "ws-beta" }));

  await screen.findByText("No files in this workspace yet.");
  expect(
    screen.queryByRole("button", { name: "Create first note" }),
  ).toBeNull();
  expect(screen.queryByRole("button", { name: "New note" })).toBeNull();
  expect(screen.queryByRole("button", { name: "New folder" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Today's note" })).toBeNull();
  expect(screen.queryByLabelText("Search note contents")).toBeNull();
  expect(screen.queryByRole("button", { name: /Trash/ })).toBeNull();
  expect(screen.getByText("SELECTED WORKSPACE")).toBeTruthy();

  await user.keyboard("{Enter}");
  expect(w.createCalls).toEqual([]);
  expect(w.dailyCalls).toBe(0);
  expect(w.trashCalls).toEqual([]);
  expect(w.entriesCalls).toBe(0);
  expect(w.noteCalls).toEqual([]);
});

test("failed canonical discovery never routes a foreign Markdown path through api.note", async () => {
  w.workspaceFails = true;
  w.files["ws-beta"] = [file("ws-beta", "foreign.md", "B foreign bytes")];
  w.text["note:foreign.md"] = "CANONICAL bytes";

  render(
    view({
      selectedWorkspaceId: "ws-beta",
      requestedPath: "foreign.md",
    }),
  );

  await waitFor(() =>
    expect(
      (screen.getByLabelText("Text file editor") as HTMLTextAreaElement).value,
    ).toBe("B foreign bytes"),
  );
  expect(w.noteCalls).toEqual([]);
  expect(w.fileCalls).toContain("ws-beta:foreign.md");
  expect(
    screen.getByText(/Canonical Notes identity could not be verified/),
  ).toBeTruthy();
});

test("a failed foreign listing shows a retryable error, not an empty workspace", async () => {
  const user = userEvent.setup();
  w.filesPageFailOnce = ["ws-beta"];
  w.files["ws-beta"] = [file("ws-beta", "repo/README.md", "hello")];

  render(
    view({
      selectedWorkspaceId: "ws-beta",
      revealPath: "repo",
    }),
  );

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Workspace files are unavailable");
  expect(screen.queryByText("No files in this workspace yet.")).toBeNull();
  expect(screen.queryByText(/Focused on repo/)).toBeNull();

  await user.click(screen.getByRole("button", { name: "Retry file list" }));
  await screen.findByRole("button", { name: "repo/README.md" });
  expect(screen.getByText(/Focused on repo/)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("an older workspace listing cannot replace a newer workspace's ready list", async () => {
  w.files["x-canonical"] = [file("x-canonical", "a.txt", "A")];
  w.files["ws-beta"] = [file("ws-beta", "b.txt", "B")];
  w.filesPageGate = gate();
  w.filesPageGateFor = "x-canonical";

  const rendered = render(view({ selectedWorkspaceId: "x-canonical" }));
  await waitFor(() =>
    expect(w.filesPageCalls).toContain("x-canonical"),
  );

  rendered.rerender(view({ selectedWorkspaceId: "ws-beta" }));
  await screen.findByRole("button", { name: "b.txt" });
  expect(screen.queryByRole("button", { name: "a.txt" })).toBeNull();

  await act(async () => {
    w.filesPageGate?.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(screen.getByRole("button", { name: "b.txt" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "a.txt" })).toBeNull();
});
