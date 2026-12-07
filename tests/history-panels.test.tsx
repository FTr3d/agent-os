// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  RestoreChange,
  RestorePreview as RestorePreviewDto,
  Snapshot,
  WorkspaceFileContents,
} from "../shared/types";
import {
  FileHistory,
  type HistoryClient,
} from "../src/components/FileHistory";
import { RestorePreview } from "../src/components/RestorePreview";
import { createDemoApi } from "../src/demo";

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
    kind === "binary" ? new Uint8Array([0, 1, 2, 255]) : encoder.encode(content);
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

function preview(overrides: Partial<RestorePreviewDto> = {}): RestorePreviewDto {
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
  return {
    snapshots: async () => [snapshot()],
    file: async (_workspaceId, path) =>
      contents(path, "alpha\nbeta\ngamma\n"),
    snapshotFile: async (_workspaceId, _snapshotId, path) =>
      contents(path, "alpha\nbeta changed\ngamma\n"),
    restorePreview: async () => preview(),
    applyRestore: async () => snapshot({ id: "restored" }),
    createSnapshot: async (_workspaceId, input) =>
      snapshot({ id: "snapshot-2", cause: input.cause, label: input.label ?? null }),
    ...overrides,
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
    expect(screen.getByText("Binary files restore byte-for-byte.")).toBeTruthy();
  });

  test("shows a stale preview refusal with an explicit re-preview action", async () => {
    const user = userEvent.setup();
    const onConfirm = vi
      .fn()
      .mockRejectedValue(
        Object.assign(
          new Error("Workspace changed since preview; no files were restored."),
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
    await user.click(await screen.findByRole("button", { name: "Restore file" }));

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
      <FileHistory
        workspaceId="ws-1"
        client={fakeClient({ snapshots })}
      />,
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
      await screen.findByText(/Browser demo restore changes sample fixture bytes/),
    ).toBeTruthy();
  });
});
