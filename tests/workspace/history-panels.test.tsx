// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  RestoreChange,
  RestorePreview as RestorePreviewDto,
  Snapshot,
  WorkspaceFileContents,
} from "../../shared/types";
import {
  FileHistory,
  type HistoryClient,
} from "../../src/components/workspace/FileHistory";
import { RestorePreview } from "../../src/components/workspace/RestorePreview";
import { reviewedDemoApi as createDemoApi } from "../helpers/policy-fixture";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const encoder = new TextEncoder();

function contents(
  path: string,
  content: string,
  kind: "text" | "binary" = "text",
): WorkspaceFileContents {
  const bytes =
    kind === "binary"
      ? new Uint8Array([0, 1, 2, 255])
      : encoder.encode(content);
  return {
    file: {
      path,
      kind,
      revision: "rev-" + path,
      size: bytes.length,
      mediaType: kind === "binary" ? "image/png" : "text/plain",
    },
    bytes,
  };
}

function snapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    id: "snapshot-1",
    workspaceId: "ws-1",
    parentId: null,
    createdAt: "2026-12-07T10:00:00.000Z",
    cause: "file:write",
    label: "Before cleanup",
    ...overrides,
  };
}

function change(overrides: Partial<RestoreChange> = {}): RestoreChange {
  return {
    path: "notes/a.md",
    action: "change",
    kind: "text",
    expectedRevision: "rev-1",
    targetRevision: "rev-2",
    diff: null,
    entryKind: "file",
    ...overrides,
  };
}

function preview(
  overrides: Partial<RestorePreviewDto> = {},
): RestorePreviewDto {
  return {
    token: "preview-token",
    snapshotId: "snapshot-1",
    workspaceId: "ws-1",
    path: "notes/a.md",
    changes: [change()],
    warnings: [],
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    ...overrides,
  };
}

function fakeClient(overrides: Partial<HistoryClient> = {}): HistoryClient {
  const base: HistoryClient = {
    snapshots: async () => [snapshot()],
    file: async (_workspaceId, path) => contents(path, "alpha\nbeta\ngamma\n"),
    snapshotFile: async (_workspaceId, _snapshotId, path) =>
      contents(path, "alpha\nbeta changed\ngamma\n"),
    restorePreview: async () => preview(),
    applyRestore: async () => snapshot({ id: "restored" }),
    createSnapshot: async (_workspaceId, input) =>
      snapshot({
        id: "snapshot-2",
        cause: input.cause,
        label: input.label ?? null,
      }),
    ...overrides,
  };
  const boundedRead = async (
    run: () => Promise<WorkspaceFileContents>,
    max: number,
  ) => {
    const result = await run();
    if (result.bytes.length > max)
      throw Object.assign(
        new Error(
          `File is ${result.bytes.length} bytes, over the ${max}-byte limit`,
        ),
        {
          status: 413,
          data: {
            code: "FILE_TOO_LARGE",
            size: result.bytes.length,
            limit: max,
          },
        },
      );
    return result;
  };
  return {
    ...base,
    // The fixture's default adapter is bounded, like the production client;
    // tests that need a legacy adapter build one without these methods.
    fileMetadata:
      overrides.fileMetadata ??
      (async (workspaceId, path) => {
        const read = await base.file(workspaceId, path);
        return { ...read.file, revisionDeferred: false };
      }),
    fileBounded:
      overrides.fileBounded ??
      ((workspaceId, path, maxBytes) =>
        boundedRead(() => base.file(workspaceId, path), maxBytes)),
    snapshotFileMetadata:
      overrides.snapshotFileMetadata ??
      (async (workspaceId, snapshotId, path) => {
        const read = await base.snapshotFile(workspaceId, snapshotId, path);
        return { ...read.file, revisionDeferred: false, snapshotId };
      }),
    snapshotFileBounded:
      overrides.snapshotFileBounded ??
      ((workspaceId, snapshotId, path, maxBytes) =>
        boundedRead(
          () => base.snapshotFile(workspaceId, snapshotId, path),
          maxBytes,
        )),
  };
}

describe("FileHistory", () => {
  test("shows a text diff using current and snapshot bytes", async () => {
    const client = fakeClient();
    render(
      <FileHistory
        workspaceId="ws-1"
        path="notes/a.md"
        workspaceName="Studio"
        client={client}
      />,
    );

    expect(
      await screen.findByRole("button", { name: /Before cleanup/ }),
    ).toBeTruthy();
    const diff = await screen.findByLabelText("Changes to notes/a.md");
    expect(diff.textContent).toContain("-beta");
    expect(diff.textContent).toContain("+beta changed");
    expect(screen.queryByText(/Binary file/)).toBeNull();
  });

  test("shows binary and directory status in a restore preview", async () => {
    const review = preview({
      path: null,
      changes: [
        change({
          path: "assets/logo.png",
          kind: "binary",
          beforeMode: "100644",
          afterMode: "100755",
        }),
        change({
          path: "archive/2025",
          action: "add",
          kind: "directory",
          expectedRevision: null,
          targetRevision: null,
          entryKind: "folder",
        }),
      ],
      warnings: ["Binary files restore byte-for-byte."],
    });

    render(
      <RestorePreview
        preview={review}
        workspaceName="Studio"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText("assets/logo.png")).toBeTruthy();
    expect(screen.getByText(/Binary — exact bytes/)).toBeTruthy();
    expect(screen.getByText(/100644 → 100755/)).toBeTruthy();
    expect(screen.getByText("archive/2025")).toBeTruthy();
    expect(screen.getByText("Directory entry")).toBeTruthy();
    expect(
      screen.getByText("Binary files restore byte-for-byte."),
    ).toBeTruthy();
  });

  test("shows a stale preview refusal with an explicit re-preview action", async () => {
    const user = userEvent.setup();
    const onConfirm = vi
      .fn()
      .mockRejectedValue(
        Object.assign(
          new Error(
            "Workspace files changed since this preview (including an addition); create a new preview.",
          ),
          { status: 409 },
        ),
      );
    const onRepreview = vi.fn();

    render(
      <RestorePreview
        preview={preview()}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        onRepreview={onRepreview}
      />,
    );

    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: "Review file restore" }),
    );
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    await user.click(
      await screen.findByRole("button", { name: "Restore file" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/stale/i);
    expect(alert.textContent).toMatch(/nothing was restored/i);
    await user.click(screen.getByRole("button", { name: "Preview again" }));
    expect(onRepreview).toHaveBeenCalledOnce();
  });

  test("requires the typed workspace name before a whole-workspace restore", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const review = preview({
      path: null,
      changes: [
        change({ path: "notes/a.md" }),
        change({ path: "notes/b.md", action: "remove", targetRevision: null }),
      ],
    });

    render(
      <RestorePreview
        preview={review}
        workspaceName="Studio"
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Restore entire workspace" }),
    );
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    const confirm = screen.getByRole("button", {
      name: "Restore whole workspace",
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    const typed = screen.getByLabelText("Type the workspace name to confirm");
    await user.type(typed, "Studio");
    expect(confirm.disabled).toBe(false);
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  test("renders an honest empty state", async () => {
    render(
      <FileHistory
        workspaceId="ws-1"
        client={fakeClient({ snapshots: async () => [] })}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "No history yet." }),
    ).toBeTruthy();
    expect(screen.getByText(/Save a named snapshot/)).toBeTruthy();
  });

  test("shows an error state with a retry action", async () => {
    const snapshots = vi.fn(
      async (_workspaceId: string, _path?: string): Promise<Snapshot[]> => {
        throw new Error("History store is unavailable.");
      },
    );
    render(
      <FileHistory workspaceId="ws-1" client={fakeClient({ snapshots })} />,
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("History unavailable");
    expect(alert.textContent).toContain("History store is unavailable.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();

    snapshots.mockResolvedValue([]);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "No history yet." }),
    ).toBeTruthy();
  });

  test("creates a named snapshot through the existing API method", async () => {
    const user = userEvent.setup();
    const createSnapshot = vi.fn(
      async (
        _workspaceId: string,
        input: { cause: string; label?: string | null; actor?: string },
      ): Promise<Snapshot> =>
        snapshot({
          id: "snapshot-2",
          cause: input.cause,
          label: input.label ?? null,
        }),
    );
    render(
      <FileHistory
        workspaceId="ws-1"
        client={fakeClient({ createSnapshot })}
      />,
    );

    await screen.findByRole("button", { name: /Before cleanup/ });
    await user.type(screen.getByLabelText("Snapshot label"), "Before cleanup");
    await user.click(
      screen.getByRole("button", { name: "Save named snapshot" }),
    );
    expect(createSnapshot).toHaveBeenCalledWith("ws-1", {
      cause: "manual",
      label: "Before cleanup",
    });
    expect(await screen.findByText(/Saved snapshot/)).toBeTruthy();
  });

  test("works with the browser demo history fixture", async () => {
    const store = new Map<string, string>();
    const demo = createDemoApi({
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
    });
    const user = userEvent.setup();

    render(<FileHistory workspaceId="x-canonical" client={demo} />);

    expect(
      await screen.findByRole("button", { name: /Browser demo fixture/ }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Preview restore" }));
    expect(
      await screen.findByText(
        /Browser demo restore changes sample fixture bytes/,
      ),
    ).toBeTruthy();
  });

  test("never installs an earlier snapshot's preview under a newer selection", async () => {
    let releaseFirst!: () => void;
    const first = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const s1 = snapshot({ id: "s1", label: "First" });
    const s2 = snapshot({ id: "s2", label: "Second" });
    const client = fakeClient({
      snapshots: async () => [s1, s2],
      restorePreview: async (_workspaceId, snapshotId) => {
        if (snapshotId === "s1") {
          await first;
          return preview({ token: "token-s1", snapshotId: "s1" });
        }
        return preview({ token: "token-s2", snapshotId: "s2" });
      },
    });
    const user = userEvent.setup();
    const { container } = render(
      <FileHistory workspaceId="ws-1" path="notes/a.md" client={client} />,
    );

    await user.click(await screen.findByRole("button", { name: /First/ }));
    await user.click(screen.getByRole("button", { name: "Preview restore" }));
    await user.click(screen.getByRole("button", { name: /Second/ }));
    releaseFirst();

    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "Restore notes/a.md" }),
      ).toBeNull(),
    );
    expect(container.querySelector('[data-restore-snapshot="s1"]')).toBeNull();

    const previewButton = screen.getByRole("button", {
      name: "Preview restore",
    });
    await waitFor(() =>
      expect((previewButton as HTMLButtonElement).disabled).toBe(false),
    );
    await user.click(previewButton);
    expect(
      await screen.findByRole("heading", { name: "Restore notes/a.md" }),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-restore-snapshot="s2"]'),
    ).toBeTruthy();
  });

  test("treats only a 404 byte read as absence", async () => {
    const client = fakeClient({
      file: async () => {
        throw Object.assign(new Error("Storage unavailable"), { status: 503 });
      },
    });
    render(
      <FileHistory workspaceId="ws-1" path="notes/a.md" client={client} />,
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/could not read the current file/i);
    expect(alert.textContent).toMatch(/Storage unavailable/);
    expect(screen.queryByText(/Absent now/)).toBeNull();
  });

  test("rechecks preview expiry when the user confirms", async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    const expiring = preview({
      expiresAt: new Date(Date.now() + 300).toISOString(),
    });
    render(
      <RestorePreview
        preview={expiring}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        onRepreview={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Review file restore" }),
    );
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 350));
    await waitFor(() =>
      expect(screen.getByText(/Preview expired/)).toBeTruthy(),
    );
    await user.click(screen.getByRole("button", { name: "Restore file" }));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test("resets the confirmation gate when the preview token changes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <RestorePreview
        preview={preview({ token: "token-one" })}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "Review file restore" }),
    );
    expect(screen.getByRole("alertdialog")).toBeTruthy();

    rerender(
      <RestorePreview
        preview={preview({ token: "token-two" })}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  test("reports a post-write 409 as an uncertain outcome, not a clean refusal", async () => {
    const user = userEvent.setup();
    const message =
      "Restore result for notes/a.md changed before the protected checkpoint; refusing success.";
    const onConfirm = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error(message), { status: 409 }));
    render(
      <RestorePreview
        preview={preview()}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        onRepreview={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Review file restore" }),
    );
    await user.click(screen.getByRole("button", { name: "Restore file" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/uncertain/i);
    expect(alert.textContent).toMatch(/may have been partially changed/i);
    expect(alert.textContent).toContain(message);
    expect(alert.textContent).not.toMatch(/nothing was restored/i);
  });

  test("reports a checkpoint-failed 503 as a possible partial restore", async () => {
    const user = userEvent.setup();
    const message =
      "Files were restored, but the new checkpoint failed. Recovery is required before further protected writes. disk full";
    const onConfirm = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error(message), { status: 503 }));
    render(
      <RestorePreview
        preview={preview()}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        onRepreview={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Review file restore" }),
    );
    await user.click(screen.getByRole("button", { name: "Restore file" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/uncertain/i);
    expect(alert.textContent).toMatch(/may have been partially changed/i);
    expect(alert.textContent).toContain("Files were restored");
    expect(alert.textContent).toMatch(/Recovery is required/);
    expect(alert.textContent).not.toMatch(/nothing was restored/i);
  });

  test("never treats a phrase-bearing filename as a proven pre-effect refusal", async () => {
    const user = userEvent.setup();
    const message =
      "Restore result for create a new preview.md changed before the protected checkpoint; refusing success.";
    const onConfirm = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error(message), { status: 409 }));
    render(
      <RestorePreview
        preview={preview()}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        onRepreview={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Review file restore" }),
    );
    await user.click(screen.getByRole("button", { name: "Restore file" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/uncertain/i);
    expect(alert.textContent).toContain(message);
    expect(alert.textContent).not.toMatch(/nothing was restored/i);
    expect(alert.textContent).not.toMatch(/preview is stale/i);
  });

  test("does not claim an outcome when a pending apply outlives the preview", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn(() => new Promise<void>(() => {}));
    const expiring = preview({
      expiresAt: new Date(Date.now() + 300).toISOString(),
    });
    render(
      <RestorePreview
        preview={expiring}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
        onRepreview={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Review file restore" }),
    );
    await user.click(screen.getByRole("button", { name: "Restore file" }));
    await new Promise((resolve) => setTimeout(resolve, 350));

    const alerts = screen.getAllByRole("alert");
    const text = alerts
      .map((alert: HTMLElement) => alert.textContent ?? "")
      .join(" ");
    expect(text).toMatch(/does not establish what happened/i);
    expect(text).not.toMatch(/nothing was applied/i);
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

describe("FileHistory bounded reads", () => {
  const meta = (
    path: string,
    size: number,
    kind: "text" | "binary" = "text",
  ) => ({
    path,
    kind,
    size,
    mediaType: kind === "binary" ? "image/png" : "text/plain",
    revision: `rev-${path}`,
    revisionDeferred: false,
  });

  test("preflights metadata and reads both sides under the diff bound", async () => {
    const calls: string[] = [];
    const client = fakeClient({
      fileMetadata: async (_workspaceId, path) => {
        calls.push(`meta:${path}`);
        return meta(path, 17);
      },
      snapshotFileMetadata: async (_workspaceId, _snapshotId, path) => {
        calls.push(`snapshot-meta:${path}`);
        return { ...meta(path, 23), snapshotId: "snapshot-1" };
      },
      fileBounded: async (_workspaceId, path, maxBytes) => {
        calls.push(`bounded:${path}:${maxBytes}`);
        return contents(path, "alpha\nbeta\ngamma\n");
      },
      snapshotFileBounded: async (
        _workspaceId,
        _snapshotId,
        path,
        maxBytes,
      ) => {
        calls.push(`snapshot-bounded:${path}:${maxBytes}`);
        return contents(path, "alpha\nbeta changed\ngamma\n");
      },
    });
    render(
      <FileHistory workspaceId="ws-1" path="notes/a.md" client={client} />,
    );

    const diff = await screen.findByLabelText("Changes to notes/a.md");
    expect(diff.textContent).toContain("+beta changed");
    expect(calls).toEqual([
      "meta:notes/a.md",
      "snapshot-meta:notes/a.md",
      "bounded:notes/a.md:" + String(1024 * 1024),
      "snapshot-bounded:notes/a.md:" + String(1024 * 1024),
    ]);
  });

  test("skips an oversized side without reading bytes and reports the bound", async () => {
    const readOversized = vi.fn(async () => {
      throw new Error("oversized bytes must not be read");
    });
    const client = fakeClient({
      fileMetadata: async (_workspaceId, path) => meta(path, 64),
      snapshotFileMetadata: async (_workspaceId, _snapshotId, path) => ({
        ...meta(path, 5 * 1024 * 1024),
        snapshotId: "snapshot-1",
      }),
      fileBounded: async (_workspaceId, path) =>
        contents(path, "alpha\nbeta\ngamma\n"),
      snapshotFileBounded: readOversized,
      file: async (_workspaceId, path) =>
        contents(path, "alpha\nbeta\ngamma\n"),
      snapshotFile: readOversized,
    });
    render(
      <FileHistory workspaceId="ws-1" path="notes/a.md" client={client} />,
    );

    expect(
      await screen.findByText(/above the 1\.0 MB history diff limit/i),
    ).toBeTruthy();
    expect(screen.queryByText(/Absent now/)).toBeNull();
    expect(
      screen.queryByText(/not present in the selected snapshot/),
    ).toBeNull();
    expect(readOversized).not.toHaveBeenCalled();
  });

  test("treats a 413 from the bounded snapshot read as a limit, not a failure", async () => {
    const client = fakeClient({
      fileMetadata: async (_workspaceId, path) => meta(path, 64),
      snapshotFileMetadata: async (_workspaceId, _snapshotId, path) => ({
        ...meta(path, 64),
        snapshotId: "snapshot-1",
      }),
      fileBounded: async (_workspaceId, path) =>
        contents(path, "alpha\nbeta\ngamma\n"),
      snapshotFileBounded: async (_workspaceId, _snapshotId, path) => {
        throw Object.assign(
          new Error(
            "Snapshot file is 734003200 bytes, over the 1048576-byte limit",
          ),
          {
            status: 413,
            data: {
              code: "SNAPSHOT_FILE_TOO_LARGE",
              size: 734003200,
              limit: 1024 * 1024,
            },
          },
        );
      },
    });
    render(
      <FileHistory workspaceId="ws-1" path="notes/a.md" client={client} />,
    );

    expect(
      await screen.findByText(/above the 1\.0 MB history diff limit/i),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("refuses a diff instead of falling back to unbounded legacy reads", async () => {
    const legacyRead = vi.fn(async (_workspaceId: string, path: string) =>
      contents(path, "alpha\nbeta\ngamma\n"),
    );
    const legacySnapshot = vi.fn(
      async (_workspaceId: string, _snapshotId: string, path: string) =>
        contents(path, "alpha\nbeta changed\ngamma\n"),
    );
    const client: HistoryClient = {
      snapshots: async () => [snapshot()],
      file: legacyRead,
      snapshotFile: legacySnapshot,
      restorePreview: async () => preview(),
      applyRestore: async () => snapshot({ id: "restored" }),
    };
    render(
      <FileHistory workspaceId="ws-1" path="notes/a.md" client={client} />,
    );

    expect(
      await screen.findByText(
        /cannot read file bytes under the .* diff bound/i,
      ),
    ).toBeTruthy();
    expect(legacyRead).not.toHaveBeenCalled();
    expect(legacySnapshot).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Changes to notes/a.md")).toBeNull();
    // No false bounded claim: the refusal says no bytes were read.
    expect(screen.getByText(/no bytes were read/i)).toBeTruthy();
  });

  test("refuses an unbounded read when metadata exists but bytes are not bounded", async () => {
    const legacyRead = vi.fn(async (_workspaceId: string, path: string) =>
      contents(path, "alpha\nbeta\ngamma\n"),
    );
    const client: HistoryClient = {
      snapshots: async () => [snapshot()],
      file: legacyRead,
      snapshotFile: legacyRead,
      fileMetadata: async (_workspaceId, path) => meta(path, 17),
      snapshotFileMetadata: async (_workspaceId, _snapshotId, path) => ({
        ...meta(path, 23),
        snapshotId: "snapshot-1",
      }),
      restorePreview: async () => preview(),
      applyRestore: async () => snapshot({ id: "restored" }),
    };
    render(
      <FileHistory workspaceId="ws-1" path="notes/a.md" client={client} />,
    );

    expect(
      await screen.findByText(
        /cannot read file bytes under the .* diff bound/i,
      ),
    ).toBeTruthy();
    expect(legacyRead).not.toHaveBeenCalled();
  });

  test("uses bounded reads even when metadata is unavailable", async () => {
    const legacyRead = vi.fn(async (_workspaceId: string, path: string) =>
      contents(path, "unbounded\n"),
    );
    const calls: string[] = [];
    const client: HistoryClient = {
      snapshots: async () => [snapshot()],
      file: legacyRead,
      snapshotFile: legacyRead,
      fileBounded: async (_workspaceId, path, maxBytes) => {
        calls.push(`bounded:${path}:${maxBytes}`);
        return contents(path, "alpha\nbeta\ngamma\n");
      },
      snapshotFileBounded: async (
        _workspaceId,
        _snapshotId,
        path,
        maxBytes,
      ) => {
        calls.push(`snapshot-bounded:${path}:${maxBytes}`);
        return contents(path, "alpha\nbeta changed\ngamma\n");
      },
      restorePreview: async () => preview(),
      applyRestore: async () => snapshot({ id: "restored" }),
    };
    render(
      <FileHistory workspaceId="ws-1" path="notes/a.md" client={client} />,
    );

    const diff = await screen.findByLabelText("Changes to notes/a.md");
    expect(diff.textContent).toContain("+beta changed");
    expect(legacyRead).not.toHaveBeenCalled();
    expect(calls).toEqual([
      "bounded:notes/a.md:" + String(1024 * 1024),
      "snapshot-bounded:notes/a.md:" + String(1024 * 1024),
    ]);
  });
});
